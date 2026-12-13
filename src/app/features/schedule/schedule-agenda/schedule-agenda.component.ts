import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
} from '@angular/core';
import { MatButton } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { TranslatePipe } from '@ngx-translate/core';
import { DateTimeFormatService } from '../../../core/date-time-format/date-time-format.service';
import { parseDbDateStr } from '../../../util/parse-db-date-str';
import { ScheduleDay, isAllDayCalendarEvent } from '../schedule.model';
import { SVEType } from '../schedule.const';
import { T } from '../../../t.const';
import { FinanceService } from '../../finance/finance.service';
import { FinanceLockService } from '../../finance/finance-lock.service';
import { formatBRL } from '../../finance/finance-calc.util';
import {
  createFinanceScheduleDues,
  FinanceScheduleDue,
} from '../../finance/finance-schedule-dues.util';

interface AgendaItem {
  key: string;
  title: string;
  start: number | null;
}

export const agendaItemsForDay = (day: ScheduleDay): AgendaItem[] => {
  const items = new Map<string, AgendaItem>();
  for (const entry of day.entries) {
    if (!('title' in entry.data)) continue;
    const data = entry.data;
    const isCalendar = entry.type === SVEType.CalendarEvent;
    const key = isCalendar
      ? 'calendar:' + entry.data.calProviderId + ':' + data.id
      : 'item:' + data.id;
    const timed = isCalendar
      ? !isAllDayCalendarEvent(entry.data)
      : ('dueWithTime' in data && typeof data.dueWithTime === 'number') ||
        ('startTime' in data && !!data.startTime);
    const start = timed ? entry.start : null;
    const previous = items.get(key);
    if (
      !previous ||
      (start !== null && (previous.start === null || start < previous.start))
    ) {
      items.set(key, { key, title: data.title ?? '', start });
    }
  }
  for (const task of [...day.beyondBudgetTasks, ...(day.tray?.tasks ?? [])]) {
    const key = 'item:' + task.id;
    if (!items.has(key)) items.set(key, { key, title: task.title, start: null });
  }
  for (const repeat of day.tray?.repeatCfgs ?? []) {
    const key = 'item:' + repeat.id;
    if (!items.has(key)) items.set(key, { key, title: repeat.title ?? '', start: null });
  }
  return [...items.values()].sort((a, b) => {
    if (a.start === null) return b.start === null ? 0 : 1;
    if (b.start === null) return -1;
    return a.start - b.start;
  });
};

@Component({
  selector: 'schedule-agenda',
  imports: [MatButton, TranslatePipe, RouterLink],
  template: `
    @for (day of groups(); track day.date) {
      <section class="agenda-day">
        <h3>
          <button
            mat-button
            (click)="openDay.emit(day.date)"
            [attr.aria-current]="day.isToday ? 'date' : null"
          >
            {{ day.label }}
            @if (day.isToday) {
              · {{ T.G.TODAY_TAG_TITLE | translate }}
            }
          </button>
        </h3>
        <ul>
          @for (item of day.items; track item.key) {
            <li>
              <span class="agenda-time">
                {{ item.time ?? ('F.SCHEDULE.AGENDA_NO_TIME' | translate) }}
              </span>
              <span class="agenda-title">{{ item.title }}</span>
            </li>
          }
          @for (due of day.dues; track due.key) {
            <li>
              <span class="agenda-time">{{ 'F.SCHEDULE.AGENDA_FINANCE' | translate }}</span>
              <a class="agenda-title" routerLink="/financas">
                {{ due.label }} · {{ brl(due.amountCents) }}
              </a>
            </li>
          }
          @if (!day.items.length && !day.dues.length) {
            <li>{{ 'F.SCHEDULE.AGENDA_EMPTY' | translate }}</li>
          }
        </ul>
      </section>
    }
  `,
  styles: [
    `
      :host {
        display: block;
        padding: var(--s2);
      }
      .agenda-day {
        border-bottom: 1px solid var(--separator-color);
        padding-bottom: var(--s);
      }
      h3 {
        margin: var(--s) 0;
      }
      ul {
        padding: 0;
        margin: 0;
        list-style: none;
      }
      li {
        display: flex;
        align-items: baseline;
        gap: var(--s2);
        padding: var(--s);
      }
      .agenda-time {
        flex: 0 0 7em;
      }
      .agenda-title {
        min-width: 0;
        overflow-wrap: anywhere;
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScheduleAgendaComponent {
  private readonly _format = inject(DateTimeFormatService);
  readonly T = T;
  readonly days = input.required<ScheduleDay[]>();
  readonly dates = input.required<string[]>();
  readonly today = input<string | undefined>();
  readonly openDay = output<string>();
  readonly brl = formatBRL;
  private readonly _dues = createFinanceScheduleDues(
    this.dates,
    inject(FinanceService),
    inject(FinanceLockService),
  );

  readonly groups = computed(() => {
    const dateFormat = new Intl.DateTimeFormat(this._format.textLocale(), {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
    });
    const timeFormat = new Intl.DateTimeFormat(this._format.currentLocale(), {
      hour: 'numeric',
      minute: '2-digit',
      hour12: !this._format.is24HourFormat(),
    });
    const byDate = new Map(this.days().map((day) => [day.dayDate, day]));
    const duesByDate = new Map<string, FinanceScheduleDue[]>();
    for (const due of this._dues()) {
      const bucket = duesByDate.get(due.date);
      if (bucket) {
        bucket.push(due);
      } else {
        duesByDate.set(due.date, [due]);
      }
    }
    return this.dates().map((date) => {
      const day = byDate.get(date);
      return {
        date,
        isToday: date === this.today(),
        dues: duesByDate.get(date) ?? [],
        label: dateFormat.format(parseDbDateStr(date)),
        items: (day ? agendaItemsForDay(day) : []).map((item) => ({
          ...item,
          time: item.start === null ? null : timeFormat.format(item.start),
        })),
      };
    });
  });
}
