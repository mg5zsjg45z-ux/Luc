import { TestBed } from '@angular/core/testing';
import { Store } from '@ngrx/store';
import { of } from 'rxjs';
import { DEFAULT_TASK, Task } from '../../tasks/task.model';
import { addSubTask } from '../../tasks/store/task.actions';
import { TaskSchedulingService } from '../../tasks/task-scheduling.service';
import { TaskService } from '../../tasks/task.service';
import {
  NutritionShoppingTaskService,
  ShoppingTaskItem,
} from './nutrition-shopping-task.service';

describe('NutritionShoppingTaskService', () => {
  const TITLE = 'Feira da semana · dieta de 03/01 a 09/01';
  const ITEMS: ShoppingTaskItem[] = [
    { group: 'produce', name: 'Tomate', amount: '1,1 kg' },
    { group: 'dairy', name: 'Ovo, de galinha', amount: '21 un.' },
  ];
  const task = (id: string, title: string, more: Partial<Task> = {}): Task => ({
    ...DEFAULT_TASK,
    id,
    title,
    projectId: 'INBOX_PROJECT',
    ...more,
  });

  let all: Task[];
  let tasks: jasmine.SpyObj<TaskService>;
  let scheduling: jasmine.SpyObj<TaskSchedulingService>;
  let store: jasmine.SpyObj<Store>;
  let service: NutritionShoppingTaskService;

  beforeEach(() => {
    all = [];
    tasks = jasmine.createSpyObj<TaskService>('TaskService', [
      'createNewTaskWithDefaults',
      'removeMultipleTasks',
    ]);
    tasks.createNewTaskWithDefaults.and.callFake(({ title, additional }) =>
      task('sub', title!, additional),
    );
    store = jasmine.createSpyObj<Store>('Store', ['dispatch']);
    Object.defineProperty(tasks, 'allTasks$', { get: () => of(all) });
    scheduling = jasmine.createSpyObj<TaskSchedulingService>('TaskSchedulingService', [
      'addAndSchedule',
    ]);
    scheduling.addAndSchedule.and.resolveTo('NEW');
    TestBed.configureTestingModule({
      providers: [
        { provide: Store, useValue: store },
        { provide: TaskService, useValue: tasks },
        { provide: TaskSchedulingService, useValue: scheduling },
      ],
    });
    service = TestBed.inject(NutritionShoppingTaskService);
  });

  /** Tarefa, texto e se o texto fica livre de comandos como #etiqueta. */
  const added = (): unknown[][] =>
    store.dispatch.calls
      .allArgs()
      .map(([action]) => action as unknown as ReturnType<typeof addSubTask>)
      .map((a) => [a.parentId, a.task.title, a.isIgnoreShortSyntax]);

  it('cria a tarefa agendada com um item por subtarefa', async () => {
    expect(await service.createOrUpdate(TITLE, 123, ITEMS)).toBe('created');
    expect(scheduling.addAndSchedule.calls.mostRecent().args[2]).toBe(123);
    expect(added()).toEqual([
      ['NEW', '🥬 Tomate: 1,1 kg', true],
      ['NEW', '🥚 Ovo, de galinha: 21 un.', true],
    ]);
  });

  it('atualiza a tarefa aberta sem mexer no comprado nem no que a pessoa pôs', async () => {
    all = [
      task('P', TITLE),
      task('same', '🥚 Ovo, de galinha: 21 un.', { parentId: 'P' }),
      task('old', '🥬 Tomate: 900 g', { parentId: 'P' }),
      task('bought', '🥩 Patinho: 200 g', { parentId: 'P', isDone: true }),
      task('mine', 'Sabão em pó', { parentId: 'P' }),
    ];
    expect(await service.createOrUpdate(TITLE, 123, ITEMS)).toBe('updated');
    expect(scheduling.addAndSchedule).not.toHaveBeenCalled();
    expect(tasks.removeMultipleTasks).toHaveBeenCalledOnceWith(['old']);
    expect(added()).toEqual([['P', '🥬 Tomate: 1,1 kg', true]]);
  });

  it('cria outra quando a tarefa da semana já foi concluída', async () => {
    all = [task('P', TITLE, { isDone: true })];
    expect(await service.createOrUpdate(TITLE, 123, ITEMS)).toBe('created');
  });
});
