import type { App } from 'electron';

/**
 * Luc: shows "Luc" as the app name (title of the native confirm/alert
 * boxes, message boxes) while keeping the data folder, which Electron derives
 * from the package `name` (`superProductivity`) and must never move.
 *
 * Pins the current userData path first, then renames — the same order the
 * Linux build uses (#8640). Must run after every `app.setPath('userData')`
 * (e.g. `--user-data-dir=`) and before the single-instance lock.
 */
export const applyAppDisplayName = (
  app: Pick<App, 'getPath' | 'setPath' | 'setName'>,
  platform: NodeJS.Platform,
  displayName: string,
): void => {
  if (platform !== 'linux' && platform !== 'win32') return;
  const userDataPath = app.getPath('userData');
  app.setPath('userData', userDataPath);
  app.setName(displayName);
};
