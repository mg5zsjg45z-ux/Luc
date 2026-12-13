import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Store } from '@ngrx/store';
import { TranslateService } from '@ngx-translate/core';
import { T } from '../../t.const';
import { TaskArchiveService } from '../archive/task-archive.service';
import { DEFAULT_TASK, Task } from '../tasks/task.model';
import { TaskService } from '../tasks/task.service';
import { selectIsTaskDataLoaded } from '../tasks/store/task.selectors';
import { NutritionMealTaskService, nutritionMealTaskId } from './nutrition-meal-task.service';

describe('NutritionMealTaskService', () => {
  const date = '2026-12-10';
  const loaded = signal(true);
  const entities = signal<Record<string, Task | undefined>>({});
  let archive: Record<string, Task | undefined>;
  let add: jasmine.Spy;
  let service: NutritionMealTaskService;

  const task = (id: string): Task => ({ ...DEFAULT_TASK, id, projectId: 'INBOX' });

  beforeEach(() => {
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
        { provide: TaskService, useValue: { add } },
        {
          provide: TaskArchiveService,
          useValue: { load: async () => ({ entities: archive }) },
        },
        {
          provide: TranslateService,
          useValue: {
            instant: (key: string, params?: { meal: string }) =>
              key === T.NUTRITION.PREPARE_MEAL ? `Prepare ${params?.meal}` : 'Lunch',
          },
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
    service = TestBed.inject(NutritionMealTaskService);
  });

  it('creates one scheduled task without nutrition details', async () => {
    const id = await nutritionMealTaskId(date, 'lunch');
    expect(await service.create(date, 'lunch')).toBe('created');
    expect(add).toHaveBeenCalledOnceWith('Prepare Lunch', false, { id, dueDay: date }, true, true);
    expect(await service.create(date, 'lunch')).toBe('exists');
    expect(add).toHaveBeenCalledTimes(1);
  });

  it('distinguishes meal and date', async () => {
    const id = await nutritionMealTaskId(date, 'lunch');
    expect(await nutritionMealTaskId(date, 'dinner')).not.toBe(id);
    expect(await nutritionMealTaskId('2026-12-11', 'lunch')).not.toBe(id);
  });

  it('prevents duplicate clicks and archived tasks', async () => {
    const first = service.create(date, 'lunch');
    expect(await service.create(date, 'lunch')).toBe('exists');
    expect(await first).toBe('created');
    const id = await nutritionMealTaskId(date, 'dinner');
    archive[id] = task(id);
    expect(await service.create(date, 'dinner')).toBe('exists');
    expect(add).toHaveBeenCalledTimes(1);
  });

  it('does not add while task data is loading', async () => {
    loaded.set(false);
    expect(await service.create(date, 'lunch')).toBe('unavailable');
    expect(add).not.toHaveBeenCalled();
  });
});
