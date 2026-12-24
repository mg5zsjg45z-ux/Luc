import type { App } from 'electron';
import { cpSync, existsSync, mkdtempSync, renameSync, rmSync } from 'fs';
import { basename, dirname, join } from 'path';

/**
 * Luc uses its own profile and instance lock on Linux and Windows.
 * Locate the legacy profile explicitly: the default Electron path now comes
 * from the new package name, so it no longer points to the old profile.
 * Copy into a staging directory and publish atomically. Never delete the
 * original, merge profiles, or copy an actively locked database.
 * Must run before the normal single-instance lock and before app.setName().
 */
export const LUC_USER_DATA_DIR_NAME = 'Luc';

type MigrationApp = Pick<
  App,
  'getPath' | 'setPath' | 'requestSingleInstanceLock' | 'releaseSingleInstanceLock'
>;

/** Folder names of the profiles this app may have been copied from. */
export const LEGACY_USER_DATA_DIR_NAMES = ['superProductivity', 'superproductivity'];

export const applyLucUserDataDir = (
  app: MigrationApp,
  platform: NodeJS.Platform,
  argv: readonly string[],
  log: (...args: unknown[]) => void = () => undefined,
): void => {
  if (platform !== 'linux' && platform !== 'win32' && platform !== 'darwin') return;
  if (argv.some((val) => val.includes('--user-data-dir='))) return;

  const defaultDir = app.getPath('userData');
  const parent = dirname(defaultDir);
  const newDir = join(parent, LUC_USER_DATA_DIR_NAME);

  // A previously migrated profile is authoritative, even if a legacy backup
  // still exists. This also prevents repeated migration during upgrades.
  if (existsSync(newDir)) {
    app.setPath('userData', newDir);
    return;
  }

  const oldDir = [
    ...LEGACY_USER_DATA_DIR_NAMES.map((name) => join(parent, name)),
    defaultDir,
  ].find((dir) => dir !== newDir && existsSync(dir));

  if (!oldDir) {
    app.setPath('userData', newDir);
    return;
  }

  // Older macOS builds did not take an instance lock. Retain their existing
  // profile rather than risk copying a database while another Mac app writes.
  // Fresh macOS installs still use the new Luc folder.
  if (platform === 'darwin') {
    app.setPath('userData', oldDir);
    return;
  }

  // Set the actual source path before acquiring its lock, even when the
  // default path already points to the new lowercase npm package name.
  app.setPath('userData', oldDir);
  if (!app.requestSingleInstanceLock()) {
    log('Luc data migration skipped: old data folder is in use');
    return;
  }

  let tmpDir: string | undefined;
  try {
    tmpDir = mkdtempSync(join(parent, '.Luc-migrating-'));
    cpSync(oldDir, tmpDir, {
      recursive: true,
      verbatimSymlinks: true,
      // Backups are listed and pruned by date: keep the original ones.
      preserveTimestamps: true,
      filter: (src) => !/^(LOCK|lockfile|Singleton.*)$/.test(basename(src)),
    });
    if (existsSync(newDir)) {
      throw new Error('Luc data directory appeared during migration');
    }
    renameSync(tmpDir, newDir);
  } catch (e) {
    log('Luc data migration failed, keeping old data folder', e);
    if (tmpDir) {
      try {
        rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // Keep the original profile regardless of staging cleanup errors.
      }
    }
    return;
  } finally {
    app.releaseSingleInstanceLock();
  }

  app.setPath('userData', newDir);
  log('Luc data directory migrated; the original profile was retained.');
};
