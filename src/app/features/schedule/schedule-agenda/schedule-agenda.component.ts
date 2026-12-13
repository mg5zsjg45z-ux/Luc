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
import { TaskCopy } from '../../tasks/task.model';
import { TaskService } from '../../tasks/task.service';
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
  allDay: boolean;
  taskId?: string;
  deadline?: boolean;
}

export const agendaItemsForDay = (
  day: ScheduleDay,
  deadlines: TaskCopy[] = [],
): AgendaItem[] => {
  const items = new Map<string, AgendaItem>();
  for (const entry of day.entries) {
    const data = entry.data;
    if (!('title' in data)) continue;
    const isTask = 'isDone' in data;
    const allDay =
      entry.type === SVEType.CalendarEvent && isAllDayCalendarEvent(entry.data);
    const key =
      entry.type === SVEType.CalendarEvent
        ? 'calendar:' + entry.data.calProviderId + ':' + data.id
        : isTask
          ? 'task:' + data.id
          : 'repeat:' + data.id;
    const timed =
      entry.type === SVEType.CalendarEvent
        ? !allDay
        : ('dueWithTime' in data && typeof data.dueWithTime === 'number') ||
          ('startTime' in data && !!data.startTime);
    const start = timed ? entry.start : null;
    const previous = items.get(key);
    if (
      !previous ||
      (start !== null && (previous.start === null || start < previous.start))
    ) {
      items.set(key, {
        key,
        title: data.title ?? '',
        start,
        allDay,
        ...(isTask ? { taskId: data.id } : {}),
      });
    }
  }
  for (const task of [...day.beyondBudgetTasks, ...(day.tray?.tasks ?? []), ...deadlines]) {
    const key = 'task:' + task.id;
    if (!items.has(key)) {
      items.set(key, { key, title: task.title, start: null, allDay: false, taskId: task.id });
    }
  }
  for (const task of deadlines) {
    const key = 'task:' + task.id;
    const item = items.get(key);
    if (item) items.set(key, { ...item, deadline: true });
  }
  for (const repeat of day.tray?.repeatCfgs ?? []) {
    const key = 'repeat:' + repeat.id;
    if (!items.has(key)) {
      items.set(key, { key, title: repeat.title ?? '', start: null, allDay: false });
    }
  }
  return [...items.values()].sort((a, b) => {
    if (a.allDay !== b.allDay) return a.allDay ? -1 : 1;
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
                @if (item.allDay) {
                  {{ T.F.SCHEDULE.AGENDA_ALL_DAY | translate }}
                } @else {
                  {{ item.time ?? (T.F.SCHEDULE.AGENDA_NO_TIME | translate) }}
                }
              </span>
              <div class="agenda-title">
                @if (item.taskId; as taskId) {
                  <button mat-button (click)="openTask(taskId)">{{ item.title }}</button>
                } @else {
                  {{ item.title }}
                }
                @if (item.deadline) {
                  <span class="deadline">{{ T.F.SCHEDULE.AGENDA_DEADLINE | translate }}</span>
                }
              </div>
            </li>
          }
          @for (due of day.dues; track due.key) {
            <li>
              <span class="agenda-time">{{
                T.F.SCHEDULE.AGENDA_FINANCE | translate
              }}</span>
              <a class="agenda-title" routerLink="/financas">
                {{ due.label }} · {{ brl(due.amountCents) }}
              </a>
            </li>
          }
          @if (!day.items.length && !day.dues.length) {
            <li>{{ T.F.SCHEDULE.AGENDA_EMPTY | translate }}</li>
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
        overflow-wrap: anywhere;
      }
      .agenda-title {
        flex: 1;
        min-width: 0;
        overflow-wrap: anywhere;
      }
      .deadline {
        color: var(--c-primary);
        margin-inline-start: var(--s);
      }
    `,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScheduleAgendaComponent {
  private readonly _format = inject(DateTimeFormatService);
  private readonly _tasks = inject(TaskService);
  readonly T = T;
  readonly days = input.required<ScheduleDay[]>();
  readonly dates = input.required<string[]>();
  readonly today = input<string | undefined>();
  readonly deadlineTasksByDay = input<Record<string, TaskCopy[]> | null>(null);
  readonly openDay = output<string>();
  readonly brl = formatBRL;
  private readonly _dues = createFinanceScheduleDues(
    this.dates,
    inject(FinanceService),
    inject(FinanceLockService),
  );

  openTask(taskId: string): void {
    this._tasks.setSelectedId(taskId);
  }

  readonly groups = computed(() => {
    const dateFormat = new Intl.DateTimeFormat(this._format.textLocale(), {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
      ...(this._format.isoTextLocale()
        ? { calendar: 'gregory', numberingSystem: 'latn' }
        : {}),
    });
    const timeFormat = new Intl.DateTimeFormat(this._format.currentLocale(), {
      hour: 'numeric',
      minute: '2-digit',
      hour12: !this._format.is24HourFormat(),
    });
    const byDate = new Map(this.days().map((day) => [day.dayDate, day]));
    const deadlines = this.deadlineTasksByDay() ?? {};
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
      const day = byDate.get(date) ?? {
        dayDate: date,
        isToday: date === this.today(),
        entries: [],
        beyondBudgetTasks: [],
      };
      return {
        date,
        isToday: date === this.today(),
        dues: duesByDate.get(date) ?? [],
        label: dateFormat.format(parseDbDateStr(date)),
        items: agendaItemsForDay(day, deadlines[date] ?? []).map((item) => ({
          ...item,
          time: item.start === null ? null : timeFormat.format(item.start),
        })),
      };
    });
  });
}
