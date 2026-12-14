import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Store } from '@ngrx/store';
import { filter, firstValueFrom, timer } from 'rxjs';
import type {
  SuperSyncMuseCommandAck,
  SuperSyncMusePendingCommand,
  SuperSyncProvider,
} from '@sp/sync-providers/super-sync';
import { DataInitStateService } from '../../core/data-init/data-init-state.service';
import { SyncLog } from '../../core/log';
import { GlobalConfigService } from '../../features/config/global-config.service';
import { INBOX_PROJECT } from '../../features/project/project.const';
import { TaskService } from '../../features/tasks/task.service';
import { Task, TaskPriority } from '../../features/tasks/task.model';
import { selectTaskEntities } from '../../features/tasks/store/task.selectors';
import { WorkContextType } from '../../features/work-context/work-context.model';
import { HydrationStateService } from '../../op-log/apply/hydration-state.service';
import { OperationCaptureService } from '../../op-log/capture/operation-capture.service';
import { OperationWriteFlushService } from '../../op-log/sync/operation-write-flush.service';
import { SyncProviderId } from '../../op-log/sync-providers/provider.const';
import { SyncProviderManager } from '../../op-log/sync-providers/provider-manager.service';
import { TaskSharedActions } from '../../root-store/meta/task-shared.actions';
import { isValidDBDateStr } from '../../util/get-db-date-str';
import { SyncTriggerService } from './sync-trigger.service';

const CHECK_INTERVAL_MS = 5 * 60 * 1000;
const TITLE_MAX_CHARS = 300;
/** Never rename: installs keep their receipts under it. */
export const MUSE_COMMAND_RECEIPTS_KEY = 'muse-command-receipts';

type MusePriority = 'high' | 'medium' | 'low';
type RejectReason = 'conflict' | 'not_found' | 'invalid';

type Receipt = { taskId: string } | { reason: RejectReason };
type Receipts = Record<string, Receipt>;

interface CreatePayload {
  title: string;
  dueDay?: string;
  dueWithTime?: number;
  remindAt?: number;
  priority?: MusePriority;
}

interface UpdatePayload {
  taskId: string;
  changes: Partial<Task>;
  baseModified?: number;
}

type ParsedCommand =
  | { kind: 'create'; commandId: string; expiresAt: number; payload: CreatePayload }
  | { kind: 'update'; commandId: string; expiresAt: number; payload: UpdatePayload };

const PRIORITY_TO_TASK: Record<MusePriority, TaskPriority> = {
  high: 3,
  medium: 2,
  low: 1,
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const hasField = (record: Record<string, unknown>, key: string): boolean =>
  Object.prototype.hasOwnProperty.call(record, key) && record[key] !== undefined;

const isPositiveFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0;

const isMusePriority = (value: unknown): value is MusePriority =>
  value === 'high' || value === 'medium' || value === 'low';

const isValidTitle = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= TITLE_MAX_CHARS;

/** Epoch ms, or an ISO string the server may send instead. Null when unusable. */
const parseTimestamp = (value: unknown): number | null => {
  if (isPositiveFiniteNumber(value)) return value;
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
  }
  return null;
};

const parseCreatePayload = (
  commandId: string,
  taskId: unknown,
  payload: unknown,
): CreatePayload | null => {
  // The task id is the command id (see below); anything else is not our shape.
  if (taskId !== null && taskId !== undefined && taskId !== commandId) return null;
  if (!isRecord(payload) || !isValidTitle(payload.title)) return null;
  const parsed: CreatePayload = { title: payload.title };
  // Absent and null both mean "not set" on create; only update clears with null.
  if (hasField(payload, 'dueDay') && payload.dueDay !== null) {
    if (typeof payload.dueDay !== 'string' || !isValidDBDateStr(payload.dueDay)) {
      return null;
    }
    parsed.dueDay = payload.dueDay;
  }
  if (hasField(payload, 'dueWithTime') && payload.dueWithTime !== null) {
    if (!isPositiveFiniteNumber(payload.dueWithTime)) return null;
    parsed.dueWithTime = payload.dueWithTime;
  }
  if (parsed.dueDay && parsed.dueWithTime) return null;
  if (hasField(payload, 'remindAt') && payload.remindAt !== null) {
    if (!isPositiveFiniteNumber(payload.remindAt)) return null;
    parsed.remindAt = payload.remindAt;
  }
  if (hasField(payload, 'priority') && payload.priority !== null) {
    if (!isMusePriority(payload.priority)) return null;
    parsed.priority = payload.priority;
  }
  return parsed;
};

const parseUpdatePayload = (taskId: unknown, payload: unknown): UpdatePayload | null => {
  if (typeof taskId !== 'string' || taskId === '' || !isRecord(payload)) return null;
  // Task is Readonly<TaskCopy>; build the change set mutably, hand it over
  // as Partial<Task> once complete.
  const changes: { -readonly [K in keyof Task]?: Task[K] } = {};
  let changeCount = 0;

  if (hasField(payload, 'title')) {
    if (!isValidTitle(payload.title)) return null;
    changes.title = payload.title;
    changeCount++;
  }
  const dueDaySet = hasField(payload, 'dueDay') && payload.dueDay !== null;
  const dueWithTimeSet = hasField(payload, 'dueWithTime') && payload.dueWithTime !== null;
  if (dueDaySet && dueWithTimeSet) return null;
  if (hasField(payload, 'dueDay')) {
    if (payload.dueDay === null) {
      changes.dueDay = undefined;
    } else if (typeof payload.dueDay === 'string' && isValidDBDateStr(payload.dueDay)) {
      changes.dueDay = payload.dueDay;
      // dueDay and dueWithTime are mutually exclusive in the model.
      changes.dueWithTime = undefined;
    } else {
      return null;
    }
    changeCount++;
  }
  if (hasField(payload, 'dueWithTime')) {
    if (payload.dueWithTime === null) {
      changes.dueWithTime = undefined;
    } else if (isPositiveFiniteNumber(payload.dueWithTime)) {
      changes.dueWithTime = payload.dueWithTime;
      changes.dueDay = undefined;
    } else {
      return null;
    }
    changeCount++;
  }
  if (hasField(payload, 'remindAt')) {
    if (payload.remindAt === null) {
      changes.remindAt = undefined;
    } else if (isPositiveFiniteNumber(payload.remindAt)) {
      changes.remindAt = payload.remindAt;
    } else {
      return null;
    }
    changeCount++;
  }
  if (hasField(payload, 'priority')) {
    if (payload.priority === null) {
      changes.priority = undefined;
    } else if (isMusePriority(payload.priority)) {
      changes.priority = PRIORITY_TO_TASK[payload.priority];
    } else {
      return null;
    }
    changeCount++;
  }
  if (hasField(payload, 'completed')) {
    if (typeof payload.completed !== 'boolean') return null;
    changes.isDone = payload.completed;
    changeCount++;
  }
  if (changeCount === 0) return null;

  const parsed: UpdatePayload = { taskId, changes };
  if (hasField(payload, 'baseModified') && payload.baseModified !== null) {
    if (
      typeof payload.baseModified !== 'number' ||
      !Number.isFinite(payload.baseModified) ||
      payload.baseModified < 0
    ) {
      return null;
    }
    parsed.baseModified = payload.baseModified;
  }
  return parsed;
};

const parseCommand = (command: SuperSyncMusePendingCommand): ParsedCommand | null => {
  const expiresAt = parseTimestamp(command.expires_at);
  if (expiresAt === null) return null;
  if (command.type === 'create_task') {
    const payload = parseCreatePayload(
      command.command_id,
      command.task_id,
      command.payload,
    );
    return payload
      ? { kind: 'create', commandId: command.command_id, expiresAt, payload }
      : null;
  }
  if (command.type === 'update_task') {
    const payload = parseUpdatePayload(command.task_id, command.payload);
    return payload
      ? { kind: 'update', commandId: command.command_id, expiresAt, payload }
      : null;
  }
  return null;
};

/**
 * Applies task write commands the Muse assistant queued on the sync server.
 * The server is not the source of truth for tasks, so a command counts as
 * done only after this app applied it, persisted it and acknowledged it;
 * there is no delete in v1. Runs only while write commands are switched on
 * for the account, and follows the native-capture importer's safety pattern:
 * wait for data, initial sync and a quiet sync window before dispatching,
 * flush writes and check for a persist failure before acknowledging, and
 * keep id-only receipts so a lost ack is resent instead of re-applying.
 */
@Injectable({ providedIn: 'root' })
export class MuseCommandsService {
  private _store = inject(Store);
  private _tasks = this._store.selectSignal(selectTaskEntities);
  private _providerManager = inject(SyncProviderManager);
  private _taskService = inject(TaskService);
  private _globalConfig = inject(GlobalConfigService);
  private _dataInit = inject(DataInitStateService);
  private _syncTrigger = inject(SyncTriggerService);
  private _hydration = inject(HydrationStateService);
  private _flush = inject(OperationWriteFlushService);
  private _capture = inject(OperationCaptureService);
  private _destroyRef = inject(DestroyRef);
  private _started = false;
  private _busy = false;

  init(): void {
    if (this._started) return;
    this._started = true;
    timer(0, CHECK_INTERVAL_MS)
      .pipe(takeUntilDestroyed(this._destroyRef))
      .subscribe(() => void this.checkPendingCommands());
  }

  /** One serialized pass over the pending commands; overlapping calls no-op. */
  async checkPendingCommands(): Promise<void> {
    if (this._busy) return;
    this._busy = true;
    try {
      await this._check();
    } catch (e) {
      // Name only: an error message can quote user content.
      SyncLog.err('MuseCommandsService: could not check pending commands', {
        error: e instanceof Error ? e.name : 'unknown',
      });
    } finally {
      this._busy = false;
    }
  }

  private async _check(): Promise<void> {
    if (!this._activeSuperSync()) return;
    // Like the native-capture importer: never judge or dispatch against
    // state that has not loaded and initially synced yet.
    await firstValueFrom(this._dataInit.isAllDataLoadedInitially$);
    await firstValueFrom(this._syncTrigger.afterInitialSyncDoneStrict$);
    const provider = this._activeSuperSync();
    if (!provider) return;
    const epoch = this._providerManager.syncEpoch;
    if (!(await provider.getMuseStatus()).writeEnabled) return;
    const commands = await provider.getMusePendingCommands();
    const receipts = this._loadPrunedReceipts(commands);
    this._saveReceipts(receipts);
    for (const command of commands) {
      try {
        await this._process(provider, epoch, command, receipts);
      } catch (e) {
        // No ack: the command is retried next pass. Stop here so later
        // commands cannot overtake one that failed to apply.
        SyncLog.err('MuseCommandsService: could not apply command', {
          commandId: command.command_id,
          error: e instanceof Error ? e.name : 'unknown',
        });
        break;
      }
    }
  }

  private async _process(
    provider: SuperSyncProvider,
    epoch: number,
    command: SuperSyncMusePendingCommand,
    receipts: Receipts,
  ): Promise<void> {
    const parsed = parseCommand(command);
    if (!parsed) {
      await this._reject(provider, epoch, command.command_id, 'invalid', receipts);
      return;
    }
    // Expired commands are never applied or acked; the server expires them.
    if (parsed.expiresAt <= Date.now()) return;
    const receipt = receipts[parsed.commandId];
    if (receipt) {
      await this._ackAndForget(provider, epoch, parsed.commandId, receipt, receipts);
      return;
    }
    await this._waitOutsideSyncWindow();
    this._assertUnchanged(provider, epoch);
    if (parsed.kind === 'create') {
      this._applyCreate(parsed.commandId, parsed.payload);
      await this._persistOrThrow();
      await this._ackAndForget(
        provider,
        epoch,
        parsed.commandId,
        { taskId: parsed.commandId },
        receipts,
      );
      return;
    }
    const { taskId, changes, baseModified } = parsed.payload;
    const task = this._tasks()[taskId];
    if (!task) {
      await this._reject(provider, epoch, parsed.commandId, 'not_found', receipts);
      return;
    }
    if (baseModified !== undefined && baseModified !== task.modified) {
      await this._reject(provider, epoch, parsed.commandId, 'conflict', receipts);
      return;
    }
    // Short syntax off: a title from the assistant is literal text, never
    // #tag/@date tokens. The reducer stamps/clears doneOn for isDone.
    this._taskService.update(taskId, changes, true);
    await this._persistOrThrow();
    await this._ackAndForget(provider, epoch, parsed.commandId, { taskId }, receipts);
  }

  private _applyCreate(commandId: string, payload: CreatePayload): void {
    // The command id is the task id, so another device (or a retry after a
    // lost ack) recognises the task instead of creating a duplicate.
    if (this._tasks()[commandId]) return;
    // The app's default project, never the active work context: the command
    // must land in the same place whatever the user is looking at. Passing
    // that project as the work context keeps createNewTaskWithDefaults from
    // adding the active context's tag or a today dueDay, and `additional`
    // pins project/tags/dates regardless.
    const projectId =
      this._globalConfig.cfg()?.tasks?.defaultProjectId || INBOX_PROJECT.id;
    const additional: Partial<Task> = {
      projectId,
      tagIds: [],
      // Inside the addTask, so setDefaultEstimateIfNonGiven$ adds no second op.
      timeEstimate: this._globalConfig.cfg()?.timeTracking?.defaultEstimate || 0,
      ...(payload.dueDay ? { dueDay: payload.dueDay } : {}),
      ...(payload.dueWithTime ? { dueWithTime: payload.dueWithTime } : {}),
      ...(payload.remindAt ? { remindAt: payload.remindAt } : {}),
      ...(payload.priority ? { priority: PRIORITY_TO_TASK[payload.priority] } : {}),
    };
    const task = this._taskService.createNewTaskWithDefaults({
      title: payload.title,
      id: commandId,
      additional,
      workContextType: WorkContextType.PROJECT,
      workContextId: projectId,
    });
    this._store.dispatch(
      TaskSharedActions.addTask({
        task,
        workContextId: projectId,
        workContextType: WorkContextType.PROJECT,
        isAddToBacklog: false,
        isAddToBottom: true,
        isIgnoreShortSyntax: true,
      }),
    );
  }

  private async _reject(
    provider: SuperSyncProvider,
    epoch: number,
    commandId: string,
    reason: RejectReason,
    receipts: Receipts,
  ): Promise<void> {
    await this._ackAndForget(provider, epoch, commandId, { reason }, receipts);
  }

  /**
   * Records the receipt before acking, so a lost ack is resent next pass
   * instead of re-applying; drops it once the server has the answer.
   */
  private async _ackAndForget(
    provider: SuperSyncProvider,
    epoch: number,
    commandId: string,
    receipt: Receipt,
    receipts: Receipts,
  ): Promise<void> {
    receipts[commandId] = receipt;
    this._saveReceipts(receipts);
    this._assertUnchanged(provider, epoch);
    const ack: SuperSyncMuseCommandAck =
      'taskId' in receipt
        ? { status: 'applied', task_id: receipt.taskId }
        : { status: 'rejected', reason: receipt.reason };
    await provider.ackMuseCommand(commandId, ack);
    delete receipts[commandId];
    this._saveReceipts(receipts);
  }

  /** Flush drains writes even on failure; never ack a task held only in memory. */
  private async _persistOrThrow(): Promise<void> {
    await this._flush.flushPendingWrites();
    if (this._capture.hasUnrecoveredPersistFailure()) {
      throw new Error('MuseCommandsService: task persistence failed');
    }
  }

  private async _waitOutsideSyncWindow(): Promise<void> {
    // A pass can overlap remote replay. Wait without a fail-open timeout,
    // and recheck synchronously before dispatching.
    do {
      await firstValueFrom(
        this._hydration.isInSyncWindow$.pipe(filter((active) => !active)),
      );
    } while (this._hydration.isInSyncWindow());
  }

  private _activeSuperSync(): SuperSyncProvider | null {
    const provider = this._providerManager.getActiveProvider();
    return provider && provider.id === SyncProviderId.SuperSync
      ? (provider as SuperSyncProvider)
      : null;
  }

  /** The account/provider must not change under a running pass. */
  private _assertUnchanged(provider: SuperSyncProvider, epoch: number): void {
    if (this._providerManager.getActiveProvider() !== provider) {
      throw new Error('MuseCommandsService: sync provider changed');
    }
    this._providerManager.assertSyncEpochUnchanged(epoch, 'muse-commands');
  }

  private _loadPrunedReceipts(commands: SuperSyncMusePendingCommand[]): Receipts {
    let stored: unknown = null;
    try {
      stored = JSON.parse(localStorage.getItem(MUSE_COMMAND_RECEIPTS_KEY) || 'null');
    } catch {
      stored = null;
    }
    const receipts: Receipts = {};
    if (!isRecord(stored)) return receipts;
    const pendingIds = new Set(commands.map((command) => command.command_id));
    for (const [commandId, receipt] of Object.entries(stored)) {
      if (!pendingIds.has(commandId) || !isRecord(receipt)) continue;
      if (typeof receipt.taskId === 'string' && receipt.taskId !== '') {
        receipts[commandId] = { taskId: receipt.taskId };
      } else if (
        receipt.reason === 'conflict' ||
        receipt.reason === 'not_found' ||
        receipt.reason === 'invalid'
      ) {
        receipts[commandId] = { reason: receipt.reason };
      }
    }
    return receipts;
  }

  private _saveReceipts(receipts: Receipts): void {
    localStorage.setItem(MUSE_COMMAND_RECEIPTS_KEY, JSON.stringify(receipts));
  }
}
