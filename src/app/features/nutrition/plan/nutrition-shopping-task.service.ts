import { inject, Injectable } from '@angular/core';
import { Store } from '@ngrx/store';
import { firstValueFrom } from 'rxjs';
import { INBOX_PROJECT } from '../../project/project.const';
import { addSubTask } from '../../tasks/store/task.actions';
import { TaskSchedulingService } from '../../tasks/task-scheduling.service';
import { TaskService } from '../../tasks/task.service';
import { ShoppingGroup } from './nutrition-shopping.util';

/** O símbolo do setor também distingue os itens da lista dos que a pessoa criou. */
const GROUP_ICONS: Record<ShoppingGroup, string> = {
  produce: '🥬',
  meat: '🥩',
  dairy: '🥚',
  grocery: '🌾',
  pantry: '🫙',
};
const ICONS = Object.values(GROUP_ICONS);

export interface ShoppingTaskItem {
  group: ShoppingGroup;
  name: string;
  amount: string;
}

/** Leva a lista de compras para uma tarefa, com um item por subtarefa. */
@Injectable({ providedIn: 'root' })
export class NutritionShoppingTaskService {
  private _store = inject(Store);
  private _tasks = inject(TaskService);
  private _scheduling = inject(TaskSchedulingService);

  /**
   * Com uma tarefa aberta do mesmo título, só acerta a diferença: o que já foi
   * marcado e o que a pessoa escreveu ficam como estão.
   */
  async createOrUpdate(
    title: string,
    due: number,
    items: readonly ShoppingTaskItem[],
  ): Promise<'created' | 'updated'> {
    const all = await firstValueFrom(this._tasks.allTasks$);
    const existing = all.find((t) => !t.parentId && !t.isDone && t.title === title);
    const parentId = existing?.id ?? (await this._addTask(title, due));

    // A pessoa pode ter levado a tarefa para outro projeto.
    const projectId = existing?.projectId ?? INBOX_PROJECT.id;
    const old = all.filter((t) => t.parentId === parentId);
    const wanted = new Set(
      items.map((i) => `${GROUP_ICONS[i.group]} ${i.name}: ${i.amount}`),
    );
    const outdated = old.filter(
      (t) =>
        !t.isDone &&
        !wanted.has(t.title) &&
        ICONS.some((icon) => t.title.startsWith(`${icon} `)),
    );
    if (outdated.length) this._tasks.removeMultipleTasks(outdated.map((t) => t.id));
    const known = new Set(old.map((t) => t.title));
    for (const subTitle of wanted) {
      // Um alimento próprio pode ter "#" ou "30m" no nome: não são comandos.
      if (!known.has(subTitle)) {
        const task = this._tasks.createNewTaskWithDefaults({
          title: subTitle,
          additional: { projectId, tagIds: [], dueDay: undefined },
        });
        this._store.dispatch(addSubTask({ task, parentId, isIgnoreShortSyntax: true }));
      }
    }
    return existing ? 'updated' : 'created';
  }

  private _addTask(title: string, due: number): Promise<string> {
    return this._scheduling.addAndSchedule(
      title,
      // Sem isto herdaria o projeto ou a etiqueta aberta por último.
      { projectId: INBOX_PROJECT.id, tagIds: [], dueDay: undefined },
      due,
      undefined,
      true,
    );
  }
}
