import { inject, Injectable } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { OperationLogStoreService } from '../../op-log/persistence/operation-log-store.service';
import { SyncProviderManager } from '../../op-log/sync-providers/provider-manager.service';
import { SyncStatus } from '../../op-log/sync-providers/provider.const';
import { SyncWrapperService } from './sync-wrapper.service';

/**
 * Luc: the one place that decides "everything of mine is on the server", used
 * before anything is erased from this device (quit-and-erase, sign-out-and-erase,
 * web idle erase).
 *
 * `SyncWrapperService.sync()` also returns "UpdateRemote" when an upload was only
 * postponed (full-state upload deferred, retries used up), so its return value
 * alone is NOT proof that the server has everything. Here we require: the sync
 * reported success, the final status is IN_SYNC, and no local operation is still
 * unsent (which also catches edits made while the sync was running).
 * When in doubt: false, so the caller keeps the data.
 */
@Injectable({ providedIn: 'root' })
export class SyncConfirmedUploadService {
  private _syncWrapper = inject(SyncWrapperService);
  private _providerManager = inject(SyncProviderManager);
  private _opLogStore = inject(OperationLogStoreService);

  async syncAndConfirmEverythingUploaded(): Promise<boolean> {
    const result = await this._syncWrapper.sync(true);
    const isOkResult =
      result === SyncStatus.InSync ||
      result === SyncStatus.UpdateRemote ||
      result === SyncStatus.UpdateRemoteAll ||
      result === SyncStatus.UpdateLocal ||
      result === SyncStatus.UpdateLocalAll;
    if (!isOkResult) {
      return false;
    }
    const status = await firstValueFrom(this._providerManager.syncStatus$);
    if (status !== 'IN_SYNC') {
      return false;
    }
    return (await this._opLogStore.getUnsynced()).length === 0;
  }

  /**
   * Last check right before erasing, without starting a sync: the server has
   * everything (IN_SYNC), no sync is running and no operation is unsent.
   */
  async isEverythingUploadedNow(): Promise<boolean> {
    if (await firstValueFrom(this._syncWrapper.isSyncInProgress$)) {
      return false;
    }
    const status = await firstValueFrom(this._providerManager.syncStatus$);
    if (status !== 'IN_SYNC') {
      return false;
    }
    return (await this._opLogStore.getUnsynced()).length === 0;
  }
}
