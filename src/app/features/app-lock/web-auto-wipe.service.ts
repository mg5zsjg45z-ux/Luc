import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DestroyRef, inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { pairwise } from 'rxjs/operators';
import { SyncProviderManager } from '../../op-log/sync-providers/provider-manager.service';
import { Store } from '@ngrx/store';
import { IS_ELECTRON } from '../../app.constants';
import { IS_NATIVE_PLATFORM } from '../../util/is-native-platform';
import { selectTimer } from '../focus-mode/store/focus-mode.selectors';
import { readDrafts } from '../notes-vault/note-draft.util';
import { LS } from '../../core/persistence/storage-keys.const';
import { SnackService } from '../../core/snack/snack.service';
import { SyncConfirmedUploadService } from '../../imex/sync/sync-confirmed-upload.service';
import { SyncWrapperService } from '../../imex/sync/sync-wrapper.service';
import { wipeBrowserDataAndReload } from '../../imex/sync/dialog-sync-cfg/wipe-browser-data.util';
import { T } from '../../t.const';
import {
  clearBrowserCachesOnly,
  decideWebCleanup,
  getBrowserUsageBytes,
} from './web-cache-policy';
import { GlobalConfigService } from '../config/global-config.service';

/** Luc (web version): idle time after which this browser's data is erased. */
export const WEB_AUTO_WIPE_IDLE_MINUTES = 1;
const ACTIVITY_EVENTS = [
  'mousedown',
  'keydown',
  'touchstart',
  'wheel',
  'pointerdown',
] as const;
const CHECK_INTERVAL_MS = 30 * 1000;
/** A tick this late means the computer slept (or the tab was frozen). */
const SUSPEND_GAP_MS = 3 * CHECK_INTERVAL_MS;
/** After a failed sync, wait this long before trying again (no error spam). */
const RETRY_AFTER_FAILURE_MS = 5 * 60 * 1000;
const ACTIVITY_WRITE_THROTTLE_MS = 5 * 1000;
const USAGE_CHECK_INTERVAL_MS = 10 * 60 * 1000;
const FIRST_SYNC_FLAG = 'LUC_WEB_FIRST_SYNC_DONE';

/**
 * Without sync the browser holds the only copy, so it is never erased then.
 */
export const shouldAutoWipe = (
  idleMs: number,
  isSyncEnabled: boolean,
  idleMinutes: number = WEB_AUTO_WIPE_IDLE_MINUTES,
): boolean => isSyncEnabled && idleMs > idleMinutes * 60 * 1000;

/**
 * Luc (web version only, always on): after 1 idle minute the app syncs,
 * erases everything this browser stored and signs out. Nothing is erased when
 * sync is off or the sync fails, or while a focus session or unsaved note text
 * exists, so no data is lost.
 */
@Injectable({ providedIn: 'root' })
export class WebAutoWipeService {
  private _syncWrapperService = inject(SyncWrapperService);
  private _confirmedUpload = inject(SyncConfirmedUploadService);
  private _providerManager = inject(SyncProviderManager);
  private _globalConfigService = inject(GlobalConfigService);
  private _snackService = inject(SnackService);
  private _destroyRef = inject(DestroyRef);
  private _focusTimer = inject(Store).selectSignal(selectTimer);
  private _lastActivity = Date.now();
  private _timer?: ReturnType<typeof setInterval>;
  private _isWiping = false;
  private _lastTick = Date.now();
  private _lastActivityWrite = 0;
  private _retryNotBefore = 0;
  private _lastUsageCheck = 0;
  private readonly _onActivity = (): void => {
    this._markActive();
  };
  private readonly _onVisible = (): void => {
    if (document.visibilityState === 'visible') {
      this._markActive();
    }
  };

  init(): void {
    // The phone app keeps its data: erasing is only for browsers.
    if (IS_ELECTRON || IS_NATIVE_PLATFORM || this._timer) {
      return;
    }
    ACTIVITY_EVENTS.forEach((ev) =>
      window.addEventListener(ev, this._onActivity, { passive: true }),
    );
    document.addEventListener('visibilitychange', this._onVisible);
    this._warnUntilFirstSync();
    this._timer = setInterval(() => void this._checkIdle(), CHECK_INTERVAL_MS);
    this._destroyRef.onDestroy(() => {
      clearInterval(this._timer);
      document.removeEventListener('visibilitychange', this._onVisible);
      ACTIVITY_EVENTS.forEach((ev) => window.removeEventListener(ev, this._onActivity));
    });
  }

  /**
   * Activity is shared through localStorage so an idle background tab never
   * erases the browser storage while the user works in another tab.
   */
  private _markActive(): void {
    const now = Date.now();
    this._lastActivity = now;
    if (now - this._lastActivityWrite < ACTIVITY_WRITE_THROTTLE_MS) {
      return;
    }
    this._lastActivityWrite = now;
    try {
      localStorage.setItem(LS.LUC_WEB_LAST_ACTIVITY, String(now));
    } catch {
      // storage may be blocked; the per-tab value still works
    }
  }

  private _getLastActivity(): number {
    try {
      const shared = Number(localStorage.getItem(LS.LUC_WEB_LAST_ACTIVITY));
      return Number.isFinite(shared)
        ? Math.max(this._lastActivity, shared)
        : this._lastActivity;
    } catch {
      return this._lastActivity;
    }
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
    // Only ask to wait when a sync provider is connected: a purely local first use
    // has nothing to wait for (the sync is off by default), and the "create your
    // first task" hint must not be contradicted by a "wait" notice.
    if (this._globalConfigService.cfg()?.sync?.isEnabled) {
      this._snackService.open({
        type: 'CUSTOM',
        ico: 'info',
        msg: T.F.LUC_CLOSE.WEB_FRESH_COPY,
        config: { duration: 8000 },
      });
    }
    this._syncWrapperService.isSyncInProgress$
      .pipe(pairwise(), takeUntilDestroyed(this._destroyRef))
      .subscribe(async ([was, now]) => {
        if (!was || now || !this._globalConfigService.cfg()?.sync?.isEnabled) {
          return;
        }
        // The first sync only counts when it actually finished well (IN_SYNC),
        // not merely when the activity stopped (e.g. after an error).
        const status = await firstValueFrom(this._providerManager.syncStatus$);
        if (status !== 'IN_SYNC') {
          return;
        }
        try {
          localStorage.setItem(FIRST_SYNC_FLAG, '1');
        } catch {
          // ignore
        }
      });
  }

  private async _checkIdle(): Promise<void> {
    const now = Date.now();
    // Waking up from sleep: the user is just coming back, so give them the
    // full idle time instead of signing them out the moment the PC wakes.
    const wasSuspended = now - this._lastTick > SUSPEND_GAP_MS;
    this._lastTick = now;
    if (wasSuspended) {
      this._markActive();
      return;
    }
    if (now < this._retryNotBefore) {
      return;
    }
    if (!this._isWiping) {
      void this._maybeClearCaches();
    }
    const isSyncEnabled = !!this._globalConfigService.cfg()?.sync?.isEnabled;
    if (this._isWiping || !shouldAutoWipe(now - this._getLastActivity(), isSyncEnabled)) {
      return;
    }
    if (this._hasWorkInProgress()) {
      // Shared through localStorage, so an idle second tab waits as well.
      this._markActive();
      return;
    }
    this._isWiping = true;
    try {
      if (await this._confirmedUpload.syncAndConfirmEverythingUploaded()) {
        // Last guard: the user may have come back, or edited, during the sync.
        const isStillIdle = shouldAutoWipe(Date.now() - this._getLastActivity(), true);
        if (
          isStillIdle &&
          !this._hasWorkInProgress() &&
          (await this._confirmedUpload.isEverythingUploadedNow())
        ) {
          await wipeBrowserDataAndReload();
          return;
        }
        return;
      }
      this._retryNotBefore = Date.now() + RETRY_AFTER_FAILURE_MS;
      this._snackService.open({ type: 'ERROR', msg: T.F.LUC_CLOSE.SYNC_FAILED });
    } finally {
      this._isWiping = false;
    }
  }

  /** A focus session (even paused) or note text not saved yet exists only here. */
  private _hasWorkInProgress(): boolean {
    return this._focusTimer().purpose !== null || Object.keys(readDrafts()).length > 0;
  }

  /** While the user works: drop only rebuildable app files when storage is large. */
  private async _maybeClearCaches(): Promise<void> {
    const now = Date.now();
    if (now - this._lastUsageCheck < USAGE_CHECK_INTERVAL_MS) {
      return;
    }
    this._lastUsageCheck = now;
    const action = decideWebCleanup({
      isWeb: !IS_ELECTRON,
      isSyncEnabled: !!this._globalConfigService.cfg()?.sync?.isEnabled,
      idleMs: 0,
      idleMinutes: WEB_AUTO_WIPE_IDLE_MINUTES,
      isEverythingUploaded: await this._confirmedUpload.isEverythingUploadedNow(),
      usageBytes: await getBrowserUsageBytes(),
    });
    if (action === 'CLEAR_CACHES_ONLY') {
      await clearBrowserCachesOnly();
    }
  }
}
