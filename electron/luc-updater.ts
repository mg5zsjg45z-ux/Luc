import { app, dialog, IncomingMessage, net, shell } from 'electron';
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
  isLinuxUpdateAvailable,
  LUC_DOWNLOAD_PREFIX,
  LUC_LINUX_INSTALLER_ASSET,
  LUC_LINUX_RELEASES_API,
  LucLinuxReleaseInfo,
  parseLatestLinuxRelease,
  isAllowedDownloadUrl,
  LUC_MANIFEST_URL,
  LUC_RELEASES_API,
  LucReleaseInfo,
  LucUpdateStatus,
  parseLatestManifest,
  parseLatestRelease,
} from './luc-update-check';
import {
  consumeLinuxInstallResult,
  isInstalledLucDeb,
  isLucDeb,
  isPrivilegedInstallerAvailable,
  LINUX_UPDATE_LOG,
  LinuxInstallSpec,
  startLinuxInstaller,
  supportsLinuxDebUpdate,
} from './luc-linux-updater';

const FIRST_CHECK_DELAY_MS = 30 * 1000;
const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;

let isBusy = false;
let declinedBuild = 0;
type UpdateCandidate =
  | { kind: 'windows'; info: LucReleaseInfo }
  | { kind: 'linux'; info: LucLinuxReleaseInfo };
type UpdateKind = UpdateCandidate['kind'];
let availableUpdate: UpdateCandidate | null = null;

const getUpdateKind = (): UpdateKind | null => {
  if (!app.isPackaged) return null;
  if (process.platform === 'win32') return 'windows';
  if (
    supportsLinuxDebUpdate({
      platform: process.platform,
      arch: process.arch,
      appPath: app.getAppPath(),
      packaged: app.isPackaged,
      env: process.env,
      argv: process.argv,
    }) &&
    isInstalledLucDeb()
  ) {
    return 'linux';
  }
  return null;
};

const getCurrentBuild = (kind: UpdateKind): number | null => {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pkg = require(join(app.getAppPath(), 'package.json')) as {
      lucBuild?: unknown;
      lucLinuxBuild?: unknown;
    };
    const build = kind === 'linux' ? pkg.lucLinuxBuild : pkg.lucBuild;
    const numericBuild = typeof build === 'string' && /^[1-9]\d{0,8}$/.test(build)
      ? Number(build)
      : build;
    return typeof numericBuild === 'number' && Number.isSafeInteger(numericBuild) && numericBuild > 0
      ? numericBuild
      : null;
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

const fetchLatest = async (kind: UpdateKind): Promise<UpdateCandidate | null> => {
  if (kind === 'windows') {
    const info = (await fetchFromManifest()) ?? (await fetchFromApi());
    return info ? { kind, info } : null;
  }
  const res = await net.fetch(LUC_LINUX_RELEASES_API, { headers: REQUEST_HEADERS });
  if (!res.ok) {
    error(`Luc Linux update check: GitHub answered ${res.status}`);
    return null;
  }
  const info = parseLatestLinuxRelease(await res.json());
  return info ? { kind, info } : null;
};

const isUpdateAvailable = (candidate: UpdateCandidate): boolean =>
  candidate.kind === 'linux'
    ? isLinuxUpdateAvailable(getCurrentBuild('linux'), app.getVersion(), candidate.info)
    : isNewerBuild(getCurrentBuild('windows'), candidate.info.build);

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

export const downloadInstaller = async (
  url: string,
  sha256: string,
  linux = false,
): Promise<string> => {
  if (!url.startsWith(LUC_DOWNLOAD_PREFIX) || !isAllowedDownloadUrl(url)) {
    throw new Error('invalid Luc installer URL');
  }
  // Fresh private folder per download: no predictable path another process could pre-create.
  const target = join(
    await mkdtemp(join(tmpdir(), 'luc-update-')),
    linux ? LUC_LINUX_INSTALLER_ASSET : 'Luc-Setup-update.exe',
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

let pendingInstaller: { installer: string; linux?: LinuxInstallSpec } | null = null;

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
export const installOnQuit = (installer: string, linux?: LinuxInstallSpec): void => {
  const isFirst = pendingInstaller === null;
  pendingInstaller = { installer, linux };
  if (!isFirst) {
    return;
  }
  app.once('will-quit', () => {
    const pending = pendingInstaller;
    pendingInstaller = null;
    if (pending) {
      log('Luc closed, starting update install');
      if (pending.linux) {
        startLinuxInstaller(pending.linux, (e) =>
          error('Luc Linux installer failed to start', e),
        );
      } else {
        startInstaller(pending.installer);
      }
    }
  });
};

/** Settings page button: look for a newer build right now. */
export const checkForUpdateNow = async (): Promise<LucUpdateStatus> => {
  const kind = getUpdateKind();
  if (!kind || (kind === 'windows' && getCurrentBuild(kind) === null)) {
    availableUpdate = null;
    return { state: 'unsupported' };
  }
  try {
    const latest = await fetchLatest(kind);
    if (latest && isUpdateAvailable(latest)) {
      availableUpdate = latest;
      return { state: 'available', build: latest.info.build };
    }
    availableUpdate = null;
    return latest ? { state: 'uptodate' } : { state: 'error' };
  } catch (e) {
    availableUpdate = null;
    error('Luc update check failed', e);
    return { state: 'error' };
  }
};

const prepareAndSchedule = async (update: UpdateCandidate): Promise<boolean> => {
  const installer = await downloadInstaller(
    update.info.downloadUrl,
    update.info.sha256,
    update.kind === 'linux',
  );
  if (update.kind === 'linux') {
    if (!isLucDeb(installer, update.info.version)) {
      await unlink(installer).catch(() => undefined);
      throw new Error('unexpected package identity, version or architecture');
    }
    if (!isPrivilegedInstallerAvailable()) {
      const userData = app.getPath('userData');
      const quotedInstaller = "'" + installer.replace(/'/g, "'\\''") + "'";
      const { response } = await dialog.showMessageBox({
        type: 'info',
        title: 'Luc',
        message: 'Pacote do Luc baixado e verificado.',
        detail:
          'O agente de autorização administrativa não está disponível. Feche o Luc e ' +
          'instale o pacote pelo gerenciador de pacotes ou execute no terminal:\n' +
          'sudo apt-get --no-remove --reinstall install ' +
          quotedInstaller +
          '\n\nSeus dados ficam em ' +
          userData +
          '.',
        buttons: ['Abrir pasta', 'Fechar'],
        defaultId: 0,
        cancelId: 1,
      });
      if (response === 0) shell.showItemInFolder(installer);
      return false;
    }
    installOnQuit(installer, {
      installer,
      sha256: update.info.sha256,
      version: update.info.version,
      userDataDir: app.getPath('userData'),
      parentPid: process.pid,
    });
  } else {
    installOnQuit(installer);
  }
  return true;
};

/** Settings page button: download the update found above and restart Luc. */
export const installUpdateNow = async (): Promise<boolean> => {
  const update = availableUpdate;
  if (isBusy) return false;
  if (pendingInstaller && getUpdateKind()) {
    app.quit();
    return true;
  }
  if (!update || getUpdateKind() !== update.kind || !isUpdateAvailable(update)) return false;
  isBusy = true;
  try {
    if (update.kind === 'linux' && getCurrentBuild('linux') === null) {
      const { response } = await dialog.showMessageBox({
        type: 'question',
        title: 'Luc',
        message: 'Adotar as atualizações oficiais do Luc no Linux?',
        detail:
          'Esta instalação foi compilada localmente. A versão publicada pode conter ' +
          'um conjunto diferente de alterações. O Luc fará um backup após fechar e ' +
          'o sistema solicitará autorização administrativa para instalar o pacote.',
        buttons: ['Instalar versão oficial', 'Cancelar'],
        defaultId: 0,
        cancelId: 1,
      });
      if (response !== 0) return false;
    }
    if (!(await prepareAndSchedule(update))) return false;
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
  const kind = getUpdateKind();
  // A locally compiled Linux app must explicitly join the stable update
  // channel. Published Debian builds use their monotonic CI build number.
  if (!kind || isBusy || getCurrentBuild(kind) === null) return;
  isBusy = true;
  try {
    const latest = await fetchLatest(kind);
    if (
      pendingInstaller !== null ||
      !latest ||
      !isUpdateAvailable(latest) ||
      latest.info.build <= declinedBuild
    ) {
      return;
    }
    const { response } = await dialog.showMessageBox({
      type: 'info',
      title: 'Luc',
      message: 'Há uma versão nova do Luc.',
      detail:
        kind === 'linux'
          ? 'Atualizar agora? O Luc fecha, faz backup e solicita autorização administrativa antes de instalar e reabrir.'
          : 'Atualizar agora? O Luc fecha, atualiza e abre de novo. Seus dados são mantidos.',
      buttons: ['Atualizar agora', 'Depois'],
      defaultId: 0,
      cancelId: 1,
    });
    if (response !== 0) {
      declinedBuild = latest.info.build;
      return;
    }
    if (!(await prepareAndSchedule(latest))) return;
    // Goes through the ordinary close prompt and sync-before-close flow.
    app.quit();
  } catch (e) {
    error('Luc update check failed', e);
  } finally {
    isBusy = false;
  }
};

/** Published Windows and Linux Debian installs: check every six hours. */
export const initLucUpdater = (): void => {
  const kind = getUpdateKind();
  if (!kind) return;
  if (kind === 'linux') {
    const userData = app.getPath('userData');
    const result = consumeLinuxInstallResult(userData);
    if (result !== null && result !== 0) {
      void dialog.showMessageBox({
        type: 'warning',
        title: 'Luc',
        message: 'A atualização do Luc não foi concluída.',
        detail:
          'A autorização pode ter sido cancelada ou ocorreu um erro. Consulte: ' +
          join(userData, LINUX_UPDATE_LOG),
      });
    }
  }
  setTimeout(() => void checkOnce(), FIRST_CHECK_DELAY_MS);
  setInterval(() => void checkOnce(), CHECK_INTERVAL_MS);
};
