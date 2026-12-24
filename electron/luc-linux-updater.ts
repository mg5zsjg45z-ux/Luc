import { execFileSync, spawn } from 'child_process';
import { existsSync, readFileSync, unlinkSync } from 'fs';
import { join } from 'path';

export type LinuxInstallSpec = {
  installer: string;
  sha256: string;
  version: string;
  userDataDir: string;
  parentPid: number;
};

// Do not offer a Debian package to Snap, AppImage, RPM, dev mode or another
// architecture. Linux CI currently publishes and smoke-tests amd64 only.
export const supportsLinuxDebUpdate = ({
  platform,
  arch,
  appPath,
  packaged,
  env,
  argv,
}: {
  platform: NodeJS.Platform;
  arch: string;
  appPath: string;
  packaged: boolean;
  env: NodeJS.ProcessEnv;
  argv: readonly string[];
}): boolean =>
  packaged &&
  platform === 'linux' &&
  arch === 'x64' &&
  appPath.startsWith('/opt/Luc/resources/') &&
  !env.SNAP &&
  !env.APPIMAGE &&
  !argv.some((arg) => arg.startsWith('--user-data-dir='));

export const isInstalledLucDeb = (): boolean => {
  try {
    return (
      execFileSync('/usr/bin/dpkg-query', ['-W', '-f=${Status}', 'luc'], {
        encoding: 'utf8',
        timeout: 5_000,
      }).trim() === 'install ok installed'
    );
  } catch {
    return false;
  }
};

export const isPrivilegedInstallerAvailable = (): boolean =>
  existsSync('/usr/bin/pkexec') && existsSync('/opt/Luc/resources/luc-install-update.sh');

export const isLucDeb = (installer: string, version: string): boolean => {
  try {
    const field = (name: string): string =>
      execFileSync('/usr/bin/dpkg-deb', ['-f', installer, name], {
        encoding: 'utf8',
        timeout: 10_000,
      }).trim();
    return (
      field('Package') === 'luc' &&
      field('Architecture') === 'amd64' &&
      field('Version') === version
    );
  } catch {
    return false;
  }
};

export const LINUX_UPDATE_LOG = 'luc-linux-update.log';
export const LINUX_UPDATE_RESULT = 'luc-linux-update-result';

// The shell script is constant. Every dynamic value is passed as an argument,
// never interpolated into the shell code. It runs as the logged-in user.
// Only the installed, root-owned helper is elevated via PolicyKit.
// A second hash check protects the download between preparation and quit.
// Restart Luc as the original non-root user even if authorization is cancelled.
export const LINUX_INSTALL_SCRIPT = [
  'installer="$1"',
  'sha="$2"',
  'log="$3"',
  'result="$4"',
  'data="$5"',
  'parent="$6"',
  'version="$7"',
  'i=0',
  'while /bin/kill -0 "$parent" 2>/dev/null && [ "$i" -lt 30 ]; do',
  '  sleep 1',
  '  i=$((i + 1))',
  'done',
  'if /bin/kill -0 "$parent" 2>/dev/null; then',
  '  printf "%s\\n" "Luc is still running; update skipped." > "$log"',
  '  code=124',
  'elif pgrep -u "$(id -u)" -f "^/opt/Luc/(luc|luc-bin)( |$)" >/dev/null 2>&1; then',
  '  printf "%s\\n" "Another Luc instance is running; update skipped." > "$log"',
  '  code=124',
  'elif ! printf "%s  %s\\n" "$sha" "$installer" | /usr/bin/sha256sum --check --status; then',
  '  printf "%s\\n" "Luc installer checksum mismatch; installation skipped." > "$log"',
  '  code=125',
  'elif backup=$(mktemp -d "$HOME/Luc-update-backup.XXXXXX") && cp -a -- "$data" "$backup/profile"; then',
  '  printf "Luc profile backup: %s\\n" "$backup" > "$log"',
  // Keep the 3 newest copies made by updates; the installer script's own
  // Luc-backup.* folders are never touched.
  '  ls -1dt "$HOME"/Luc-update-backup.?????? 2>/dev/null | tail -n +4 | while IFS= read -r old; do',
  '    if [ -d "$old" ] && [ ! -L "$old" ]; then rm -rf -- "$old"; fi',
  '  done',
  '  if printf "%s  %s\\n" "$sha" "$installer" | /usr/bin/sha256sum --check --status; then',
  '    /usr/bin/pkexec /opt/Luc/resources/luc-install-update.sh "$installer" "$sha" "$version" >> "$log" 2>&1',
  '    code=$?',
  '  else',
  '    printf "%s\\n" "Luc installer checksum mismatch after backup; installation skipped." >> "$log"',
  '    code=125',
  '  fi',
  'else',
  // A partial copy is useless and would keep a full disk full.
  '  if [ -n "$backup" ]; then rm -rf -- "$backup"; fi',
  '  printf "%s\\n" "Luc profile backup failed; installation skipped." > "$log"',
  '  code=126',
  'fi',
  'printf "%s\\n" "$code" > "$result"',
  'exec /usr/bin/luc',
].join('\n');

export const linuxInstallArgs = (spec: LinuxInstallSpec): string[] => [
  '-c',
  LINUX_INSTALL_SCRIPT,
  'luc-linux-update',
  spec.installer,
  spec.sha256,
  join(spec.userDataDir, LINUX_UPDATE_LOG),
  join(spec.userDataDir, LINUX_UPDATE_RESULT),
  spec.userDataDir,
  String(spec.parentPid),
  spec.version,
];

export const startLinuxInstaller = (
  spec: LinuxInstallSpec,
  onError: (e: Error) => void,
): void => {
  const child = spawn('/bin/sh', linuxInstallArgs(spec), {
    detached: true,
    stdio: 'ignore',
  });
  child.once('error', onError);
  child.unref();
};

export const consumeLinuxInstallResult = (userDataDir: string): number | null => {
  const path = join(userDataDir, LINUX_UPDATE_RESULT);
  try {
    const result = readFileSync(path, 'utf8').trim();
    unlinkSync(path);
    return /^\d{1,3}$/.test(result) ? Number(result) : null;
  } catch {
    return null;
  }
};
