import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { SnackService } from '../../core/snack/snack.service';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../t.const';
import { LocaleDatePipe } from '../../ui/pipes/locale-date.pipe';
import { NutritionFoodsService } from './nutrition-foods.service';
import { NutritionService } from './nutrition.service';
import { GlobalTrackingIntervalService } from '../../core/global-tracking-interval/global-tracking-interval.service';
import { followToday } from './follow-today.util';
import {
  SegmentedButtonGroupComponent,
  SegmentedButtonOption,
} from '../../ui/segmented-button-group/segmented-button-group.component';
import { NutritionPlannerComponent } from './plan/nutrition-planner.component';
import { addDays } from './nutrition-calc.util';
import {
  NUTRITION_MEAL_TYPES,
  NutritionMealEntry,
  NutritionMealType,
} from './nutrition.model';
import { NutritionMealListComponent } from './nutrition-meal-list.component';
import { NutritionSummaryComponent } from './nutrition-summary.component';
import { NutritionWaterComponent } from './nutrition-water.component';
import { NutritionExerciseComponent } from './nutrition-exercise.component';
import { NutritionWeightComponent } from './nutrition-weight.component';
import { DialogNutritionProfileComponent } from './dialog-nutrition-profile/dialog-nutrition-profile.component';
import {
  DialogNutritionAddFoodComponent,
  DialogNutritionAddFoodData,
} from './dialog-nutrition-add-food/dialog-nutrition-add-food.component';

@Component({
  selector: 'nutrition-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    RouterLink,
    MatButtonModule,
    MatIconModule,
    TranslatePipe,
    LocaleDatePipe,
    NutritionMealListComponent,
    NutritionSummaryComponent,
    NutritionWaterComponent,
    NutritionExerciseComponent,
    NutritionWeightComponent,
    NutritionPlannerComponent,
    SegmentedButtonGroupComponent,
  ],
  templateUrl: './nutrition-page.component.html',
  styleUrl: './nutrition-page.component.scss',
})
export class NutritionPageComponent {
  private _nutrition = inject(NutritionService);
  private _foods = inject(NutritionFoodsService);
  private _dialog = inject(MatDialog);
  private _snack = inject(SnackService);

  readonly T = T;
  readonly meals = NUTRITION_MEAL_TYPES;

  /** Registro (o que comi) ou Planejamento (o que vou comer). */
  readonly mode = signal<'log' | 'plan'>('log');
  readonly modes: SegmentedButtonOption[] = [
    { id: 'log', labelKey: T.NUTRITION.PLAN.MODE_LOG },
    { id: 'plan', labelKey: T.NUTRITION.PLAN.MODE_PLAN },
  ];

  readonly today = inject(GlobalTrackingIntervalService).todayDateStr;
  readonly date = signal(this.today());
  readonly isToday = computed(() => this.date() === this.today());

  readonly profile = this._nutrition.profile;
  readonly hasPersistenceError = this._nutrition.hasPersistenceError;
  readonly day = computed(() => this._nutrition.logs()[this.date()]);
  readonly totals = computed(() => this._nutrition.totalsFor(this.date()));
  readonly targets = computed(() => this._nutrition.targetsFor(this.date()));
  readonly waterMl = computed(() => this.day()?.waterMl ?? 0);
  readonly weightKg = computed(() => this.day()?.weightKg ?? null);
  readonly exerciseKcal = computed(() => this.day()?.exerciseKcal ?? null);

  readonly previousDayMeals = computed(
    () => this._nutrition.getDay(addDays(this.date(), -1))?.meals ?? {},
  );

  readonly entries = computed(() => {
    const meals = this.day()?.meals ?? {};
    return Object.fromEntries(this.meals.map((m) => [m, meals[m] ?? []])) as Record<
      NutritionMealType,
      NutritionMealEntry[]
    >;
  });

  // ---- ações ---------------------------------------------------------
  setMode(mode: string | number): void {
    this.mode.set(mode === 'plan' ? 'plan' : 'log');
  }

  shiftDay(delta: number): void {
    this.date.set(addDays(this.date(), delta));
  }

  goToday(): void {
    this.date.set(this.today());
  }

  constructor() {
    followToday(this.today, this.date);
  }

  openProfile(): void {
    this._dialog.open(DialogNutritionProfileComponent, { autoFocus: 'first-tabbable' });
  }

  copyYesterday(meal: NutritionMealType): void {
    const date = this.date();
    this._nutrition.copyMeal(addDays(date, -1), date, meal);
  }

  openAddFood(meal: NutritionMealType): void {
    this._dialog.open<DialogNutritionAddFoodComponent, DialogNutritionAddFoodData>(
      DialogNutritionAddFoodComponent,
      { data: { date: this.date(), meal } },
    );
  }

  saveWeight(value: string, badInput = false): void {
    if (badInput) return;
    const n = value.trim() ? Number(value.replace(',', '.')) : undefined;
    if (n !== undefined && (!Number.isFinite(n) || n < 20 || n > 400)) return;
    this._editMetric('weightKg', (date) => this._nutrition.setWeight(date, n));
  }

  addWater(ml: number): void {
    this._editMetric('waterMl', (date) => this._nutrition.addWater(date, ml));
  }

  saveExerciseKcal(value: string, badInput = false): void {
    if (badInput) return;
    const n = value.trim() ? Number(value.replace(',', '.')) : undefined;
    if (n !== undefined && (!Number.isFinite(n) || n < 0)) return;
    this._editMetric('exerciseKcal', (date) => this._nutrition.setExerciseKcal(date, n));
  }

  saveEstimatedExercise(kcal: number): void {
    this._editMetric('exerciseKcal', (date) =>
      this._nutrition.setExerciseKcal(date, kcal),
    );
  }

  private _editMetric(
    field: 'weightKg' | 'waterMl' | 'exerciseKcal',
    edit: (date: string) => void,
  ): void {
    const date = this.date();
    const previous = this._nutrition.getDay(date)?.[field];
    edit(date);
    const expected = this._nutrition.getDay(date)?.[field];
    if (previous === expected) return;
    this._snack.open({
      msg: T.NUTRITION.METRIC_UPDATED,
      actionStr: T.G.UNDO,
      actionFn: () => {
        if (!this._nutrition.restoreDayMetric(date, field, previous, expected)) {
          this._snack.open({ type: 'WARNING', msg: T.NUTRITION.UNDO_CHANGED });
        }
      },
    });
  }

  setEntryGrams(meal: NutritionMealType, entry: NutritionMealEntry, value: string): void {
    const g = parseFloat(value);
    if (Number.isFinite(g) && g > 0 && g !== entry.grams) {
      this._nutrition.setEntryGrams(
        this.date(),
        meal,
        entry.id,
        g,
        this._foods.getById(entry.foodId),
      );
    }
  }

  removeEntry(meal: NutritionMealType, entry: NutritionMealEntry): void {
    const date = this.date();
    const index = this.entries()[meal].findIndex((e) => e.id === entry.id);
    this._nutrition.removeEntry(date, meal, entry.id);
    this._snack.open({
      type: 'SUCCESS',
      msg: T.NUTRITION.ENTRY_REMOVED,
      actionStr: T.G.UNDO,
      actionFn: () => this._nutrition.restoreEntry(date, meal, entry, Math.max(0, index)),
    });
  }
}
