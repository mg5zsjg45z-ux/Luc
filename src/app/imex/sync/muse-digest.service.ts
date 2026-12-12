import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Store } from '@ngrx/store';
import { combineLatest, debounceTime, distinctUntilChanged, map, timer } from 'rxjs';
import { selectAllTasks } from '../../features/tasks/store/task.selectors';
import { SyncProviderManager } from '../../op-log/sync-providers/provider-manager.service';
import { SyncProviderId } from '../../op-log/sync-providers/provider.const';
import { SyncLog } from '../../core/log';
import { buildMuseDigest } from './muse-digest.util';
import type { SuperSyncProvider } from '@sp/sync-providers/super-sync';

const CHECK_INTERVAL_MS = 15 * 60 * 1000;
const DEBOUNCE_MS = 20 * 1000;
/** Sent again even when nothing changed, so the server can tell the app is alive. */
const RESEND_AFTER_MS = 3 * 60 * 60 * 1000;

/**
 * Keeps the server's small task digest up to date for the Muse assistant, but
 * only while the user has switched the integration on in the account page of
 * the sync server. The status is asked first; with the integration off, no
 * task data is sent. Failures are ignored and tried again later.
 */
@Injectable({ providedIn: 'root' })
export class MuseDigestService {
  private _store = inject(Store);
  private _providerManager = inject(SyncProviderManager);
  private _destroyRef = inject(DestroyRef);
  private _started = false;
  private _lastSentJson: string | null = null;
  private _lastSentAt = 0;
  private _busy = false;

  init(): void {
    if (this._started) return;
    this._started = true;
    combineLatest([
      this._store.select(selectAllTasks).pipe(
        map((tasks) => JSON.stringify(buildMuseDigest(tasks))),
        distinctUntilChanged(),
      ),
      // Emits at once and then every 15 minutes, so switching the integration
      // on in the account page is noticed without a task change.
      timer(0, CHECK_INTERVAL_MS),
    ])
      .pipe(debounceTime(DEBOUNCE_MS), takeUntilDestroyed(this._destroyRef))
      .subscribe(([json]) => void this._push(json));
  }

  private async _push(json: string): Promise<void> {
    if (this._busy) return;
    const provider = this._providerManager.getActiveProvider();
    if (!provider || provider.id !== SyncProviderId.SuperSync) return;
    const unchanged = json === this._lastSentJson;
    if (unchanged && Date.now() - this._lastSentAt < RESEND_AFTER_MS) return;
    this._busy = true;
    try {
      const superSync = provider as SuperSyncProvider;
      if (!(await superSync.getMuseEnabled())) return;
      const sent = await superSync.putMuseDigest({ tasks: JSON.parse(json) });
      if (sent) {
        this._lastSentJson = json;
        this._lastSentAt = Date.now();
      }
    } catch (e) {
      SyncLog.err('MuseDigestService: could not send digest', e);
    } finally {
      this._busy = false;
    }
  }
}
