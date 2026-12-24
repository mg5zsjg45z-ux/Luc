import { existsSync, lstatSync, readdirSync, rmSync } from 'fs';
import { join, resolve } from 'path';
import { LEGACY_USER_DATA_DIR_NAMES, LUC_USER_DATA_DIR_NAME } from './luc-user-data-dir';

/** Copies left in the home folder by the updater and by the installer script. */
const HOME_BACKUP_RE = /^Luc-(update-)?backup\.[A-Za-z0-9]{6}$/;

/** Pictures stored as files, which clearing the browser storage does not remove. */
const IMAGE_DIRS = ['clipboard-images', 'bg-images'];

const isRealDir = (path: string): boolean => {
  try {
    return lstatSync(path).isDirectory();
  } catch {
    return false;
  }
};

export const lucImageDirs = (userData: string): string[] =>
  IMAGE_DIRS.map((name) => join(userData, name)).filter(isRealDir);

/**
 * Older copies of the whole Luc profile on this PC. The legacy profile counts
 * only when Luc runs from its own default folder, never from a custom one, and
 * the profile in use is never listed.
 */
export const findOldLucCopies = (paths: {
  userData: string;
  appData: string;
  home: string;
}): string[] => {
  const current = resolve(paths.userData);
  const legacy =
    current === resolve(paths.appData, LUC_USER_DATA_DIR_NAME)
      ? LEGACY_USER_DATA_DIR_NAMES.map((name) => join(paths.appData, name))
      : [];
  let homeNames: string[] = [];
  try {
    homeNames = readdirSync(paths.home).filter((name) => HOME_BACKUP_RE.test(name));
  } catch {
    // An unreadable home folder has nothing we could delete either.
  }
  return [...legacy, ...homeNames.map((name) => join(paths.home, name))].filter(
    isRealDir,
  );
};

/** Deletes the folders and returns the ones that are still there. */
export const removeDirs = (dirs: readonly string[]): string[] =>
  dirs.filter((dir) => {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // Reported below: the folder still exists.
    }
    return existsSync(dir);
  });
