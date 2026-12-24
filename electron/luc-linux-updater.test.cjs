const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { execFileSync } = require('node:child_process');
const { join } = require('node:path');
const { tmpdir } = require('node:os');
require('ts-node/register/transpile-only');

const {
  supportsLinuxDebUpdate,
  isLucDeb,
  linuxInstallArgs,
  consumeLinuxInstallResult,
  LINUX_UPDATE_RESULT,
  LINUX_INSTALL_SCRIPT,
} = require('./luc-linux-updater.ts');

const context = {
  platform: 'linux',
  arch: 'x64',
  appPath: '/opt/Luc/resources/app.asar',
  packaged: true,
  env: {},
  argv: [],
};

test('Linux updater only operates on the supported Debian installation layout', () => {
  assert.equal(supportsLinuxDebUpdate(context), true);
  for (const over of [
    { platform: 'win32' },
    { platform: 'darwin' },
    { arch: 'arm64' },
    { packaged: false },
    { appPath: '/home/user/Luc/resources/app.asar' },
    { env: { SNAP: '1' } },
    { env: { APPIMAGE: '1' } },
    { argv: ['--user-data-dir=/custom'] },
  ]) {
    assert.equal(supportsLinuxDebUpdate({ ...context, ...over }), false);
  }
});

test('Linux installs only after quit, using a constant script with positional arguments', () => {
  const installer = '/tmp/a path;touch unsafe.deb';
  const spec = {
    installer,
    sha256: 'ab'.repeat(32),
    version: '20.3.2',
    userDataDir: '/home/test/.config/Luc',
    parentPid: 1234,
  };
  const args = linuxInstallArgs(spec);
  assert.equal(args[0], '-c');
  assert.equal(args[1], LINUX_INSTALL_SCRIPT);
  assert.equal(args[3], installer);
  assert.equal(args[4], spec.sha256);
  assert.equal(args[7], spec.userDataDir);
  assert.equal(args[8], '1234');
  assert.equal(args[9], '20.3.2');
  assert.ok(!args[1].includes(installer));
  assert.match(args[1], /sha256sum --check --status/);
  assert.match(args[1], /cp -a -- "\$data"/);
  assert.match(args[1], /pkexec \/opt\/Luc\/resources\/luc-install-update\.sh/);
  assert.match(args[1], /exec \/usr\/bin\/luc/);
  assert.ok(!args[1].includes('sudo'));
});

test('Linux install result is read once', () => {
  const root = fs.mkdtempSync(join(tmpdir(), 'luc-result-'));
  try {
    fs.writeFileSync(join(root, LINUX_UPDATE_RESULT), '126\n');
    assert.equal(consumeLinuxInstallResult(root), 126);
    assert.equal(consumeLinuxInstallResult(root), null);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

const hasDpkg = process.platform === 'linux' && fs.existsSync('/usr/bin/dpkg-deb');
test(
  'real Debian packages must match Luc identity, architecture and version',
  { skip: !hasDpkg },
  () => {
    const root = fs.mkdtempSync(join(tmpdir(), 'luc-deb-test-'));
    try {
      const build = (name, arch, version) => {
        const dir = join(root, name + '-' + arch + '-' + version);
        fs.mkdirSync(join(dir, 'DEBIAN'), { recursive: true });
        fs.writeFileSync(
          join(dir, 'DEBIAN', 'control'),
          `Package: ${name}\nVersion: ${version}\nArchitecture: ${arch}\nMaintainer: Luc <test@example.invalid>\nDescription: Test fixture\n`,
        );
        const deb = dir + '.deb';
        execFileSync('/usr/bin/dpkg-deb', ['--build', '--root-owner-group', dir, deb]);
        return deb;
      };
      assert.equal(isLucDeb(build('luc', 'amd64', '20.3.2'), '20.3.2'), true);
      assert.equal(isLucDeb(build('other', 'amd64', '20.3.2'), '20.3.2'), false);
      assert.equal(isLucDeb(build('luc', 'arm64', '20.3.2'), '20.3.2'), false);
      assert.equal(isLucDeb(build('luc', 'amd64', '20.3.1'), '20.3.2'), false);
      execFileSync('/bin/sh', ['-n', '-c', LINUX_INSTALL_SCRIPT]);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  },
);

test('Linux updates keep only their own 3 newest profile copies', () => {
  const lines = LINUX_INSTALL_SCRIPT.split('\n');
  const from = lines.findIndex((l) => l.includes('ls -1dt "$HOME"/Luc-update-backup.'));
  assert.ok(from > 0);
  const home = fs.mkdtempSync(join(tmpdir(), 'luc copies-'));
  try {
    const make = (name, seconds) => {
      fs.mkdirSync(join(home, name));
      fs.utimesSync(join(home, name), seconds, seconds);
    };
    [1, 2, 3, 4, 5].forEach((n) => make(`Luc-update-backup.aaaaa${n}`, n * 1000));
    make('Luc-backup.abc123', 1);
    execFileSync('/bin/sh', ['-c', lines.slice(from, from + 3).join('\n')], {
      env: { ...process.env, HOME: home },
    });
    assert.deepEqual(fs.readdirSync(home).sort(), [
      'Luc-backup.abc123',
      'Luc-update-backup.aaaaa3',
      'Luc-update-backup.aaaaa4',
      'Luc-update-backup.aaaaa5',
    ]);
  } finally {
    fs.rmSync(home, { recursive: true, force: true });
  }
});
