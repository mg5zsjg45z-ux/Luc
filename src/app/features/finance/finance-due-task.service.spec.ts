import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Store } from '@ngrx/store';
import { TaskArchiveService } from '../archive/task-archive.service';
import { DEFAULT_TASK, Task } from '../tasks/task.model';
import { TaskService } from '../tasks/task.service';
import { selectIsTaskDataLoaded } from '../tasks/store/task.selectors';
import { FinanceLockService } from './finance-lock.service';
import {
  financeDueReminderAt,
  financeDueTaskId,
  FinanceDueTaskService,
} from './finance-due-task.service';

describe('FinanceDueTaskService', () => {
  const key = 'series|2026-12-10';
  const date = '2026-12-10';
  const hasPin = signal(false);
  const loaded = signal(true);
  const entities = signal<Record<string, Task | undefined>>({});
  let service: FinanceDueTaskService;
  let archive: Record<string, Task | undefined>;
  let add: jasmine.Spy;

  const task = (id: string): Task => ({ ...DEFAULT_TASK, id, projectId: 'INBOX' });

  beforeEach(() => {
    hasPin.set(false);
    loaded.set(true);
    entities.set({});
    archive = {};
    add = jasmine
      .createSpy('add')
      .and.callFake((_title: string, _backlog: boolean, data: Partial<Task>) => {
        const id = data.id!;
        entities.update((current) => ({ ...current, [id]: task(id) }));
        return id;
      });
    TestBed.configureTestingModule({
      providers: [
        { provide: FinanceLockService, useValue: { hasPin } },
        { provide: TaskService, useValue: { add } },
        {
          provide: TaskArchiveService,
          useValue: { load: async () => ({ entities: archive }) },
        },
        {
          provide: Store,
          useValue: {
            selectSignal: (selector: unknown) =>
              selector === selectIsTaskDataLoaded ? loaded : entities,
          },
        },
      ],
    });
    service = TestBed.inject(FinanceDueTaskService);
  });

  it('creates a stable all-day reminder without financial details', async () => {
    const id = await financeDueTaskId(key);
    expect(await financeDueTaskId(key)).toBe(id);
    expect(await financeDueTaskId('series|2026-12-11')).not.toBe(id);
    expect(await service.create(key, date)).toBe('created');
    expect(add).toHaveBeenCalledOnceWith(
      'Verificar compromisso financeiro',
      false,
      { id, dueDay: date },
      false,
      true,
    );
    expect(await service.create(key, date)).toBe('exists');
    expect(add).toHaveBeenCalledTimes(1);
  });

  it('creates an optional deadline notification at 9am local time', async () => {
    const due = '2099-01-02';
    const id = await financeDueTaskId(key);
    expect(financeDueReminderAt(due, 3)).toBe(
      new Date('2098-12-30T09:00:00').getTime(),
    );
    expect(await service.create(key, due, 3)).toBe('created');
    expect(add).toHaveBeenCalledOnceWith(
      'Verificar compromisso financeiro',
      false,
      {
        id,
        dueDay: due,
        deadlineDay: due,
        deadlineRemindAt: financeDueReminderAt(due, 3),
      },
      false,
      true,
    );
  });

  it('rejects an expired notification instead of firing immediately', async () => {
    expect(await service.create(key, '2000-01-01', 7)).toBe('past');
    expect(add).not.toHaveBeenCalled();
  });

  it('does not recreate an archived reminder', async () => {
    const id = await financeDueTaskId(key);
    archive[id] = task(id);
    expect(await service.create(key, date)).toBe('exists');
    expect(add).not.toHaveBeenCalled();
  });

  it('prevents repeated concurrent clicks', async () => {
    const first = service.create(key, date);
    expect(await service.create(key, date)).toBe('exists');
    expect(await first).toBe('created');
    expect(add).toHaveBeenCalledTimes(1);
  });

  it('does not create tasks while PIN protection is configured or tasks are loading', async () => {
    hasPin.set(true);
    expect(await service.create(key, date)).toBe('unavailable');
    hasPin.set(false);
    loaded.set(false);
    expect(await service.create(key, date)).toBe('unavailable');
    expect(add).not.toHaveBeenCalled();
  });
});
