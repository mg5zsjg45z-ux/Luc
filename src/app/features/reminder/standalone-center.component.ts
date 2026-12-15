import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButton } from '@angular/material/button';
import {
  MatDialogClose,
  MatDialogContent,
  MatDialogTitle,
} from '@angular/material/dialog';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { T } from '../../t.const';
import { SnackService } from '../../core/snack/snack.service';
import { StandaloneReminderTaskService } from './standalone-reminder-task.service';
import { StandaloneAlertsService } from './standalone-alerts.service';
import { RecurrenceUnit, ReminderRecurrence } from './standalone-recurrence';
import { StandaloneReminderStore } from './standalone-reminder-store.service';
import {
  StandaloneReminder,
  changeStandaloneReminder,
  createStandaloneReminder,
} from './standalone-reminder';

const localDate = (timestamp: number): string => {
  const d = new Date(timestamp);
  const offset = d.getTimezoneOffset() * 60000;
  return new Date(timestamp - offset).toISOString().slice(0, 16);
};

@Component({
  selector: 'luc-standalone-center',
  imports: [
    FormsModule,
    MatDialogContent,
    MatDialogTitle,
    MatDialogClose,
    MatButton,
    TranslatePipe,
  ],
  templateUrl: './standalone-center.component.html',
  styleUrl: './standalone-center.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class StandaloneCenterComponent {
  readonly alerts = inject(StandaloneAlertsService);
  private readonly _store = inject(StandaloneReminderStore);
  private readonly _translate = inject(TranslateService);
  private readonly _tasks = inject(StandaloneReminderTaskService);
  private readonly _snack = inject(SnackService);
  readonly labels = T.INDEPENDENT;
  readonly tabs = [
    this.labels.PENDING,
    this.labels.NEXT,
    this.labels.PAUSED,
    this.labels.HISTORY,
  ];
  readonly tab = signal(this.alerts.due().length ? 0 : 1);
  readonly editing = signal<StandaloneReminder | null>(null);
  readonly busy = signal(false);
  readonly error = signal('');
  readonly permission = signal(
    typeof Notification === 'undefined' ? 'unsupported' : Notification.permission,
  );
  readonly groups = computed(() => {
    const lists: StandaloneReminder[][] = [[], [], [], []];
    for (const item of this.alerts.items()) lists[this.group(item)].push(item);
    lists[3].reverse();
    return lists;
  });
  readonly minutes = [5, 10, 15, 30, 60];
  title = '';
  when = localDate(Date.now() + 600000);
  readonly seriesEditing = signal(false);
  repeat = false;
  interval = 1;
  unit: RecurrenceUnit = 'day';
  basis: ReminderRecurrence['basis'] = 'schedule';
  readonly unitLabels: Record<RecurrenceUnit, string> = {
    minute: this.labels.UNIT_MINUTE, hour: this.labels.UNIT_HOUR, day: this.labels.UNIT_DAY,
    week: this.labels.UNIT_WEEK, month: this.labels.UNIT_MONTH, year: this.labels.UNIT_YEAR,
  };
  readonly units: readonly RecurrenceUnit[] = ['minute', 'hour', 'day', 'week', 'month', 'year'];
  readonly weekdays = [1, 2, 3, 4, 5, 6, 7].map((day) => ({
    day,
    label: new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' }).format(Date.UTC(2026, 0, 4 + day)),
  }));
  selectedDays: number[] = [];
  useWindow = false;
  windowStart = '07:00';
  windowEnd = '21:00';
  useSilence = false;
  silenceStart = '22:00';
  silenceEnd = '07:00';
  silenceBehavior: 'skip' | 'delay' = 'delay';
  endKind: 'never' | 'date' | 'count' = 'never';
  endAt = '';
  endCount = 10;

  private _timeMinutes(value: string): number {
    if (!/^\d{2}:\d{2}$/.test(value)) throw new RangeError('Invalid time');
    const [hours, minutes] = value.split(':').map(Number);
    if (hours > 23 || minutes > 59) throw new RangeError('Invalid time');
    return hours * 60 + minutes;
  }
  private _timeText(value: number): string {
    return `${String(Math.floor((value % 1440) / 60)).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`;
  }
  toggleDay(day: number, checked: boolean): void {
    this.selectedDays = checked ? [...this.selectedDays, day] : this.selectedDays.filter((d) => d !== day);
  }
  private _rule(): ReminderRecurrence {
    return {
      unit: this.unit, interval: this.interval, basis: this.basis, weekdays: [...this.selectedDays],
      window: this.useWindow ? { start: this._timeMinutes(this.windowStart), end: this._timeMinutes(this.windowEnd) || 1440 } : undefined,
      silence: this.useSilence ? { start: this._timeMinutes(this.silenceStart), end: this._timeMinutes(this.silenceEnd), behavior: this.silenceBehavior } : undefined,
      end: this.endKind === 'date' ? { kind: 'date', at: new Date(this.endAt).getTime() } : this.endKind === 'count' ? { kind: 'count', count: this.endCount } : { kind: 'never' },
    };
  }
  private _loadRule(rule?: ReminderRecurrence): void {
    this.repeat = !!rule;
    this.unit = rule?.unit ?? 'day';
    this.interval = rule?.interval ?? 1;
    this.basis = rule?.basis ?? 'schedule';
    this.selectedDays = [...(rule?.weekdays ?? [])];
    this.useWindow = !!rule?.window;
    this.windowStart = this._timeText(rule?.window?.start ?? 420);
    this.windowEnd = this._timeText(rule?.window?.end ?? 1260);
    this.useSilence = !!rule?.silence;
    this.silenceStart = this._timeText(rule?.silence?.start ?? 1320);
    this.silenceEnd = this._timeText(rule?.silence?.end ?? 420);
    this.silenceBehavior = rule?.silence?.behavior ?? 'delay';
    this.endKind = rule?.end.kind ?? 'never';
    this.endAt = rule?.end.kind === 'date' ? localDate(rule.end.at) : '';
    this.endCount = rule?.end.kind === 'count' ? rule.end.count : 10;
  }
  async editSeries(item: StandaloneReminder): Promise<void> {
    const seriesId = item.seriesId;
    if (!seriesId || this.busy()) return;
    await this._write(async () => {
      const series = await this._store.getSeries(seriesId);
      if (!series || series.activeId !== item.id) throw new Error('Inactive series');
      this.edit(item);
      this.seriesEditing.set(true);
      this.title = series.title;
      this.when = localDate(item.scheduledAt);
      this._loadRule(series.rule);
    });
  }

  group(item: StandaloneReminder): number {
    return item.status === 'paused'
      ? 2
      : item.status !== 'scheduled'
        ? 3
        : this.alerts.due().includes(item.id)
          ? 0
          : 1;
  }
  format(item: StandaloneReminder, resolved = false): string {
    return new Date(resolved ? item.resolvedAt ?? item.alertAt : item.alertAt).toLocaleString(undefined, {
      dateStyle: 'short',
      timeStyle: 'short',
    });
  }
  async allow(): Promise<void> {
    try {
      this.permission.set(await Notification.requestPermission());
    } catch {
      this.permission.set('denied');
    }
  }
  edit(item: StandaloneReminder | null): void {
    this.editing.set(item);
    this.seriesEditing.set(false);
    this._loadRule();
    this.title = item?.title ?? '';
    this.when = localDate(item?.alertAt ?? Date.now() + 600000);
    this.error.set('');
  }
  async save(): Promise<void> {
    const scheduledAt = new Date(this.when).getTime();
    if (
      !this.title.trim() ||
      !Number.isFinite(scheduledAt) ||
      localDate(scheduledAt) !== this.when
    ) {
      this.error.set(this.labels.INVALID);
      return;
    }
    const current = this.editing();
    const keep = !!current && localDate(this.seriesEditing() ? current.scheduledAt : current.alertAt) === this.when;
    const details = {
      title: this.title,
      scheduledAt: keep ? current.scheduledAt : scheduledAt,
      timeZone: keep
        ? current.timeZone
        : Intl.DateTimeFormat().resolvedOptions().timeZone,
    };
    await this._write(async () => {
      if (this.seriesEditing() && current) {
        const next = await this._store.editSeries(current, details, this._rule());
        this.edit(null);
        this.tab.set(next.status === 'paused' ? 2 : next.alertAt <= Date.now() ? 0 : 1);
        return;
      }
      if (!current && this.repeat) {
        const next = await this._store.createSeries(crypto.randomUUID(), details, this._rule());
        this.edit(null);
        this.tab.set(next.alertAt <= Date.now() ? 0 : 1);
        return;
      }
      const next = current
        ? changeStandaloneReminder(
            current,
            current.revision,
            { type: 'edit', details },
            Date.now(),
          )
        : createStandaloneReminder(crypto.randomUUID(), details);
      await this._store.save(next, current?.revision ?? null);
      this.edit(null);
      this.tab.set(next.status === 'paused' ? 2 : next.alertAt <= Date.now() ? 0 : 1);
    });
  }
  async createTask(item: StandaloneReminder): Promise<void> {
    await this._write(async () => {
      await this._tasks.create(item);
      this._snack.open({ type: 'SUCCESS', msg: this.labels.TASK_CREATED });
    });
  }

  async act(
    item: StandaloneReminder,
    action: 'confirm' | 'dismiss' | 'pause' | 'resume' | 'remove' | number,
  ): Promise<void> {
    if (action === 'remove' && !window.confirm(this._translate.instant(item.seriesId && (item.status === 'scheduled' || item.status === 'paused') ? this.labels.ASK_SERIES : this.labels.ASK)))
      return;
    await this._write(async () => {
      if (action === 'remove') await this._store.remove(item);
      else {
        const now = Date.now();
        const delay = typeof action === 'number' ? action * 60000 : 0;
        const next = changeStandaloneReminder(
          item,
          item.revision,
          typeof action === 'number'
            ? { type: 'snooze', until: now + delay }
            : { type: action },
          now,
        );
        await this._store.save(next, item.revision);
      }
      if (this.editing()?.id === item.id) this.edit(null);
    });
  }
  private async _write(fn: () => Promise<void>): Promise<void> {
    if (this.busy()) return;
    this.busy.set(true);
    this.error.set('');
    try {
      await fn();
    } catch {
      this.error.set(this.labels.ERROR);
    } finally {
      try {
        await this.alerts.refresh();
      } finally {
        this.busy.set(false);
      }
    }
  }
}
