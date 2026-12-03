import { DestroyRef, inject, Injectable } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';
import { exhaustMap, filter } from 'rxjs/operators';
import { IS_ELECTRON } from '../../app.constants';
import { ExecBeforeCloseService } from '../../core/electron/exec-before-close.service';
import { SnackService } from '../../core/snack/snack.service';
import { SyncWrapperService } from '../../imex/sync/sync-wrapper.service';
import { SyncStatus } from '../../op-log/sync-providers/provider.const';
import { T } from '../../t.const';
import { GlobalConfigService } from '../config/global-config.service';
import { UiHelperService } from '../ui-helper/ui-helper.service';
import { DialogConfirmComponent } from '../../ui/dialog-confirm/dialog-confirm.component';
import {
  DialogLucCloseComponent,
  LucCloseChoice,
  LucCloseDialogData,
} from './dialog-luc-close.component';

export const LUC_CLOSE_PROMPT_ID = 'LUC_CLOSE_PROMPT';

export const isSyncResultOk = (result: SyncStatus | 'HANDLED_ERROR'): boolean =>
  result === SyncStatus.InSync ||
  result === SyncStatus.UpdateRemote ||
  result === SyncStatus.UpdateRemoteAll ||
  result === SyncStatus.UpdateLocal ||
  result === SyncStatus.UpdateLocalAll;

/**
 * Luc: every quit asks whether to just quit, sync and quit, or sync, erase
 * this PC's data and quit (shared PCs). Erasing only happens after a
 * successful sync, so nothing unsynced is lost.
 */
@Injectable({ providedIn: 'root' })
export class LucClosePromptService {
  private _execBeforeCloseService = inject(ExecBeforeCloseService);
  private _globalConfigService = inject(GlobalConfigService);
  private _syncWrapperService = inject(SyncWrapperService);
  private _snackService = inject(SnackService);
  private _uiHelperService = inject(UiHelperService);
  private _matDialog = inject(MatDialog);
  private _destroyRef = inject(DestroyRef);
  private _isInit = false;

  init(): void {
    if (!IS_ELECTRON || this._isInit) {
      return;
    }
    this._isInit = true;
    this._execBeforeCloseService.schedule(LUC_CLOSE_PROMPT_ID);
    this._execBeforeCloseService.onBeforeClose$
      .pipe(
        filter((ids) => ids.includes(LUC_CLOSE_PROMPT_ID)),
        exhaustMap(() =>
          this._handleClose().catch(() =>
            // never trap the user in a pending quit
            this._execBeforeCloseService.setDone(LUC_CLOSE_PROMPT_ID),
          ),
        ),
        takeUntilDestroyed(this._destroyRef),
      )
      .subscribe();
  }

  private async _handleClose(): Promise<void> {
    this._uiHelperService.focusApp();
    const isSyncEnabled = !!this._globalConfigService.cfg()?.sync?.isEnabled;
    const choice = await firstValueFrom(
      this._matDialog
        .open<
          DialogLucCloseComponent,
          LucCloseDialogData,
          LucCloseChoice
        >(DialogLucCloseComponent, { data: { isSyncEnabled }, autoFocus: true, restoreFocus: true })
        .afterClosed(),
    );

    switch (choice) {
      case 'quit':
        this._execBeforeCloseService.setDone(LUC_CLOSE_PROMPT_ID);
        return;
      case 'sync-quit':
        if (await this._syncOrWarn()) {
          this._execBeforeCloseService.setDone(LUC_CLOSE_PROMPT_ID);
        }
        return;
      case 'wipe-quit':
        if (await this._syncOrWarn()) {
          window.ea.wipeLocalDataAndQuit();
        }
        return;
      case 'wipe-nosync-quit':
        if (await this._confirmWipeWithoutSync()) {
          window.ea.wipeLocalDataAndQuit();
        }
        return;
      default:
        // cancel: the quit stays on hold, the app keeps running
        return;
    }
  }

  private _confirmWipeWithoutSync(): Promise<boolean> {
    return firstValueFrom(
      this._matDialog
        .open(DialogConfirmComponent, {
          restoreFocus: true,
          data: {
            message: T.F.LUC_CLOSE.WIPE_NO_SYNC_CONFIRM,
            okTxt: T.F.LUC_CLOSE.WIPE_NO_SYNC_QUIT,
            titleIcon: 'warning',
          },
        })
        .afterClosed(),
    ).then((r) => !!r);
  }

  private async _syncOrWarn(): Promise<boolean> {
    const isOk = isSyncResultOk(await this._syncWrapperService.sync(true));
    if (!isOk) {
      this._snackService.open({ type: 'ERROR', msg: T.F.LUC_CLOSE.SYNC_FAILED });
    }
    return isOk;
  }
}
