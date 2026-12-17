const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const { syncBuiltinESMExports } = require('node:module');

require('ts-node/register/transpile-only');

const { applyLucUserDataDir } = require(path.resolve(__dirname, 'luc-user-data-dir.ts'));

const roots = [];
test.afterEach(() => {
  for (const root of roots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

const setup = ({ lock = true, defaultName = 'superProductivity' } = {}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'luc-'));
  roots.push(root);
  const oldDir = path.join(root, 'superProductivity');
  const state = { userData: path.join(root, defaultName), locks: [], releases: 0 };
  const app = {
    getPath: () => state.userData,
    setPath: (_k, v) => (state.userData = v),
    requestSingleInstanceLock: () => (state.locks.push(state.userData), lock),
    releaseSingleInstanceLock: () => state.releases++,
  };
  return { root, oldDir, newDir: path.join(root, 'Luc'), state, app };
};

const writeLegacyTasks = (t) => {
  fs.mkdirSync(path.join(t.oldDir, 'IndexedDB'), { recursive: true });
  fs.writeFileSync(path.join(t.oldDir, 'IndexedDB', 'db'), 'tasks');
  for (const file of ['LOCK', 'SingletonLock', 'SingletonCookie', 'SingletonSocket']) {
    fs.writeFileSync(path.join(t.oldDir, file), '');
  }
};

for (const platform of ['win32', 'linux']) {
  test(`${platform}: copies old data and keeps the original profile`, () => {
    const t = setup();
    writeLegacyTasks(t);
    applyLucUserDataDir(t.app, platform, []);
    assert.equal(t.state.userData, t.newDir);
    assert.equal(fs.readFileSync(path.join(t.newDir, 'IndexedDB', 'db'), 'utf8'), 'tasks');
    for (const file of ['LOCK', 'SingletonLock', 'SingletonCookie', 'SingletonSocket']) {
      assert.ok(!fs.existsSync(path.join(t.newDir, file)));
      assert.ok(fs.existsSync(path.join(t.oldDir, file)));
    }
    assert.ok(fs.existsSync(path.join(t.oldDir, 'IndexedDB', 'db')));
    assert.deepEqual(t.state.locks, [t.oldDir]);
    assert.equal(t.state.releases, 1);
  });

  test(`${platform}: migration still works after the npm package is renamed`, () => {
    const t = setup({ defaultName: 'luc' });
    writeLegacyTasks(t);
    applyLucUserDataDir(t.app, platform, []);
    assert.equal(t.state.userData, t.newDir);
    assert.equal(fs.readFileSync(path.join(t.newDir, 'IndexedDB', 'db'), 'utf8'), 'tasks');
    assert.deepEqual(t.state.locks, [t.oldDir]);
  });

  test(`${platform}: existing Luc profile wins, even with a legacy backup`, () => {
    const t = setup({ defaultName: 'luc' });
    writeLegacyTasks(t);
    fs.mkdirSync(t.newDir);
    fs.writeFileSync(path.join(t.newDir, 'x'), 'new');
    applyLucUserDataDir(t.app, platform, []);
    assert.equal(t.state.userData, t.newDir);
    assert.equal(fs.readFileSync(path.join(t.newDir, 'x'), 'utf8'), 'new');
    assert.ok(!fs.existsSync(path.join(t.newDir, 'IndexedDB')));
    assert.deepEqual(t.state.locks, []);
  });

  test(`${platform}: fresh install selects the Luc folder`, () => {
    const t = setup({ defaultName: 'luc' });
    applyLucUserDataDir(t.app, platform, []);
    assert.equal(t.state.userData, t.newDir);
  });

  test(`${platform}: active legacy profile is never copied`, () => {
    const t = setup({ lock: false, defaultName: 'luc' });
    writeLegacyTasks(t);
    applyLucUserDataDir(t.app, platform, []);
    assert.equal(t.state.userData, t.oldDir);
    assert.ok(!fs.existsSync(t.newDir));
    assert.equal(t.state.releases, 0);
  });

  test(`${platform}: copy failure preserves source and cleans own staging directory`, () => {
    const t = setup({ defaultName: 'luc' });
    writeLegacyTasks(t);
    const orig = fs.cpSync;
    fs.cpSync = () => {
      throw new Error('boom');
    };
    syncBuiltinESMExports();
    try {
      applyLucUserDataDir(t.app, platform, []);
    } finally {
      fs.cpSync = orig;
      syncBuiltinESMExports();
    }
    assert.equal(t.state.userData, t.oldDir);
    assert.ok(!fs.existsSync(t.newDir));
    assert.ok(fs.existsSync(path.join(t.oldDir, 'IndexedDB', 'db')));
    assert.ok(!fs.readdirSync(t.root).some((name) => name.startsWith('.Luc-migrating-')));
    assert.equal(t.state.releases, 1);
  });

  test(`${platform}: explicit custom profile is untouched`, () => {
    const t = setup();
    applyLucUserDataDir(t.app, platform, ['--user-data-dir=/custom']);
    assert.equal(t.state.userData, t.oldDir);
    assert.deepEqual(t.state.locks, []);
  });
}

test('Linux: the lowercase legacy name is recognized', () => {
  const t = setup({ defaultName: 'luc' });
  const lower = path.join(t.root, 'superproductivity');
  fs.mkdirSync(lower);
  fs.writeFileSync(path.join(lower, 'tasks'), 'previous');
  applyLucUserDataDir(t.app, 'linux', []);
  assert.equal(fs.readFileSync(path.join(t.newDir, 'tasks'), 'utf8'), 'previous');
  assert.ok(fs.existsSync(path.join(lower, 'tasks')));
});

test('macOS: keeps an existing legacy profile without copying it', () => {
  const t = setup({ defaultName: 'luc' });
  writeLegacyTasks(t);
  applyLucUserDataDir(t.app, 'darwin', []);
  assert.equal(t.state.userData, t.oldDir);
  assert.ok(!fs.existsSync(t.newDir));
  assert.deepEqual(t.state.locks, []);
});

test('macOS: fresh install uses the Luc folder', () => {
  const t = setup({ defaultName: 'luc' });
  applyLucUserDataDir(t.app, 'darwin', []);
  assert.equal(t.state.userData, t.newDir);
});

test('package and lockfile use the independent Luc identity', () => {
  const pkg = require('../package.json');
  const lock = require('../package-lock.json');
  assert.equal(pkg.name, 'luc');
  assert.equal(lock.name, pkg.name);
  assert.equal(lock.packages[''].name, pkg.name);
  assert.deepEqual(pkg.publish, [
    { provider: 'github', repo: 'Luc', owner: 'mg5zsjg45z-ux' },
  ]);
});
