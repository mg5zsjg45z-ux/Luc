import { Injectable, inject } from '@angular/core';
import { SwUpdate } from '@angular/service-worker';
import { IS_ELECTRON } from '../../app.constants';
import { Log } from '../../core/log';
import { SyncWrapperService } from '../../imex/sync/sync-wrapper.service';
import { isOnline } from '../../util/is-online';

const AUTO_CHECK_INTERVAL_MS = 30 * 60 * 1000;
const FIRST_AUTO_CHECK_DELAY_MS = 15 * 1000;
const CHECK_TIMEOUT_MS = 15 * 1000;
const SYNC_WAIT_STEP_MS = 500;
const SYNC_WAIT_MAX_MS = 30 * 1000;

/**
 * Luc (web / iPhone): looks for a newer deploy through the Angular service
 * worker and reloads into it. Never clears caches or app data.
 */
@Injectable({ providedIn: 'root' })
export class LucWebUpdateService {
  private _swUpdate = inject(SwUpdate);
  private _syncWrapperService = inject(SyncWrapperService);
  private _autoCheckStarted = false;

  /** False in Electron/native and when the service worker is off (dev). */
  get isSupported(): boolean {
    return !IS_ELECTRON && this._swUpdate.isEnabled;
  }

  /** Resolves true when a newer version was found and downloaded. */
  async check(): Promise<boolean> {
    return Promise.race([
      this._swUpdate.checkForUpdate(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error('update check timeout')), CHECK_TIMEOUT_MS),
      ),
    ]);
  }

  /** Waits for a running sync, then switches to the new version and reloads. */
  async applyAndReload(): Promise<void> {
    let waited = 0;
    while (this._syncWrapperService.isSyncInProgressSync() && waited < SYNC_WAIT_MAX_MS) {
      await new Promise((r) => setTimeout(r, SYNC_WAIT_STEP_MS));
      waited += SYNC_WAIT_STEP_MS;
    }
    await this._swUpdate.activateUpdate();
    window.location.reload();
  }

  /** Quiet check shortly after opening, then every 30 minutes and on return to the app. */
  startAutoCheck(): void {
    if (this._autoCheckStarted || !this.isSupported) {
      return;
    }
    this._autoCheckStarted = true;
    const quietCheck = (): void => {
      if (!isOnline()) {
        return;
      }
      this.check().catch((e) => Log.warn('LucWebUpdateService: check failed', e));
    };
    setTimeout(quietCheck, FIRST_AUTO_CHECK_DELAY_MS);
    setInterval(quietCheck, AUTO_CHECK_INTERVAL_MS);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        quietCheck();
      }
    });
  }
}
