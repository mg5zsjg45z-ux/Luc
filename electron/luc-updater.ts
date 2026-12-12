import { app, dialog, IncomingMessage, net } from 'electron';
import { spawn } from 'child_process';
import { createHash } from 'crypto';
import { createWriteStream } from 'fs';
import { mkdtemp, unlink } from 'fs/promises';
import { join } from 'path';
import { tmpdir } from 'os';
import { Readable, Transform } from 'stream';
import { pipeline } from 'stream/promises';
import { error, log } from 'electron-log/main';
import {
  isNewerBuild,
  isAllowedDownloadUrl,
  LUC_MANIFEST_URL,
  LUC_RELEASES_API,
  LucReleaseInfo,
  LucUpdateStatus,
  parseLatestManifest,
  parseLatestRelease,
} from './luc-update-check';

const FIRST_CHECK_DELAY_MS = 30 * 1000;
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

let isBusy = false;
let declinedBuild = 0;
let availableUpdate: LucReleaseInfo | null = null;

const getCurrentBuild = (): number | null => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pkg = require(join(app.getAppPath(), 'package.json')) as { lucBuild?: unknown };
    return typeof pkg.lucBuild === 'number' ? pkg.lucBuild : null;
  } catch {
    return null;
  }
};

const REQUEST_HEADERS = {
  // eslint-disable-next-line @typescript-eslint/naming-convention
  'User-Agent': 'Luc-updater',
  Accept: 'application/vnd.github+json',
};

/** First choice: luc-latest.json from the plain download link (no hourly limit). */
const fetchFromManifest = async (): Promise<LucReleaseInfo | null> => {
  try {
    const res = await net.fetch(LUC_MANIFEST_URL, {
      // eslint-disable-next-line @typescript-eslint/naming-convention
      headers: { 'User-Agent': 'Luc-updater' },
    });
    if (!res.ok) {
      // 404 = release made before luc-latest.json existed; the API still works then.
      log(`Luc update check: luc-latest.json answered ${res.status}, asking the API`);
      return null;
    }
    const info = parseLatestManifest(await res.json());
    if (!info) {
      error('Luc update check: luc-latest.json is not usable, asking the API');
    }
    return info;
  } catch (e) {
    error('Luc update check: luc-latest.json failed, asking the API', e);
    return null;
  }
};

const fetchFromApi = async (): Promise<LucReleaseInfo | null> => {
  const res = await net.fetch(LUC_RELEASES_API, {
    headers: REQUEST_HEADERS,
  });
  if (!res.ok) {
    error(`Luc update check: GitHub answered ${res.status}`);
    return null;
  }
  const info = parseLatestRelease(await res.json());
  if (!info) {
    // A usable release needs its SHA-256 digest published by GitHub; without
    // it updates are refused on purpose. Say so instead of failing silently.
    error(
      'Luc update check: latest release has no usable installer or SHA-256 digest; update skipped',
    );
  }
  return info;
};

const fetchLatest = async (): Promise<LucReleaseInfo | null> =>
  (await fetchFromManifest()) ?? fetchFromApi();

/**
 * Opens the installer download. net.fetch() hides the final URL after a
 * redirect (Response.url is empty), so net.request() is used instead: every
 * redirect is checked against the GitHub hosts before it is followed.
 */
const openDownload = (url: string): Promise<IncomingMessage> =>
  new Promise((resolve, reject) => {
    const req = net.request({ url, redirect: 'manual' });
    Object.entries(REQUEST_HEADERS).forEach(([k, v]) => req.setHeader(k, v));
    req.on('redirect', (_status: number, _method: string, redirectUrl: string) => {
      if (!isAllowedDownloadUrl(redirectUrl)) {
        req.abort();
        reject(new Error('download redirected to an unexpected host'));
        return;
      }
      req.followRedirect();
    });
    req.on('response', (res: IncomingMessage) => {
      if (res.statusCode !== 200) {
        reject(new Error(`download failed: ${res.statusCode}`));
        return;
      }
      resolve(res);
    });
    req.on('error', reject);
    req.end();
  });

export const downloadInstaller = async (url: string, sha256: string): Promise<string> => {
  // Fresh private folder per download: no predictable path another process could pre-create.
  const target = join(
    await mkdtemp(join(tmpdir(), 'luc-update-')),
    'Luc-Setup-update.exe',
  );
  const res = await openDownload(url);
  const hash = createHash('sha256');
  const hasher = new Transform({
    transform: (chunk, _enc, cb): void => {
      hash.update(chunk);
      cb(null, chunk);
    },
  });
  await pipeline(res as unknown as Readable, hasher, createWriteStream(target));
  if (hash.digest('hex') !== sha256) {
    await unlink(target).catch(() => undefined);
    throw new Error('download checksum mismatch');
  }
  return target;
};

let pendingInstaller: string | null = null;

/** Starts the silent installer. Must run only after Luc has fully closed. */
export const startInstaller = (installer: string): void => {
  const child = spawn(installer, ['--updated', '/S', '--force-run'], {
    detached: true,
    stdio: 'ignore',
  });
  child.once('error', (e) => error('Luc update installer failed to start', e));
  child.unref();
};

/**
 * Starting the installer while Luc was still open made it close Luc by force
 * while the close prompt (and sync before close) was still running. 'will-quit'
 * fires only after every window closed and all before-close work finished; a
 * hard exit (app.exit, e.g. "wipe and quit") skips it, so nothing installs then.
 */
export const installOnQuit = (installer: string): void => {
  const isFirst = pendingInstaller === null;
  pendingInstaller = installer;
  if (!isFirst) {
    return;
  }
  app.once('will-quit', () => {
    if (pendingInstaller) {
      log('Luc closed, starting silent install');
      startInstaller(pendingInstaller);
    }
  });
};

/** Settings page button: look for a newer build right now. */
export const checkForUpdateNow = async (): Promise<LucUpdateStatus> => {
  const currentBuild = getCurrentBuild();
  if (!app.isPackaged || process.platform !== 'win32' || currentBuild === null) {
    return { state: 'unsupported' };
  }
  try {
    const latest = await fetchLatest();
    if (latest && isNewerBuild(currentBuild, latest.build)) {
      availableUpdate = latest;
      return { state: 'available', build: latest.build };
    }
    availableUpdate = null;
    return latest ? { state: 'uptodate' } : { state: 'error' };
  } catch (e) {
    error('Luc update check failed', e);
    return { state: 'error' };
  }
};

/** Settings page button: download the update found above and restart Luc. */
export const installUpdateNow = async (): Promise<boolean> => {
  const update = availableUpdate;
  if (!update || isBusy) {
    return false;
  }
  isBusy = true;
  try {
    const installer = await downloadInstaller(update.downloadUrl, update.sha256);
    installOnQuit(installer);
    app.quit();
    return true;
  } catch (e) {
    error('Luc update download failed', e);
    return false;
  } finally {
    isBusy = false;
  }
};

const checkOnce = async (): Promise<void> => {
  const currentBuild = getCurrentBuild();
  if (isBusy || currentBuild === null) {
    return;
  }
  isBusy = true;
  try {
    const latest = await fetchLatest();
    if (
      pendingInstaller !== null ||
      !latest ||
      !isNewerBuild(currentBuild, latest.build) ||
      latest.build <= declinedBuild
    ) {
      return;
    }
    const { response } = await dialog.showMessageBox({
      type: 'info',
      title: 'Luc',
      message: 'Há uma versão nova do Luc.',
      detail:
        'Atualizar agora? O Luc fecha, atualiza e abre de novo. Seus dados são mantidos.',
      buttons: ['Atualizar agora', 'Depois'],
      defaultId: 0,
      cancelId: 1,
    });
    if (response !== 0) {
      declinedBuild = latest.build;
      return;
    }
    const installer = await downloadInstaller(latest.downloadUrl, latest.sha256);
    log('Luc update downloaded, installing once the app has closed');
    installOnQuit(installer);
    // Goes through the normal close flow (close prompt, sync before close).
    // If the user cancels it, the update installs the next time Luc closes.
    app.quit();
  } catch (e) {
    error('Luc update check failed', e);
  } finally {
    isBusy = false;
  }
};

/** Windows installed app only: ask GitHub for a newer build now and every 6 h. */
export const initLucUpdater = (): void => {
  if (!app.isPackaged || process.platform !== 'win32') {
    return;
  }
  setTimeout(() => void checkOnce(), FIRST_CHECK_DELAY_MS);
  setInterval(() => void checkOnce(), CHECK_INTERVAL_MS);
};
