import { inject, Injectable } from '@angular/core';
import { Store } from '@ngrx/store';
import { TranslateService } from '@ngx-translate/core';
import { Log } from '../../core/log';
import { T } from '../../t.const';
import { TaskArchiveService } from '../archive/task-archive.service';
import { selectIsTaskDataLoaded, selectTaskEntities } from '../tasks/store/task.selectors';
import { TaskService } from '../tasks/task.service';
import { MEAL_LABELS } from './nutrition-meals.const';
import { NutritionMealType } from './nutrition.model';

export type NutritionMealTaskResult = 'created' | 'exists' | 'unavailable';

/** Same identity for a meal and calendar day, independent of locale and client. */
export const nutritionMealTaskId = async (
  date: string,
  meal: NutritionMealType,
): Promise<string> => {
  const bytes = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(`luc-nutrition-meal:v1:${date}:${meal}`),
  );
  return Array.from(new Uint8Array(bytes))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
};

@Injectable({ providedIn: 'root' })
export class NutritionMealTaskService {
  private readonly _tasks = inject(TaskService);
  private readonly _archive = inject(TaskArchiveService);
  private readonly _translate = inject(TranslateService);
  private readonly _store = inject(Store);
  private readonly _entities = this._store.selectSignal(selectTaskEntities);
  private readonly _loaded = this._store.selectSignal(selectIsTaskDataLoaded);
  private readonly _pending = new Set<string>();

  async create(date: string, meal: NutritionMealType): Promise<NutritionMealTaskResult> {
    if (!this._loaded()) return 'unavailable';
    const key = `${date}:${meal}`;
    if (this._pending.has(key)) return 'exists';
    this._pending.add(key);
    try {
      const id = await nutritionMealTaskId(date, meal);
      if (this._entities()[id]) return 'exists';
      const archive = await this._archive.load();
      if (archive.entities[id] || this._entities()[id]) return 'exists';
      if (!this._loaded()) return 'unavailable';

      // Explicit user intent only. Do not include food, weight or macro data.
      const title: string = this._translate.instant(T.NUTRITION.PREPARE_MEAL, {
        meal: this._translate.instant(MEAL_LABELS[meal]),
      });
      this._tasks.add(title, false, { id, dueDay: date }, true, true);
      return this._entities()[id] ? 'created' : 'unavailable';
    } catch (err) {
      Log.err('NutritionMealTaskService: could not create task', {
        errName: (err as Error)?.name,
      });
      return 'unavailable';
    } finally {
      this._pending.delete(key);
    }
  }
}
