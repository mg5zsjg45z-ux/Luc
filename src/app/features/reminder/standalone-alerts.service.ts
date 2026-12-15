import { DestroyRef, Injectable, Injector, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { fromEvent, merge, timer } from 'rxjs';
import { IS_ELECTRON } from '../../app.constants';
import { NotifyService } from '../../core/notify/notify.service';
import { SnackService } from '../../core/snack/snack.service';
import { T } from '../../t.const';
import { isRecurrenceDeliveryAllowed } from './standalone-recurrence';
import { StandaloneReminderStore } from './standalone-reminder-store.service';
import { StandaloneReminder, isStandaloneReminderDue } from './standalone-reminder';

@Injectable({ providedIn: 'root' })
export class StandaloneAlertsService {
  private readonly _store = inject(StandaloneReminderStore);
  private readonly _destroy = inject(DestroyRef);
  private readonly _injector = inject(Injector);

  private _started = false;
  private _running = false;
  private _again = false;
  readonly items = signal<StandaloneReminder[]>([]);
  readonly due = signal<string[]>([]);
  readonly failed = signal(false);
  private _processed = new Set<string>();

  start(): void {
    if (this._started) return;
    this._started = true;
    merge(
      timer(0, 10000),
      fromEvent(window, 'focus'),
      fromEvent(document, 'visibilitychange'),
    )
      .pipe(takeUntilDestroyed(this._destroy))
      .subscribe(() => void this.refresh());
  }

  async refresh(): Promise<void> {
    if (this._running) {
      this._again = true;
      return;
    }
    this._running = true;
    try {
      const items = (await this._store.list()).sort((a, b) => a.alertAt - b.alertAt);
      const now = Date.now();
      const pending = items.filter((i) => isStandaloneReminderDue(i, now));
      this.items.set(items);
      this.due.set(pending.map((i) => i.id));
      const processed = new Set<string>();
      let failed = false;
      for (const item of pending) {
        const key = item.id + ':' + item.revision;
        if (item.seriesId) {
          const series = await this._store.getSeries(item.seriesId);
          if (!series || series.activeId !== item.id || !isRecurrenceDeliveryAllowed(series, now)) continue;
        }
        if (!this._processed.has(key) && (await this._store.claim(item))) {
          try {
            await this._deliver(item);
          } catch {
            failed = true;
            await this._store.release(item);
            continue;
          }
        }
        processed.add(key);
      }
      this._processed = processed;
      this.failed.set(failed);
    } catch {
      this.failed.set(true);
    } finally {
      this._running = false;
      if (this._again) {
        this._again = false;
        void this.refresh();
      }
    }
  }

  private async _deliver(item: StandaloneReminder): Promise<void> {
    if (
      !IS_ELECTRON &&
      (typeof Notification === 'undefined' || Notification.permission !== 'granted')
    ) {
      if (document.visibilityState !== 'visible')
        throw new Error('Waiting for foreground');
      this._injector.get(SnackService).open({
        msg: item.title,
        isSkipTranslate: true,
        type: 'CUSTOM',
        ico: 'notifications',
      });
      return;
    }
    await this._injector.get(NotifyService).notify({
      title: T.INDEPENDENT.TITLE,
      body: T.INDEPENDENT.BODY,
      translateParams: { label: item.title },
      tag: 'luc-independent-' + item.id,
    });
  }
}
