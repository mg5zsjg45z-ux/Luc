import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DestroyRef, inject, Injectable } from '@angular/core';
import { pairwise } from 'rxjs/operators';
import { IS_ELECTRON } from '../../app.constants';
import { SnackService } from '../../core/snack/snack.service';
import { SyncWrapperService } from '../../imex/sync/sync-wrapper.service';
import { wipeBrowserDataAndReload } from '../../imex/sync/dialog-sync-cfg/wipe-browser-data.util';
import { T } from '../../t.const';
import { GlobalConfigService } from '../config/global-config.service';
import { isSyncResultOk } from './luc-close-prompt.service';

/** Luc (web version): idle time after which this browser's data is erased. */
export const WEB_AUTO_WIPE_IDLE_MINUTES = 5;
const FIRST_SYNC_FLAG = 'LUC_WEB_FIRST_SYNC_DONE';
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
    this._warnUntilFirstSync();
    this._timer = setInterval(() => void this._checkIdle(), 30 * 1000);
    this._destroyRef.onDestroy(() => {
      clearInterval(this._timer);
      ACTIVITY_EVENTS.forEach((ev) => window.removeEventListener(ev, this._onActivity));
    });
  }

  /**
   * A fresh browser copy (first visit or after an erase) must finish its first
   * sync before the user creates tasks: a task made first can trigger the
   * "use my data" prompt, and accepting it would overwrite the server.
   * The flag lives in localStorage, so every erase resets it.
   */
  private _warnUntilFirstSync(): void {
    try {
      if (localStorage.getItem(FIRST_SYNC_FLAG)) {
        return;
      }
    } catch {
      return;
    }
    this._snackService.open({
      type: 'CUSTOM',
      ico: 'info',
      msg: T.F.LUC_CLOSE.WEB_FRESH_COPY,
      config: { duration: 20000 },
    });
    this._syncWrapperService.isSyncInProgress$
      .pipe(pairwise(), takeUntilDestroyed(this._destroyRef))
      .subscribe(([was, now]) => {
        if (was && !now && this._globalConfigService.cfg()?.sync?.isEnabled) {
          try {
            localStorage.setItem(FIRST_SYNC_FLAG, '1');
          } catch {
            // ignore
          }
        }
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
