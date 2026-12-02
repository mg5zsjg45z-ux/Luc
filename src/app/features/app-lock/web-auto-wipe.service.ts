import { DestroyRef, inject, Injectable } from '@angular/core';
import { IS_ELECTRON } from '../../app.constants';
import { SnackService } from '../../core/snack/snack.service';
import { SyncWrapperService } from '../../imex/sync/sync-wrapper.service';
import { wipeBrowserDataAndReload } from '../../imex/sync/dialog-sync-cfg/wipe-browser-data.util';
import { T } from '../../t.const';
import { GlobalConfigService } from '../config/global-config.service';
import { isSyncResultOk } from './luc-close-prompt.service';

/** Luc (web version): idle time after which this browser's data is erased. */
export const WEB_AUTO_WIPE_IDLE_MINUTES = 5;
const ACTIVITY_EVENTS = ['mousedown', 'keydown', 'touchstart', 'wheel'] as const;

/**
 * Without sync the browser holds the only copy, so it is never erased then.
 */
export const shouldAutoWipe = (
  idleMs: number,
  isSyncEnabled: boolean,
  idleMinutes: number = WEB_AUTO_WIPE_IDLE_MINUTES,
): boolean => isSyncEnabled && idleMs > idleMinutes * 60 * 1000;

/**
 * Luc (web version only, always on): after 5 idle minutes the app syncs,
 * erases everything this browser stored and signs out. Nothing is erased when
 * sync is off or the sync fails, so no data is lost.
 */
@Injectable({ providedIn: 'root' })
export class WebAutoWipeService {
  private _syncWrapperService = inject(SyncWrapperService);
  private _globalConfigService = inject(GlobalConfigService);
  private _snackService = inject(SnackService);
  private _destroyRef = inject(DestroyRef);
  private _lastActivity = Date.now();
  private _timer?: ReturnType<typeof setInterval>;
  private _isWiping = false;
  private readonly _onActivity = (): void => {
    this._lastActivity = Date.now();
  };

  init(): void {
    if (IS_ELECTRON || this._timer) {
      return;
    }
    ACTIVITY_EVENTS.forEach((ev) =>
      window.addEventListener(ev, this._onActivity, { passive: true }),
    );
    this._timer = setInterval(() => void this._checkIdle(), 30 * 1000);
    this._destroyRef.onDestroy(() => {
      clearInterval(this._timer);
      ACTIVITY_EVENTS.forEach((ev) => window.removeEventListener(ev, this._onActivity));
    });
  }

  private async _checkIdle(): Promise<void> {
    const isSyncEnabled = !!this._globalConfigService.cfg()?.sync?.isEnabled;
    if (
      this._isWiping ||
      !shouldAutoWipe(Date.now() - this._lastActivity, isSyncEnabled)
    ) {
      return;
    }
    this._isWiping = true;
    try {
      if (isSyncResultOk(await this._syncWrapperService.sync(true))) {
        await wipeBrowserDataAndReload();
        return;
      }
      this._snackService.open({ type: 'ERROR', msg: T.F.LUC_CLOSE.SYNC_FAILED });
    } finally {
      this._isWiping = false;
    }
  }
}
