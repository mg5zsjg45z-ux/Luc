import { computed, inject, Injectable, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Store } from '@ngrx/store';
import { selectAllTasks } from '../tasks/store/task.selectors';
import { selectAllProjects } from '../project/store/project.selectors';
import { selectAllTags } from '../tag/store/tag.reducer';
import { TaskArchiveService } from '../archive/task-archive.service';
import { Task } from '../tasks/task.model';
import { Log } from '../../core/log';
import { StatsTask } from './stats-time.util';
import { selectAllSimpleCounters } from '../simple-counter/store/simple-counter.reducer';

const toStatsTask = (t: Task): StatsTask => ({
  id: t.id,
  projectId: t.projectId,
  tagIds: t.tagIds ?? [],
  subTaskIds: t.subTaskIds ?? [],
  parentId: t.parentId ?? null,
  isDone: !!t.isDone,
  doneOn: t.doneOn ?? null,
  dueDay: t.dueDay ?? null,
  timeEstimate: t.timeEstimate ?? 0,
  timeSpent: t.timeSpent ?? 0,
  timeSpentOnDay: t.timeSpentOnDay ?? {},
});

export interface StatsGroupInfo {
  title: string;
  color: string | null;
}

/** Junta tarefas ativas e arquivadas (somente leitura) para as estatísticas. */
@Injectable({ providedIn: 'root' })
export class StatsDataService {
  private _store = inject(Store);
  private _archive = inject(TaskArchiveService);

  private _active = toSignal(this._store.select(selectAllTasks), { initialValue: [] });
  private _projects = toSignal(this._store.select(selectAllProjects), {
    initialValue: [],
  });
  private _tags = toSignal(this._store.select(selectAllTags), { initialValue: [] });
  readonly counters = toSignal(this._store.select(selectAllSimpleCounters), {
    initialValue: [],
  });
  private _archived = signal<StatsTask[]>([]);
  readonly isArchiveLoaded = signal(false);

  readonly tasks = computed<StatsTask[]>(() => {
    const active = this._active().map(toStatsTask);
    const ids = new Set(active.map((t) => t.id));
    return [...active, ...this._archived().filter((t) => !ids.has(t.id))];
  });

  readonly projects = computed(() =>
    Object.fromEntries(
      this._projects().map((p) => [
        p.id,
        { title: p.title, color: p.theme?.primary ?? null } as StatsGroupInfo,
      ]),
    ),
  );

  readonly tags = computed(() =>
    Object.fromEntries(
      this._tags().map((t) => [
        t.id,
        { title: t.title, color: t.theme?.primary ?? null } as StatsGroupInfo,
      ]),
    ),
  );

  async loadArchive(): Promise<void> {
    try {
      const archive = await this._archive.load();
      this._archived.set(
        archive.ids
          .map((id) => archive.entities[id])
          .filter((t): t is Task => !!t)
          .map(toStatsTask),
      );
    } catch (err) {
      Log.err('StatsDataService: could not load archive', {
        errName: (err as Error)?.name,
      });
    } finally {
      this.isArchiveLoaded.set(true);
    }
  }
}
