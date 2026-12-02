const test = require('node:test');
const assert = require('node:assert/strict');

require('ts-node/register/transpile-only');

const {
  isNewerBuild,
  parseBuildFromTag,
  parseLatestRelease,
} = require('./luc-update-check.ts');

const release = (over = {}) => ({
  tag_name: 'luc-v20.2.0-build12',
  draft: false,
  prerelease: false,
  assets: [
    {
      name: 'Luc-Setup.exe',
      browser_download_url: 'https://github.com/x/y/releases/download/t/Luc-Setup.exe',
    },
  ],
  ...over,
});

test('parseBuildFromTag reads the build number', () => {
  assert.equal(parseBuildFromTag('luc-v20.2.0-build12'), 12);
  assert.equal(parseBuildFromTag('v1.0.0'), null);
  assert.equal(parseBuildFromTag(undefined), null);
});

test('parseLatestRelease accepts a normal release', () => {
  const info = parseLatestRelease(release());
  assert.equal(info.build, 12);
  assert.match(info.downloadUrl, /^https:/);
});

test('parseLatestRelease rejects drafts, prereleases, missing asset, non-https', () => {
  assert.equal(parseLatestRelease(release({ draft: true })), null);
  assert.equal(parseLatestRelease(release({ prerelease: true })), null);
  assert.equal(parseLatestRelease(release({ assets: [] })), null);
  assert.equal(
    parseLatestRelease(
      release({
        assets: [
          { name: 'Luc-Setup.exe', browser_download_url: 'http://x/Luc-Setup.exe' },
        ],
      }),
    ),
    null,
  );
  assert.equal(parseLatestRelease(null), null);
});

test('isNewerBuild only when both numbers are known and latest is higher', () => {
  assert.equal(isNewerBuild(5, 6), true);
  assert.equal(isNewerBuild(6, 6), false);
  assert.equal(isNewerBuild(null, 6), false);
});
