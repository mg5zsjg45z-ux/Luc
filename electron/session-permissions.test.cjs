const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

require('ts-node/register/transpile-only');

const { isAllowedSessionPermission } = require(
  path.resolve(__dirname, 'session-permissions.ts'),
);

test('allows notifications for desktop reminders', () => {
  assert.equal(isAllowedSessionPermission('notifications'), true);
});

test('allows clipboard writes so navigator.clipboard.writeText() works', () => {
  assert.equal(isAllowedSessionPermission('clipboard-sanitized-write'), true);
});

test('allows fullscreen so the tela cheia button works', () => {
  assert.equal(isAllowedSessionPermission('fullscreen'), true);
});

test('keeps clipboard reads and device access denied', () => {
  for (const permission of [
    'clipboard-read',
    'media',
    'geolocation',
    'midi',
    'hid',
    'openExternal',
    '',
  ]) {
    assert.equal(isAllowedSessionPermission(permission), false, permission);
  }
});

const { isAllowedMediaRequest } = require(path.resolve(__dirname, 'session-permissions.ts'));

test('allows microphone-only requests from the main frame for dictation', () => {
  assert.equal(
    isAllowedMediaRequest('media', { mediaTypes: ['audio'], isMainFrame: true }),
    true,
  );
  assert.equal(isAllowedMediaRequest('media', { mediaType: 'audio' }), true);
});

test('denies webcam, screen capture and sub-frame media requests', () => {
  assert.equal(
    isAllowedMediaRequest('media', { mediaTypes: ['video'], isMainFrame: true }),
    false,
  );
  assert.equal(
    isAllowedMediaRequest('media', { mediaTypes: ['audio', 'video'], isMainFrame: true }),
    false,
  );
  assert.equal(
    isAllowedMediaRequest('media', { mediaTypes: ['audio'], isMainFrame: false }),
    false,
  );
  assert.equal(isAllowedMediaRequest('media', undefined), false);
  assert.equal(isAllowedMediaRequest('geolocation', { mediaType: 'audio' }), false);
});
