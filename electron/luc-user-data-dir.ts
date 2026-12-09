import type { App } from 'electron';
import { cpSync, existsSync, mkdirSync, renameSync, rmSync } from 'fs';
import { basename, dirname, join } from 'path';

/**
 * Luc: own data folder on Windows (%APPDATA%\Luc).
 *
 * Electron derives the default folder from package.json `name`, which Luc
 * kept as `superProductivity` — the same folder (and the same single-instance
 * lock, which lives in that folder) as the original Super Productivity app.
 * Installing the original made it focus/open Luc instead of itself.
 *
 * First run after this change: COPY the old folder to the new one (the old
 * one stays as a backup). Any failure leaves the old folder in use, so data
 * is never lost; the migration is retried on the next start.
 *
 * Must run before `app.requestSingleInstanceLock()` and before
 * `applyAppDisplayName`.
 */
export const LUC_USER_DATA_DIR_NAME = 'Luc';

type MigrationApp = Pick<
  App,
  'getPath' | 'setPath' | 'requestSingleInstanceLock' | 'releaseSingleInstanceLock'
>;

export const applyLucUserDataDir = (
  app: MigrationApp,
  platform: NodeJS.Platform,
  argv: readonly string[],
  log: (...args: unknown[]) => void = () => undefined,
): void => {
  if (platform !== 'win32') return;
  if (argv.some((val) => val.includes('--user-data-dir='))) return;

  const oldDir = app.getPath('userData');
  const newDir = join(dirname(oldDir), LUC_USER_DATA_DIR_NAME);
  if (basename(oldDir) === LUC_USER_DATA_DIR_NAME) return;

  if (existsSync(newDir) || !existsSync(oldDir)) {
    app.setPath('userData', newDir);
    return;
  }

  // The old folder is still in use by a running instance (old Luc or the
  // original app): do not copy a half-written database. Keep the old path;
  // the normal single-instance check then handles it as before.
  if (!app.requestSingleInstanceLock()) {
    log('Luc data migration skipped: old data folder is in use');
    return;
  }

  const tmpDir = `${newDir}.migrating`;
  try {
    rmSync(tmpDir, { recursive: true, force: true });
    mkdirSync(tmpDir, { recursive: true });
    cpSync(oldDir, tmpDir, {
      recursive: true,
      filter: (src) => !/[\\/](LOCK|lockfile|SingletonLock)$/.test(src),
    });
    renameSync(tmpDir, newDir);
  } catch (e) {
    log('Luc data migration failed, keeping old data folder', e);
    try {
      rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore
    }
    app.releaseSingleInstanceLock();
    return;
  }

  app.releaseSingleInstanceLock();
  app.setPath('userData', newDir);
};
