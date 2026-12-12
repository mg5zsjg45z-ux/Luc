const test = require('node:test');
const assert = require('node:assert/strict');

require('ts-node/register/transpile-only');

const {
  isNewerBuild,
  parseBuildFromTag,
  parseLatestRelease,
  parseLatestManifest,
  isAllowedDownloadUrl,
} = require('./luc-update-check.ts');

const release = (over = {}) => ({
  tag_name: 'luc-v20.2.0-build12',
  draft: false,
  prerelease: false,
  assets: [
    {
      name: 'Luc-Setup.exe',
      browser_download_url:
        'https://github.com/mg5zsjg45z-ux/Luc/releases/download/t/Luc-Setup.exe',
      digest: 'sha256:' + 'ab'.repeat(32),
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
  assert.equal(info.sha256, 'ab'.repeat(32));
});

test('parseLatestRelease rejects drafts, prereleases, missing asset, non-https', () => {
  assert.equal(parseLatestRelease(release({ draft: true })), null);
  assert.equal(parseLatestRelease(release({ prerelease: true })), null);
  assert.equal(parseLatestRelease(release({ assets: [] })), null);
  assert.equal(
    parseLatestRelease(
      release({
        assets: [
          {
            name: 'Luc-Setup.exe',
            browser_download_url: 'http://x/Luc-Setup.exe',
            digest: 'sha256:' + 'ab'.repeat(32),
          },
        ],
      }),
    ),
    null,
  );
  assert.equal(parseLatestRelease(null), null);
});

test('parseLatestRelease rejects foreign hosts and missing or bad digests', () => {
  const asset = (over) => ({
    assets: [
      {
        name: 'Luc-Setup.exe',
        browser_download_url:
          'https://github.com/mg5zsjg45z-ux/Luc/releases/download/t/Luc-Setup.exe',
        digest: 'sha256:' + 'ab'.repeat(32),
        ...over,
      },
    ],
  });
  assert.equal(
    parseLatestRelease(
      release(asset({ browser_download_url: 'https://evil.example/Luc-Setup.exe' })),
    ),
    null,
  );
  assert.equal(
    parseLatestRelease(
      release(
        asset({
          browser_download_url:
            'https://github.com/other/Luc/releases/download/t/Luc-Setup.exe',
        }),
      ),
    ),
    null,
  );
  assert.equal(parseLatestRelease(release(asset({ digest: undefined }))), null);
  assert.equal(parseLatestRelease(release(asset({ digest: 'sha256:zz' }))), null);
});

test('isNewerBuild only when both numbers are known and latest is higher', () => {
  assert.equal(isNewerBuild(5, 6), true);
  assert.equal(isNewerBuild(6, 6), false);
  assert.equal(isNewerBuild(null, 6), false);
});

test('malformed metadata does not throw and is rejected', () => {
  assert.equal(parseLatestRelease(release({ assets: 'x' })), null);
  assert.equal(parseLatestRelease(release({ assets: {} })), null);
  assert.equal(parseLatestRelease(release({ assets: [null, 5, 'a'] })), null);
  assert.equal(parseLatestRelease('text'), null);
});

test('only well-formed luc tags with a sane build number are accepted', () => {
  assert.equal(parseBuildFromTag('evil-build5'), null);
  assert.equal(parseBuildFromTag('luc-v20.2.0-build99999999999999999999'), null);
  assert.equal(parseBuildFromTag('luc-v20.2.0-build0012'), 12);
  assert.equal(parseBuildFromTag('xluc-v20.2.0-build5'), null);
});

test('final download URL must be https on a GitHub host', () => {
  assert.equal(isAllowedDownloadUrl('https://github.com/a/b'), true);
  assert.equal(
    isAllowedDownloadUrl('https://release-assets.githubusercontent.com/x'),
    true,
  );
  assert.equal(isAllowedDownloadUrl('http://github.com/a'), false);
  assert.equal(isAllowedDownloadUrl('https://github.com.evil.example/a'), false);
  assert.equal(isAllowedDownloadUrl('https://evil.example/github.com'), false);
  assert.equal(isAllowedDownloadUrl('nope'), false);
  assert.equal(isAllowedDownloadUrl(undefined), false);
});

test('parseLatestManifest builds the installer link from the tag', () => {
  const info = parseLatestManifest({
    tag: 'luc-v20.2.0-build140',
    sha256: 'AB'.repeat(32),
  });
  assert.equal(info.build, 140);
  assert.equal(info.sha256, 'ab'.repeat(32));
  assert.equal(
    info.downloadUrl,
    'https://github.com/mg5zsjg45z-ux/Luc/releases/download/luc-v20.2.0-build140/Luc-Setup.exe',
  );
});

test('parseLatestManifest refuses a bad tag or hash', () => {
  assert.equal(parseLatestManifest({ tag: '../evil', sha256: 'ab'.repeat(32) }), null);
  assert.equal(parseLatestManifest({ tag: 'luc-v20.2.0-build1', sha256: 'xyz' }), null);
  assert.equal(parseLatestManifest({ tag: 'luc-v20.2.0-build1' }), null);
  assert.equal(parseLatestManifest(null), null);
  assert.equal(parseLatestManifest('text'), null);
});
