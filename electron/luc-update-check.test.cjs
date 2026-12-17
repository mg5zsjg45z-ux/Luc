const test = require('node:test');
const assert = require('node:assert/strict');

require('ts-node/register/transpile-only');

const {
  isNewerBuild,
  isLinuxUpdateAvailable,
  parseLatestLinuxRelease,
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

const linuxRelease = (build = 12, over = {}) => ({
  tag_name: `luc-linux-v20.3.2-build${build}`,
  draft: false,
  prerelease: false,
  target_commitish: 'c'.repeat(40),
  assets: [
    {
      name: 'Luc-Setup-amd64.deb',
      browser_download_url:
        `https://github.com/mg5zsjg45z-ux/Luc/releases/download/luc-linux-v20.3.2-build${build}/Luc-Setup-amd64.deb`,
      digest: 'sha256:' + 'ab'.repeat(32),
    },
  ],
  ...over,
});

test('Linux selects the newest verified stable Debian release, not Windows', () => {
  const info = parseLatestLinuxRelease([
    release(),
    linuxRelease(20, { draft: true }),
    linuxRelease(30, { prerelease: true }),
    linuxRelease(7),
    linuxRelease(12),
  ]);
  assert.equal(info.build, 12);
  assert.equal(info.version, '20.3.2');
  assert.equal(info.sha256, 'ab'.repeat(32));
  assert.match(info.downloadUrl, /luc-linux-v20\.3\.2-build12\/Luc-Setup-amd64\.deb$/);
});

test('Linux rejects wrong architecture, foreign/mismatched tags, and invalid digests', () => {
  const make = (over) =>
    linuxRelease(12, { assets: [{ ...linuxRelease().assets[0], ...over }] });
  for (const invalid of [
    make({ name: 'Luc-Setup-arm64.deb' }),
    make({ browser_download_url: 'https://evil.example/payload.deb' }),
    make({
      browser_download_url:
        'https://github.com/mg5zsjg45z-ux/Luc/releases/download/luc-linux-v20.3.2-build99/Luc-Setup-amd64.deb',
    }),
    make({ digest: 'sha256:bad' }),
    make({ digest: undefined }),
    linuxRelease(0),
    linuxRelease(4, { assets: [null, 5, 'bad'] }),
    release(),
  ]) {
    assert.equal(parseLatestLinuxRelease([invalid]), null);
  }
  assert.equal(parseLatestLinuxRelease(null), null);
  assert.equal(parseLatestLinuxRelease({}), null);
});

test('Linux update never downgrades version; local enrollment is explicit', () => {
  const info = parseLatestLinuxRelease([linuxRelease(12)]);
  assert.equal(isLinuxUpdateAvailable(11, '20.3.2', info), true);
  assert.equal(isLinuxUpdateAvailable(12, '20.3.2', info), false);
  assert.equal(isLinuxUpdateAvailable(13, '20.3.2', info), false);
  assert.equal(isLinuxUpdateAvailable(1, '20.4.0', info), false);
  assert.equal(isLinuxUpdateAvailable(null, '20.3.2', info), true);
  assert.equal(isLinuxUpdateAvailable(null, '20.4.0', info), false);
  assert.equal(isLinuxUpdateAvailable(null, 'invalid', info), false);
});
