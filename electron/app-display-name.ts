import type { App } from 'electron';

/**
 * Luc: shows "Luc" as the app name (title of the native confirm/alert
 * boxes, message boxes) while keeping the selected or migrated data folder.
 * Electron would otherwise rederive it from the package or display name.
 *
 * Pins the current userData path first, then renames — the same order the
 * Linux build uses (#8640). Must run after every `app.setPath('userData')`
 * (e.g. `--user-data-dir=`).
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
