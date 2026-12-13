import { inject, Injectable } from '@angular/core';
import { Store } from '@ngrx/store';
import { TaskArchiveService } from '../archive/task-archive.service';
import {
  selectIsTaskDataLoaded,
  selectTaskEntities,
} from '../tasks/store/task.selectors';
import { TaskService } from '../tasks/task.service';
import { FinanceLockService } from './finance-lock.service';

export type FinanceDueTaskResult = 'created' | 'exists' | 'unavailable' | 'past';
export type FinanceReminderDays = 0 | 1 | 3 | 7;

/** Local calendar days, not fixed 24-hour intervals across a DST transition. */
export const financeDueReminderAt = (date: string, days: 1 | 3 | 7): number => {
  const at = new Date(`${date}T09:00:00`);
  at.setDate(at.getDate() - days);
  return at.getTime();
};

/** Stable opaque task identity, without changing either persisted model. */
export const financeDueTaskId = async (key: string): Promise<string> => {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`luc-finance-due:v1:${key}`),
  );
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
};

@Injectable({ providedIn: 'root' })
export class FinanceDueTaskService {
  private readonly _lock = inject(FinanceLockService);
  private readonly _tasks = inject(TaskService);
  private readonly _archive = inject(TaskArchiveService);
  private readonly _store = inject(Store);
  private readonly _entities = this._store.selectSignal(selectTaskEntities);
  private readonly _loaded = this._store.selectSignal(selectIsTaskDataLoaded);
  private readonly _pending = new Set<string>();

  async create(
    key: string,
    date: string,
    noticeDays: FinanceReminderDays = 0,
  ): Promise<FinanceDueTaskResult> {
    if (this._lock.hasPin() || !this._loaded()) return 'unavailable';
    if (this._pending.has(key)) return 'exists';
    this._pending.add(key);
    try {
      const id = await financeDueTaskId(key);
      if (this._entities()[id]) return 'exists';
      const archive = await this._archive.load();
      if (archive.entities[id] || this._entities()[id]) return 'exists';
      if (this._lock.hasPin() || !this._loaded()) return 'unavailable';

      const remindAt = noticeDays ? financeDueReminderAt(date, noticeDays) : undefined;
      if (remindAt !== undefined && (!Number.isFinite(remindAt) || remindAt <= Date.now())) {
        return 'past';
      }

      // Explicit reminder only: no description, amount, or account data.
      // Ignore short syntax and use the existing all-day task mechanism.
      this._tasks.add(
        'Verificar compromisso financeiro',
        false,
        {
          id,
          dueDay: date,
          ...(remindAt !== undefined
            ? { deadlineDay: date, deadlineRemindAt: remindAt }
            : {}),
        },
        false,
        true,
      );
      return this._entities()[id] ? 'created' : 'unavailable';
    } finally {
      this._pending.delete(key);
    }
  }
}
