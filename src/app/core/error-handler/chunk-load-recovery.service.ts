import { inject, Injectable } from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { IS_ELECTRON } from '../../app.constants';
import { T } from '../../t.const';
import { isOnline } from '../../util/is-online';
import { confirmDialog } from '../../util/native-dialogs';
import { Log } from '../log';
import { LucWebUpdateService } from '../update-check/luc-web-update.service';

const LAST_RELOAD_KEY = 'LUC_CHUNK_ERROR_RELOAD_TS';
/** A failure this soon after our own reload was not caused by an old page. */
const RELOAD_COOLDOWN_MS = 2 * 60 * 1000;

/**
 * Luc (web / iPhone): the page is older than the deployed version, so its lazy
 * parts are gone from the server. Offers to load the new version instead of
 * showing the crash dialog.
 */
@Injectable({ providedIn: 'root' })
export class ChunkLoadRecoveryService {
  private _translateService = inject(TranslateService);
  private _webUpdate = inject(LucWebUpdateService);
  private _isOffered = false;

  /** Returns false when the error should be reported like any other crash. */
  offerReload(): boolean {
    if (this._isOffered) {
      return true;
    }
    if (IS_ELECTRON || !isOnline() || this._isJustReloaded()) {
      return false;
    }
    this._isOffered = true;
    if (confirmDialog(this._translateService.instant(T.APP.UPDATE_WEB_APP))) {
      sessionStorage.setItem(LAST_RELOAD_KEY, String(Date.now()));
      void this._reload();
    }
    return true;
  }

  private async _reload(): Promise<void> {
    try {
      if (this._webUpdate.isSupported) {
        // The service worker must have the new version first, or it would serve
        // the same old page again.
        await this._webUpdate.check();
        await this._webUpdate.applyAndReload();
        return;
      }
    } catch (e) {
      Log.warn('ChunkLoadRecoveryService: update failed, reloading anyway', e);
    }
    this._reloadPage();
  }

  /** Separate method so tests can replace it. */
  _reloadPage(): void {
    window.location.reload();
  }

  private _isJustReloaded(): boolean {
    const last = Number(sessionStorage.getItem(LAST_RELOAD_KEY));
    return Date.now() - last < RELOAD_COOLDOWN_MS;
  }
}
