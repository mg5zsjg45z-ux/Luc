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
        isPackaged: false,
        once: (event, handler) => quitHandlers.push({ event, handler }),
      },
      dialog: {},
      net: { request: () => fakeRequest(), fetch: () => Promise.reject(new Error('no')) },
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
const { downloadInstaller, installOnQuit } = require('./luc-updater.ts');

test.beforeEach(() => {
  script = [];
  followed = [];
  aborted = false;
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

test('refuses a redirect to a host that is not GitHub', async () => {
  script = ['https://evil.example.com/Luc-Setup.exe'];

  await assert.rejects(downloadInstaller(START, SHA), /unexpected host/);
  assert.equal(followed.length, 0);
  assert.equal(aborted, true);
});

test('refuses a download whose checksum does not match', async () => {
  await assert.rejects(downloadInstaller(START, '0'.repeat(64)), /checksum/);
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
