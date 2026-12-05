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
  LUC_RELEASES_API,
  LucReleaseInfo,
  parseLatestRelease,
} from './luc-update-check';

const FIRST_CHECK_DELAY_MS = 30 * 1000;
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

let isBusy = false;
let declinedBuild = 0;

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

const fetchLatest = async (): Promise<LucReleaseInfo | null> => {
  const res = await net.fetch(LUC_RELEASES_API, {
    headers: REQUEST_HEADERS,
  });
  return res.ok ? parseLatestRelease(await res.json()) : null;
};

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

const checkOnce = async (): Promise<void> => {
  const currentBuild = getCurrentBuild();
  if (isBusy || currentBuild === null) {
    return;
  }
  isBusy = true;
  try {
    const latest = await fetchLatest();
    if (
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
    log('Luc update downloaded, starting silent install');
    const child = spawn(installer, ['--updated', '/S', '--force-run'], {
      detached: true,
      stdio: 'ignore',
    });
    // Only close Luc once the installer really started; otherwise keep running.
    await new Promise<void>((resolve, reject) => {
      child.once('spawn', resolve);
      child.once('error', reject);
    });
    child.unref();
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
