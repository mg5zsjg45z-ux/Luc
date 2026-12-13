import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { NutritionNumberPipe } from './nutrition-number.pipe';
import { MatButtonModule } from '@angular/material/button';
import { SnackService } from '../../core/snack/snack.service';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslateModule } from '@ngx-translate/core';
import { T } from '../../t.const';
import { LS } from '../../core/persistence/storage-keys.const';
import { LocaleDatePipe } from '../../ui/pipes/locale-date.pipe';
import { NutritionService } from './nutrition.service';
import {
  addDays,
  calcBmi,
  calcExerciseKcal,
  calcWeeklyWeightChange,
  classifyBmi,
  sumEntries,
} from './nutrition-calc.util';
import {
  NUTRITION_MEAL_TYPES,
  NutritionMealEntry,
  NutritionMealType,
} from './nutrition.model';
import { MEAL_LABELS } from './nutrition-meals.const';
import { NUTRITION_EXERCISE_TYPES } from './nutrition-exercise.const';
import { NutritionWeightChartComponent } from './weight-chart/nutrition-weight-chart.component';
import { DialogNutritionProfileComponent } from './dialog-nutrition-profile/dialog-nutrition-profile.component';
import {
  DialogNutritionAddFoodComponent,
  DialogNutritionAddFoodData,
} from './dialog-nutrition-add-food/dialog-nutrition-add-food.component';

const BMI_LABELS = {
  underweight: T.NUTRITION.BMI_CLASS.UNDERWEIGHT,
  normal: T.NUTRITION.BMI_CLASS.NORMAL,
  overweight: T.NUTRITION.BMI_CLASS.OVERWEIGHT,
  obese1: T.NUTRITION.BMI_CLASS.OBESE1,
  obese2: T.NUTRITION.BMI_CLASS.OBESE2,
  obese3: T.NUTRITION.BMI_CLASS.OBESE3,
} as const;

const pct = (value: number, target: number): number =>
  target > 0 ? Math.min(100, (value / target) * 100) : 0;

@Component({
  selector: 'nutrition-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    RouterLink,
    NutritionNumberPipe,
    MatButtonModule,
    MatIconModule,
    MatTooltipModule,
    TranslateModule,
    LocaleDatePipe,
    NutritionWeightChartComponent,
  ],
  templateUrl: './nutrition-page.component.html',
  styleUrl: './nutrition-page.component.scss',
})
export class NutritionPageComponent {
  private _nutrition = inject(NutritionService);
  private _dialog = inject(MatDialog);
  private _snack = inject(SnackService);

  readonly T = T;
  readonly meals = NUTRITION_MEAL_TYPES;
  readonly mealLabels = MEAL_LABELS;
  readonly exerciseTypes = NUTRITION_EXERCISE_TYPES;
  readonly waterButtons = [250, 500];
  readonly pct = pct;

  readonly today = this._nutrition.today();
  readonly date = signal(this.today);
  readonly isToday = computed(() => this.date() === this.today);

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

  readonly remainingKcal = computed(() => {
    const t = this.targets();
    return t ? t.kcal - this.totals().kcal : null;
  });

  readonly mealTotals = computed(() => {
    const meals = this.day()?.meals ?? {};
    return Object.fromEntries(
      this.meals.map((m) => [m, sumEntries(meals[m] ?? [])]),
    ) as Record<NutritionMealType, ReturnType<typeof sumEntries>>;
  });

  readonly entries = computed(() => {
    const meals = this.day()?.meals ?? {};
    return Object.fromEntries(this.meals.map((m) => [m, meals[m] ?? []])) as Record<
      NutritionMealType,
      NutritionMealEntry[]
    >;
  });

  // ---- peso ----------------------------------------------------------
  readonly chartRange = signal<30 | 90 | 0>(90);
  /** Gráfico recolhido por padrão: a página fica mais curta; a escolha é lembrada. */
  readonly isChartOpen = signal(
    localStorage.getItem(LS.LUC_NUTRITION_CHART_OPEN) === 'true',
  );

  toggleChart(): void {
    const next = !this.isChartOpen();
    this.isChartOpen.set(next);
    localStorage.setItem(LS.LUC_NUTRITION_CHART_OPEN, String(next));
  }
  readonly series = this._nutrition.weightSeries;
  readonly chartPoints = computed(() => {
    const all = this.series();
    const range = this.chartRange();
    return range ? all.filter((p) => p.date >= addDays(this.today, -(range - 1))) : all;
  });
  readonly latest = computed(() => this.series().at(-1) ?? null);
  readonly weeklyChange = computed(() => calcWeeklyWeightChange(this.series()));
  readonly bmi = computed(() => {
    const p = this.profile();
    const w = this._nutrition.weightOnOrBefore(this.date());
    return p && w ? calcBmi(w, p.heightCm) : null;
  });
  readonly bmiLabel = computed(() => {
    const b = this.bmi();
    return b ? BMI_LABELS[classifyBmi(b)] : null;
  });

  // ---- exercício -----------------------------------------------------
  readonly exerciseType = signal<string>('WALK');
  readonly exerciseMinutes = signal<number | null>(40);

  // ---- ações ---------------------------------------------------------
  shiftDay(delta: number): void {
    this.date.set(addDays(this.date(), delta));
  }

  goToday(): void {
    this.date.set(this.today);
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
    if (!value.trim()) {
      this._nutrition.setWeight(this.date(), undefined);
      return;
    }
    const n = Number(value.replace(',', '.'));
    if (Number.isFinite(n)) this._nutrition.setWeight(this.date(), n);
  }

  addWater(ml: number): void {
    this._nutrition.addWater(this.date(), ml);
  }

  saveExerciseKcal(value: string): void {
    const n = parseFloat(value);
    this._nutrition.setExerciseKcal(this.date(), Number.isFinite(n) ? n : undefined);
  }

  estimateExercise(): void {
    const weight = this._nutrition.weightOnOrBefore(this.date());
    const minutes = this.exerciseMinutes();
    const type = this.exerciseTypes.find((t) => t.id === this.exerciseType());
    if (!weight || !minutes || !type) return;
    // MET líquido (MET − 1): o gasto de repouso já está na TMB do dia.
    this._nutrition.setExerciseKcal(
      this.date(),
      calcExerciseKcal(type.met - 1, weight, minutes),
    );
  }

  setEntryGrams(meal: NutritionMealType, entry: NutritionMealEntry, value: string): void {
    const g = parseFloat(value);
    if (Number.isFinite(g) && g > 0 && g !== entry.grams) {
      this._nutrition.setEntryGrams(this.date(), meal, entry.id, g);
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

  isOver(value: number, target: number | undefined): boolean {
    return !!target && value > target;
  }
}
