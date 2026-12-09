const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

require('ts-node/register/transpile-only');

const { applyLucUserDataDir } = require(path.resolve(__dirname, 'luc-user-data-dir.ts'));

const setup = ({ lock = true } = {}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'luc-'));
  const oldDir = path.join(root, 'superProductivity');
  const state = { userData: oldDir, locks: 0, releases: 0 };
  const app = {
    getPath: () => state.userData,
    setPath: (_k, v) => (state.userData = v),
    requestSingleInstanceLock: () => (state.locks++, lock),
    releaseSingleInstanceLock: () => state.releases++,
  };
  return { root, oldDir, newDir: path.join(root, 'Luc'), state, app };
};

test('copies old data to the Luc folder and keeps the old one', () => {
  const t = setup();
  fs.mkdirSync(path.join(t.oldDir, 'IndexedDB'), { recursive: true });
  fs.writeFileSync(path.join(t.oldDir, 'IndexedDB', 'db'), 'tasks');
  fs.writeFileSync(path.join(t.oldDir, 'LOCK'), '');
  applyLucUserDataDir(t.app, 'win32', []);
  assert.equal(t.state.userData, t.newDir);
  assert.equal(fs.readFileSync(path.join(t.newDir, 'IndexedDB', 'db'), 'utf8'), 'tasks');
  assert.ok(!fs.existsSync(path.join(t.newDir, 'LOCK')));
  assert.ok(fs.existsSync(path.join(t.oldDir, 'IndexedDB', 'db')));
  assert.equal(t.state.releases, 1);
});

test('uses the Luc folder as is when it already exists', () => {
  const t = setup();
  fs.mkdirSync(t.oldDir);
  fs.mkdirSync(t.newDir);
  fs.writeFileSync(path.join(t.newDir, 'x'), '1');
  applyLucUserDataDir(t.app, 'win32', []);
  assert.equal(t.state.userData, t.newDir);
  assert.equal(t.state.locks, 0);
});

test('fresh install: no old folder, just points to the Luc folder', () => {
  const t = setup();
  applyLucUserDataDir(t.app, 'win32', []);
  assert.equal(t.state.userData, t.newDir);
});

test('old folder in use: keeps the old folder, copies nothing', () => {
  const t = setup({ lock: false });
  fs.mkdirSync(t.oldDir);
  applyLucUserDataDir(t.app, 'win32', []);
  assert.equal(t.state.userData, t.oldDir);
  assert.ok(!fs.existsSync(t.newDir));
});

test('copy failure keeps the old folder and leaves no partial copy', () => {
  const t = setup();
  fs.mkdirSync(t.oldDir);
  const orig = fs.cpSync;
  fs.cpSync = () => {
    throw new Error('boom');
  };
  try {
    applyLucUserDataDir(t.app, 'win32', []);
  } finally {
    fs.cpSync = orig;
  }
  assert.equal(t.state.userData, t.oldDir);
  assert.ok(!fs.existsSync(t.newDir));
  assert.ok(!fs.existsSync(`${t.newDir}.migrating`));
});

test('not Windows, or --user-data-dir: does nothing', () => {
  const t = setup();
  applyLucUserDataDir(t.app, 'linux', []);
  applyLucUserDataDir(t.app, 'win32', ['--user-data-dir=C:/x']);
  assert.equal(t.state.userData, t.oldDir);
});
