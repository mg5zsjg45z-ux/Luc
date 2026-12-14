import { TestBed } from '@angular/core/testing';
import { MockStore, provideMockStore } from '@ngrx/store/testing';
import { BehaviorSubject, of } from 'rxjs';
import type {
  SuperSyncMusePendingCommand,
  SuperSyncProvider,
} from '@sp/sync-providers/super-sync';
import { DataInitStateService } from '../../core/data-init/data-init-state.service';
import { GlobalConfigService } from '../../features/config/global-config.service';
import { TaskService } from '../../features/tasks/task.service';
import { Task } from '../../features/tasks/task.model';
import { selectTaskEntities } from '../../features/tasks/store/task.selectors';
import { WorkContextType } from '../../features/work-context/work-context.model';
import { HydrationStateService } from '../../op-log/apply/hydration-state.service';
import { OperationCaptureService } from '../../op-log/capture/operation-capture.service';
import { OperationWriteFlushService } from '../../op-log/sync/operation-write-flush.service';
import { SyncProviderId } from '../../op-log/sync-providers/provider.const';
import { SyncProviderManager } from '../../op-log/sync-providers/provider-manager.service';
import { TaskSharedActions } from '../../root-store/meta/task-shared.actions';
import { MUSE_COMMAND_RECEIPTS_KEY, MuseCommandsService } from './muse-commands.service';
import { SyncTriggerService } from './sync-trigger.service';

const command = (
  partial: Partial<SuperSyncMusePendingCommand>,
): SuperSyncMusePendingCommand => ({
  command_id: 'cmd_1',
  type: 'create_task',
  task_id: null,
  payload: { title: 'Buy milk' },
  created_at: Date.now(),
  expires_at: Date.now() + 60_000,
  ...partial,
});

describe('MuseCommandsService', () => {
  let service: MuseCommandsService;
  let store: MockStore;
  let pending: SuperSyncMusePendingCommand[];
  let provider: jasmine.SpyObj<
    Pick<SuperSyncProvider, 'getMuseStatus' | 'getMusePendingCommands' | 'ackMuseCommand'>
  > & { id: SyncProviderId };
  let taskService: jasmine.SpyObj<
    Pick<TaskService, 'createNewTaskWithDefaults' | 'update'>
  >;
  const receipts = (): Record<string, unknown> =>
    JSON.parse(localStorage.getItem(MUSE_COMMAND_RECEIPTS_KEY) || '{}');

  beforeEach(() => {
    pending = [];
    provider = {
      id: SyncProviderId.SuperSync,
      getMuseStatus: jasmine
        .createSpy('getMuseStatus')
        .and.resolveTo({ enabled: true, writeEnabled: true }),
      getMusePendingCommands: jasmine
        .createSpy('getMusePendingCommands')
        .and.callFake(async () => pending),
      ackMuseCommand: jasmine.createSpy('ackMuseCommand').and.resolveTo(),
    } as typeof provider;
    taskService = jasmine.createSpyObj('TaskService', [
      'createNewTaskWithDefaults',
      'update',
    ]);
    taskService.createNewTaskWithDefaults.and.callFake(
      (args: { title: string | null; id?: string; additional?: Partial<Task> }) =>
        ({ id: args.id, title: args.title, ...args.additional }) as Task,
    );
    const flush = jasmine.createSpyObj('OperationWriteFlushService', [
      'flushPendingWrites',
    ]);
    flush.flushPendingWrites.and.resolveTo();
    TestBed.configureTestingModule({
      providers: [
        provideMockStore({ selectors: [{ selector: selectTaskEntities, value: {} }] }),
        {
          provide: SyncProviderManager,
          useValue: {
            getActiveProvider: () => provider,
            syncEpoch: 0,
            assertSyncEpochUnchanged: jasmine.createSpy('assertSyncEpochUnchanged'),
          },
        },
        { provide: TaskService, useValue: taskService },
        {
          provide: GlobalConfigService,
          useValue: {
            cfg: () => ({
              tasks: { defaultProjectId: 'default-project' },
              timeTracking: { defaultEstimate: 0 },
            }),
          },
        },
        {
          provide: DataInitStateService,
          useValue: { isAllDataLoadedInitially$: of(true) },
        },
        {
          provide: SyncTriggerService,
          useValue: { afterInitialSyncDoneStrict$: of(true) },
        },
        {
          provide: HydrationStateService,
          useValue: {
            isInSyncWindow$: new BehaviorSubject(false),
            isInSyncWindow: () => false,
          },
        },
        { provide: OperationWriteFlushService, useValue: flush },
        {
          provide: OperationCaptureService,
          useValue: { hasUnrecoveredPersistFailure: () => false },
        },
      ],
    });
    store = TestBed.inject(MockStore);
    service = TestBed.inject(MuseCommandsService);
  });

  afterEach(() => {
    store.resetSelectors();
    localStorage.removeItem(MUSE_COMMAND_RECEIPTS_KEY);
  });

  it('applies a create in the default project and acks applied', async () => {
    pending = [
      command({
        payload: {
          title: 'Buy milk #home',
          dueDay: '2026-12-15',
          remindAt: 123_000,
          priority: 'high',
        },
      }),
    ];
    await service.checkPendingCommands();
    expect(taskService.createNewTaskWithDefaults).toHaveBeenCalledWith(
      jasmine.objectContaining({
        id: 'cmd_1',
        workContextType: WorkContextType.PROJECT,
        workContextId: 'default-project',
      }),
    );
    const action = (store.dispatch as jasmine.Spy).calls.mostRecent()
      .args[0] as ReturnType<typeof TaskSharedActions.addTask>;
    expect(action.type).toBe(TaskSharedActions.addTask.type);
    expect(action.task.id).toBe('cmd_1');
    expect(action.task.projectId).toBe('default-project');
    expect(action.task.tagIds).toEqual([]);
    expect(action.task.dueDay).toBe('2026-12-15');
    expect(action.task.remindAt).toBe(123_000);
    expect(action.task.priority).toBe(3);
    expect(action.isIgnoreShortSyntax).toBeTrue();
    expect(provider.ackMuseCommand).toHaveBeenCalledOnceWith('cmd_1', {
      status: 'applied',
      task_id: 'cmd_1',
    });
    expect(receipts()).toEqual({});
  });

  it('does not recreate a task whose id is the command id', async () => {
    store.overrideSelector(selectTaskEntities, {
      cmd_1: { id: 'cmd_1', title: 'Buy milk' } as Task,
    });
    pending = [command({})];
    await service.checkPendingCommands();
    expect(store.dispatch).not.toHaveBeenCalled();
    expect(provider.ackMuseCommand).toHaveBeenCalledOnceWith('cmd_1', {
      status: 'applied',
      task_id: 'cmd_1',
    });
  });

  it('resends the ack from the receipt instead of re-applying', async () => {
    pending = [command({})];
    provider.ackMuseCommand.and.rejectWith(new Error('offline'));
    await service.checkPendingCommands();
    expect(receipts()).toEqual({ cmd_1: { taskId: 'cmd_1' } });

    provider.ackMuseCommand.and.resolveTo();
    await service.checkPendingCommands();
    expect(taskService.createNewTaskWithDefaults).toHaveBeenCalledTimes(1);
    expect(store.dispatch).toHaveBeenCalledTimes(1);
    expect(provider.ackMuseCommand).toHaveBeenCalledTimes(2);
    expect(receipts()).toEqual({});
  });

  it('applies an update, clearing fields sent as null', async () => {
    store.overrideSelector(selectTaskEntities, {
      ['task-1']: { id: 'task-1', title: 'Old', modified: 100 } as Task,
    });
    pending = [
      command({
        type: 'update_task',
        task_id: 'task-1',
        payload: {
          title: 'New',
          dueDay: null,
          priority: null,
          completed: true,
          baseModified: 100,
        },
      }),
    ];
    await service.checkPendingCommands();
    expect(taskService.update).toHaveBeenCalledOnceWith(
      'task-1',
      { title: 'New', dueDay: undefined, priority: undefined, isDone: true },
      true,
    );
    expect(provider.ackMuseCommand).toHaveBeenCalledOnceWith('cmd_1', {
      status: 'applied',
      task_id: 'task-1',
    });
  });

  it('rejects an update whose baseModified no longer matches', async () => {
    store.overrideSelector(selectTaskEntities, {
      ['task-1']: { id: 'task-1', title: 'Old', modified: 100 } as Task,
    });
    pending = [
      command({
        type: 'update_task',
        task_id: 'task-1',
        payload: { title: 'New', baseModified: 99 },
      }),
    ];
    await service.checkPendingCommands();
    expect(taskService.update).not.toHaveBeenCalled();
    expect(provider.ackMuseCommand).toHaveBeenCalledOnceWith('cmd_1', {
      status: 'rejected',
      reason: 'conflict',
    });
  });

  it('rejects an update for a missing task as not_found', async () => {
    pending = [
      command({
        type: 'update_task',
        task_id: 'gone',
        payload: { completed: true },
      }),
    ];
    await service.checkPendingCommands();
    expect(taskService.update).not.toHaveBeenCalled();
    expect(provider.ackMuseCommand).toHaveBeenCalledOnceWith('cmd_1', {
      status: 'rejected',
      reason: 'not_found',
    });
  });

  it('rejects a malformed or unsupported command as invalid', async () => {
    pending = [command({ type: 'delete_task', task_id: 'task-1', payload: {} })];
    await service.checkPendingCommands();
    expect(store.dispatch).not.toHaveBeenCalled();
    expect(taskService.update).not.toHaveBeenCalled();
    expect(provider.ackMuseCommand).toHaveBeenCalledOnceWith('cmd_1', {
      status: 'rejected',
      reason: 'invalid',
    });
  });

  it('does not fetch or apply commands while write is disabled', async () => {
    provider.getMuseStatus.and.resolveTo({ enabled: true, writeEnabled: false });
    pending = [command({})];
    await service.checkPendingCommands();
    expect(provider.getMusePendingCommands).not.toHaveBeenCalled();
    expect(store.dispatch).not.toHaveBeenCalled();
    expect(provider.ackMuseCommand).not.toHaveBeenCalled();
  });

  it('neither applies nor acks an expired command', async () => {
    pending = [command({ expires_at: Date.now() - 1000 })];
    await service.checkPendingCommands();
    expect(store.dispatch).not.toHaveBeenCalled();
    expect(provider.ackMuseCommand).not.toHaveBeenCalled();
    expect(receipts()).toEqual({});
  });
});
