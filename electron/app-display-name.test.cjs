const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

require('ts-node/register/transpile-only');

const { applyAppDisplayName } = require(path.resolve(__dirname, 'app-display-name.ts'));

const fakeApp = () => {
  const calls = [];
  let name = 'superProductivity';
  let userData = null;
  return {
    calls,
    getPath: (k) => {
      calls.push(['getPath', k]);
      return userData ?? `C:/Users/x/AppData/Roaming/${name}`;
    },
    setPath: (k, v) => {
      calls.push(['setPath', k, v]);
      userData = v;
    },
    setName: (n) => {
      calls.push(['setName', n]);
      name = n;
    },
  };
};

test('Windows: shows Luc but keeps the data folder', () => {
  const app = fakeApp();
  applyAppDisplayName(app, 'win32', 'Luc');
  assert.deepEqual(app.calls, [
    ['getPath', 'userData'],
    ['setPath', 'userData', 'C:/Users/x/AppData/Roaming/superProductivity'],
    ['setName', 'Luc'],
  ]);
  // The folder stays the old one after the rename.
  assert.equal(app.getPath('userData'), 'C:/Users/x/AppData/Roaming/superProductivity');
});

test('keeps a custom data folder chosen before', () => {
  const app = fakeApp();
  app.setPath('userData', 'D:/LucDados');
  applyAppDisplayName(app, 'win32', 'Luc');
  assert.equal(app.getPath('userData'), 'D:/LucDados');
});

test('macOS is left alone', () => {
  const app = fakeApp();
  applyAppDisplayName(app, 'darwin', 'Luc');
  assert.deepEqual(app.calls, []);
});
