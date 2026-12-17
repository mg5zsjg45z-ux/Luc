const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const { EventEmitter } = require('node:events');
const { Readable } = require('node:stream');
const { createHash } = require('node:crypto');
const { readFileSync } = require('node:fs');
require('ts-node/register/transpile-only');

const BODY = Buffer.from('fake installer bytes');
const SHA = createHash('sha256').update(BODY).digest('hex');
const START =
  'https://github.com/mg5zsjg45z-ux/Luc/releases/download/luc-v1.0.0-build9/Luc-Setup.exe';

// Each fake request follows `script`: a list of redirect targets, then a 200.
let script = [];
let followed = [];
let aborted = false;
const quitHandlers = [];
const spawned = [];
const linuxInstalls = [];
let packaged = false;
let linuxBuild = null;
let releaseResponse = [];
let dialogResponse = 0;
let quitCount = 0;
let validDeb = true;

const fakeRequest = () => {
  const req = new EventEmitter();
  const hops = [...script];
  req.setHeader = () => undefined;
  req.abort = () => {
    aborted = true;
  };
  const next = () => {
    const hop = hops.shift();
    if (hop) {
      req.emit('redirect', 302, 'GET', hop);
      return;
    }
    const res = Readable.from([BODY]);
    res.statusCode = 200;
    req.emit('response', res);
  };
  req.followRedirect = () => {
    followed.push(true);
    setImmediate(next);
  };
  req.end = () => setImmediate(next);
  return req;
};

const originalLoad = Module._load;
Module._load = function (request, parent, isMain) {
  if (request === 'electron') {
    return {
      app: {
        get isPackaged() { return packaged; },
        getAppPath: () => '/opt/Luc/resources/app.asar',
        getVersion: () => '20.3.2',
        getPath: () => '/home/test/.config/Luc',
        quit: () => quitCount++,
        once: (event, handler) => quitHandlers.push({ event, handler }),
      },
      dialog: { showMessageBox: async () => ({ response: dialogResponse }) },
      net: {
        request: () => fakeRequest(),
        fetch: async () => ({ ok: true, json: async () => releaseResponse }),
      },
    };
  }
  if (request === '/opt/Luc/resources/app.asar/package.json') {
    return linuxBuild === null ? {} : { lucLinuxBuild: linuxBuild };
  }
  if (request === './luc-linux-updater' || request === './luc-linux-updater.cjs') {
    return {
      supportsLinuxDebUpdate: ({ platform }) => platform === 'linux',
      isInstalledLucDeb: () => true,
      isLucDeb: () => validDeb,
      isPrivilegedInstallerAvailable: () => true,
      startLinuxInstaller: (spec) => linuxInstalls.push(spec),
    };
  }
  if (request === 'child_process') {
    return {
      spawn: (file, args) => {
        spawned.push({ file, args });
        const child = new EventEmitter();
        child.unref = () => undefined;
        return child;
      },
    };
  }
  if (request === 'electron-log/main') {
    return { log: () => undefined, error: () => undefined };
  }
  return originalLoad.call(this, request, parent, isMain);
};
const { downloadInstaller, installOnQuit, checkForUpdateNow, installUpdateNow } = require('./luc-updater.ts');

test.beforeEach(() => {
  script = [];
  followed = [];
  aborted = false;
  packaged = false;
  linuxBuild = null;
  releaseResponse = [];
  dialogResponse = 0;
  quitCount = 0;
  validDeb = true;
  linuxInstalls.length = 0;
  quitHandlers.length = 0;
  spawned.length = 0;
});
test.after(() => {
  Module._load = originalLoad;
});

test('follows the GitHub redirect and saves the verified installer', async () => {
  script = ['https://release-assets.githubusercontent.com/x/Luc-Setup.exe?sig=1'];

  const file = await downloadInstaller(START, SHA);

  assert.equal(followed.length, 1);
  assert.deepEqual(readFileSync(file), BODY);
});

test('downloads the Linux asset as a Debian package, not an executable', async () => {
  const url =
    'https://github.com/mg5zsjg45z-ux/Luc/releases/download/luc-linux-v20.3.2-build9/Luc-Setup-amd64.deb';
  const file = await downloadInstaller(url, SHA, true);
  assert.match(file, /Luc-Setup-amd64\.deb$/);
  assert.deepEqual(readFileSync(file), BODY);
});

test('refuses an initial URL outside the Luc repository', async () => {
  await assert.rejects(downloadInstaller('https://evil.example/payload.deb', SHA, true), /invalid Luc installer URL/);
});

test('refuses a redirect to a host that is not GitHub', async () => {
  script = ['https://evil.example.com/Luc-Setup.exe'];

  await assert.rejects(downloadInstaller(START, SHA), /unexpected host/);
  assert.equal(followed.length, 0);
  assert.equal(aborted, true);
});

test('refuses a download whose checksum does not match', async () => {
  await assert.rejects(downloadInstaller(START, '0'.repeat(64)), /checksum/);
});

const linuxFixture = () => ({
  tag_name: 'luc-linux-v20.3.2-build9',
  draft: false,
  prerelease: false,
  assets: [{
    name: 'Luc-Setup-amd64.deb',
    browser_download_url: 'https://github.com/mg5zsjg45z-ux/Luc/releases/download/luc-linux-v20.3.2-build9/Luc-Setup-amd64.deb',
    digest: 'sha256:' + SHA,
  }],
});
const linuxOnly = { skip: process.platform !== 'linux' };

test('Linux check works on an installed Debian build and schedules only on quit', linuxOnly, async () => {
  packaged = true;
  linuxBuild = 8;
  releaseResponse = [linuxFixture()];
  assert.deepEqual(await checkForUpdateNow(), { state: 'available', build: 9 });
  assert.equal(await installUpdateNow(), true);
  assert.equal(quitCount, 1);
  assert.equal(linuxInstalls.length, 0);
  assert.equal(quitHandlers.length, 1);
  quitHandlers[0].handler();
  assert.equal(linuxInstalls.length, 1);
  assert.match(linuxInstalls[0].installer, /Luc-Setup-amd64\.deb$/);
  assert.equal(linuxInstalls[0].sha256, SHA);
  assert.equal(linuxInstalls[0].userDataDir, '/home/test/.config/Luc');
});

test('locally compiled Linux build requires consent to enter the stable channel', linuxOnly, async () => {
  packaged = true;
  releaseResponse = [linuxFixture()];
  dialogResponse = 1;
  assert.deepEqual(await checkForUpdateNow(), { state: 'available', build: 9 });
  assert.equal(await installUpdateNow(), false);
  assert.equal(quitCount, 0);
  assert.equal(quitHandlers.length, 0);
});

test('Linux refuses a package that fails Debian identity validation', linuxOnly, async () => {
  packaged = true;
  linuxBuild = 8;
  releaseResponse = [linuxFixture()];
  validDeb = false;
  assert.equal((await checkForUpdateNow()).state, 'available');
  assert.equal(await installUpdateNow(), false);
  assert.equal(quitCount, 0);
  assert.equal(quitHandlers.length, 0);
});

test('waits for Luc to close before starting the installer', () => {
  installOnQuit('C:/tmp/first.exe');
  installOnQuit('C:/tmp/second.exe');

  // Nothing runs while the close prompt / sync before close may still be open.
  assert.equal(spawned.length, 0);
  assert.equal(quitHandlers.length, 1);
  assert.equal(quitHandlers[0].event, 'will-quit');

  quitHandlers[0].handler();
  assert.deepEqual(spawned, [
    { file: 'C:/tmp/second.exe', args: ['--updated', '/S', '--force-run'] },
  ]);
});
