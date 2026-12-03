const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

require('ts-node/register/transpile-only');

const { assertMainFrameSender } = require(path.resolve(__dirname, 'ipc-sender-guard.ts'));

test('accepts the main frame', () => {
  const frame = {};
  assert.doesNotThrow(() =>
    assertMainFrameSender({ sender: { mainFrame: frame }, senderFrame: frame }),
  );
});

test('refuses sub-frames and missing frames', () => {
  assert.throws(() =>
    assertMainFrameSender({ sender: { mainFrame: {} }, senderFrame: {} }),
  );
  assert.throws(() =>
    assertMainFrameSender({ sender: { mainFrame: {} }, senderFrame: null }),
  );
});
