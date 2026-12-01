import { MatDialog, MatDialogRef } from '@angular/material/dialog';
import { SyncConfig } from '../../features/config/global-config.model';

/** Sync counts as set up once it is on with a provider chosen. */
export const isSyncSetUp = (sync: SyncConfig | undefined): boolean =>
  !!sync?.isEnabled && !!sync.syncProvider;

/**
 * Opens the sync settings.
 */
export const openSyncSettingsDialog = async (
  matDialog: MatDialog,
  _sync: SyncConfig | undefined,
): Promise<MatDialogRef<unknown>> => {
  // Luc: the sign-in dialog only offers SuperSync (the upstream author's
  // server), which Luc hides, so the sync settings always open directly.
  const { DialogSyncCfgComponent } =
    await import('./dialog-sync-cfg/dialog-sync-cfg.component');
  return matDialog.open(DialogSyncCfgComponent);
};
