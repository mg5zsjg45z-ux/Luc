import { ErrorHandler, inject, Injectable, Injector } from '@angular/core';
import { isObject } from '../../util/is-object';
import { getErrorTxt } from '../../util/get-error-text';
import { IS_ELECTRON } from '../../app.constants';
import {
  createErrorAlert,
  isHandledError,
  logAdvancedStacktrace,
} from './global-error-handler.util';
import { saveBeforeLastErrorActionLog } from '../../util/action-logger';
import { recordCriticalErrorTime } from '../../util/critical-error-signal';
import { error } from 'electron-log/renderer';
import { BackupService } from '../../op-log/backup/backup.service';
import { CompleteBackup } from '../../op-log/sync-exports';
import { Log } from '../log';
import { ChunkLoadRecoveryService } from './chunk-load-recovery.service';
import { isChunkLoadError } from './is-chunk-load-error.util';

let isErrorAlertShown = false;

@Injectable()
export class GlobalErrorHandler implements ErrorHandler {
  private injector = inject<Injector>(Injector);

  // TODO Cleanup this mess
  async handleError(err: unknown): Promise<void> {
    const errStr = typeof err === 'string' ? err : String(err);
    // Suppress known error NG03402 which often happens when exiting the app while an animation is running
    if (errStr.includes('NG03402')) {
      Log.warn('Suppressing NG03402 error:', err);
      return;
    }

    // Suppress MatFormField onContainerClick timing errors that occur when form fields
    // are destroyed during rapid state changes (e.g., during sync). These are purely
    // UI-related race conditions that don't affect functionality or state.
    if (errStr.includes('onContainerClick')) {
      Log.warn('Suppressing MatFormField timing error (likely during sync):', err);
      return;
    }

    // The site was updated while this page was open: offer the new version
    // instead of the crash dialog.
    if (isChunkLoadError(err) && this._offerReload()) {
      Log.warn('Lazy part of the app could not be loaded:', err);
      return;
    }

    let simpleStack = '';
    if (
      err &&
      typeof err === 'object' &&
      'stack' in err &&
      typeof err.stack === 'string'
    ) {
      simpleStack = err.stack;
    }
    Log.err('GLOBAL_ERROR_HANDLER', err);

    // if not our custom error handler we have a critical error on our hands
    if (!isHandledError(err) && !isErrorAlertShown) {
      // we only show the alert for the very first error, as it probably is the most helpful one
      // NOTE we need to set isErrorAlertShow before any async action, since errors thrown at the same time might
      // still show multiple dialogs
      isErrorAlertShown = true;
      const errorStr = this._getErrorStr(err) || errStr;
      saveBeforeLastErrorActionLog();
      // Hold off the rating prompt for a cooldown after a real crash.
      recordCriticalErrorTime();
      createErrorAlert(errorStr, simpleStack, err, await this._getUserData());
    }

    if (IS_ELECTRON) {
      error('Frontend Error:', err, simpleStack);
    }

    const additionalLog = IS_ELECTRON
      ? (stack: unknown) => error('Frontend Error Stack:', stack)
      : () => null;

    logAdvancedStacktrace(err, additionalLog).then();

    if (!isHandledError(err)) {
      // NOTE: rethrow the error otherwise it gets swallowed
      throw err;
    }
  }

  private _offerReload(): boolean {
    try {
      return this.injector.get(ChunkLoadRecoveryService).offerReload();
    } catch (e) {
      Log.err('Cannot offer reload after failed lazy load', e);
      return false;
    }
  }

  private _getErrorStr(err: unknown): string {
    if (isObject(err)) {
      const str = getErrorTxt(err);
      return typeof str === 'string'
        ? str
        : 'Unable to parse error string. Please see console error';
    } else {
      return String(err);
    }
  }

  private async _getUserData(): Promise<CompleteBackup<any> | undefined> {
    try {
      return await this.injector.get(BackupService).loadCompleteBackup(true);
    } catch (e) {
      Log.err('Cannot load user data for error modal');
      Log.err(e);
      return undefined;
    }
  }
}
