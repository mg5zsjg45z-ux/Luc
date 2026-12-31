import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { SnackService } from '../../../core/snack/snack.service';
import { T } from '../../../t.const';
import { LocaleDatePipe } from '../../../ui/pipes/locale-date.pipe';
import {
  SegmentedButtonGroupComponent,
  SegmentedButtonOption,
} from '../../../ui/segmented-button-group/segmented-button-group.component';
import {
  DialogNutritionAddFoodComponent,
  DialogNutritionAddFoodData,
} from '../dialog-nutrition-add-food/dialog-nutrition-add-food.component';
import { addDays, sumEntries } from '../nutrition-calc.util';
import { MEAL_LABELS } from '../nutrition-meals.const';
import {
  NUTRITION_MEAL_TYPES,
  NutritionMealEntry,
  NutritionMealType,
  NutritionTotals,
} from '../nutrition.model';
import { NutritionNumberPipe } from '../nutrition-number.pipe';
import { NutritionService } from '../nutrition.service';
import { followToday } from '../follow-today.util';
import { GlobalTrackingIntervalService } from '../../../core/global-tracking-interval/global-tracking-interval.service';
import { NutritionSummaryComponent } from '../nutrition-summary.component';
import { askPlanChoice } from './dialog-plan-choice.component';
import {
  DialogPlanConfirmComponent,
  DialogPlanConfirmData,
} from './dialog-plan-confirm.component';
import {
  DialogPlanImportComponent,
  DialogPlanImportData,
} from './dialog-plan-import.component';
import {
  DialogPlanModelsComponent,
  DialogPlanModelsResult,
} from './dialog-plan-models.component';
import {
  DialogPlanRepeatComponent,
  DialogPlanRepeatData,
  DialogPlanRepeatResult,
} from './dialog-plan-repeat.component';
import { NutritionPlanMonthComponent } from './nutrition-plan-month.component';
import { NutritionPlanWeekComponent } from './nutrition-plan-week.component';
import { NutritionShoppingListComponent } from './nutrition-shopping-list.component';
import { NutritionPlanService, PlanConfirmation } from './nutrition-plan.service';
import { parsePlanFile } from './nutrition-plan-import.util';
import {
  hasItems,
  PlanConflicts,
  PlanScope,
  weekdayOf,
  weekOf,
} from './nutrition-plan.util';

type PlanView = 'day' | 'week' | 'month' | 'shopping';

const SATURDAY = 6;

/** Modo Planejamento da Alimentação: o que vou comer. */
@Component({
  selector: 'nutrition-planner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButtonModule,
    MatIconModule,
    TranslatePipe,
    LocaleDatePipe,
    NutritionNumberPipe,
    NutritionSummaryComponent,
    NutritionPlanWeekComponent,
    NutritionPlanMonthComponent,
    NutritionShoppingListComponent,
    SegmentedButtonGroupComponent,
  ],
  templateUrl: './nutrition-planner.component.html',
  styleUrl: './nutrition-planner.component.scss',
})
export class NutritionPlannerComponent {
  private _plan = inject(NutritionPlanService);
  private _nutrition = inject(NutritionService);
  private _dialog = inject(MatDialog);
  private _snack = inject(SnackService);

  readonly T = T;
  readonly mealLabels = MEAL_LABELS;
  readonly meals = NUTRITION_MEAL_TYPES;
  readonly views: SegmentedButtonOption[] = [
    { id: 'day', labelKey: T.NUTRITION.PLAN.DAY },
    { id: 'week', labelKey: T.NUTRITION.PLAN.WEEK },
    { id: 'month', labelKey: T.NUTRITION.PLAN.MONTH },
    { id: 'shopping', labelKey: T.NUTRITION.PLAN.SHOPPING },
  ];

  readonly today = inject(GlobalTrackingIntervalService).todayDateStr;
  readonly view = signal<PlanView>('day');
  readonly date = signal(this.today());
  readonly isComparing = signal(false);

  readonly week = computed(() => weekOf(this.date()));
  readonly day = computed(() => this._plan.day(this.date()));
  readonly totals = computed(() => this._plan.totals(this.date()));
  readonly targets = computed(() => this._nutrition.targetsFor(this.date()));
  /** Confirmar só vale para hoje ou antes. */
  readonly canConfirm = computed(() => this.date() <= this.today());

  constructor() {
    followToday(this.today, this.date);
  }

  readonly sections = computed(() => {
    const date = this.date();
    const eaten = this._nutrition.getDay(date)?.meals ?? {};
    return this.meals.map((meal) => {
      const items = this.day().meals[meal];
      const pending = this._plan.pending(date, meal).length;
      return {
        meal,
        items,
        kcal: sumEntries(items).kcal,
        hasPending: pending > 0,
        isDone: pending < items.length,
        eaten: eaten[meal] ?? [],
        eatenKcal: sumEntries(eaten[meal] ?? []).kcal,
      };
    });
  });
  readonly hasPending = computed(() => this.sections().some((s) => s.hasPending));

  readonly comparison = computed(() => {
    const planned = this.totals();
    const eaten = this._nutrition.totalsFor(this.date());
    const rows: [string, keyof NutritionTotals, string][] = [
      [T.NUTRITION.KCAL, 'kcal', 'kcal'],
      [T.NUTRITION.PROTEIN, 'protein', 'g'],
      [T.NUTRITION.CARBS, 'carbs', 'g'],
      [T.NUTRITION.FAT, 'fat', 'g'],
    ];
    return rows.map(([labelKey, key, unit]) => ({
      labelKey,
      unit,
      planned: planned[key],
      eaten: eaten[key],
      // Diferença entre os números arredondados que aparecem na tela.
      diff: Math.round(eaten[key]) - Math.round(planned[key]),
    }));
  });

  /** Média da semana, contando só os dias com plano. */
  readonly average = computed(() => {
    const days = this.week().filter((d) => this._plan.day(d).hasPlan);
    const sum = { kcal: 0, protein: 0, carbs: 0, fat: 0, target: 0 };
    for (const d of days) {
      const t = this._plan.totals(d);
      sum.kcal += t.kcal;
      sum.protein += t.protein;
      sum.carbs += t.carbs;
      sum.fat += t.fat;
      sum.target += this._nutrition.targetsFor(d)?.kcal ?? 0;
    }
    const n = days.length || 1;
    return {
      count: days.length,
      kcal: sum.kcal / n,
      protein: sum.protein / n,
      carbs: sum.carbs / n,
      fat: sum.fat / n,
      target: sum.target / n,
    };
  });

  setView(view: string | number): void {
    // No sábado a feira é para a semana que começa no dia seguinte.
    const date = this.date();
    if (view === 'shopping' && date === this.today() && weekdayOf(date) === SATURDAY) {
      this.date.set(addDays(date, 1));
    }
    this.view.set(view as PlanView);
  }

  openDay(date: string): void {
    this.date.set(date);
    this.view.set('day');
  }

  shift(delta: number): void {
    const date = this.date();
    if (this.view() === 'month') {
      const [y, m] = date.split('-').map(Number);
      this.date.set(new Date(Date.UTC(y, m - 1 + delta, 1)).toISOString().slice(0, 10));
    } else {
      this.date.set(addDays(date, this.view() === 'day' ? delta : delta * 7));
    }
  }

  openAddFood(date: string, meal: NutritionMealType): void {
    this._dialog.open<DialogNutritionAddFoodComponent, DialogNutritionAddFoodData>(
      DialogNutritionAddFoodComponent,
      {
        data: {
          date,
          meal,
          onPick: async (food, grams) => {
            const scope = await this._askScope(date);
            if (scope) this._plan.addItem(date, meal, food, grams, scope);
          },
        },
      },
    );
  }

  async setGrams(
    meal: NutritionMealType,
    item: NutritionMealEntry,
    input: HTMLInputElement,
  ): Promise<void> {
    const date = this.date();
    const grams = parseFloat(input.value);
    const isValid = Number.isFinite(grams) && grams >= 1 && grams !== item.grams;
    const scope = isValid ? await this._askScope(date) : undefined;
    if (scope) this._plan.setGrams(date, meal, item.id, grams, scope);
    else input.value = String(item.grams);
  }

  async removeItem(meal: NutritionMealType, item: NutritionMealEntry): Promise<void> {
    const date = this.date();
    const hasRule = !!this.day().rule;
    const previous = this.day().meals[meal];
    const scope = await this._askScope(date);
    if (!scope) return;
    this._plan.removeItem(date, meal, item.id, scope);
    if (!hasRule) {
      this._snack.open({
        type: 'SUCCESS',
        msg: T.NUTRITION.PLAN.ITEM_REMOVED,
        actionStr: T.G.UNDO,
        actionFn: () => this._plan.setMeal(date, meal, previous, 'day'),
      });
    }
  }

  async confirmEaten(meals: readonly NutritionMealType[]): Promise<void> {
    const date = this.date();
    const result = await firstValueFrom(
      this._dialog
        .open<
          DialogPlanConfirmComponent,
          DialogPlanConfirmData,
          PlanConfirmation[]
        >(DialogPlanConfirmComponent, { data: { date, meals } })
        .afterClosed(),
    );
    if (result?.length) {
      this._plan.confirm(date, result);
      this._snack.open({ type: 'SUCCESS', msg: T.NUTRITION.PLAN.ADDED_TO_LOG });
    }
  }

  async openRepeat(mode: 'model' | 'repeat'): Promise<void> {
    const date = this.date();
    const rule = this.day().rule;
    const result = await firstValueFrom(
      this._dialog
        .open<
          DialogPlanRepeatComponent,
          DialogPlanRepeatData,
          DialogPlanRepeatResult
        >(DialogPlanRepeatComponent, { data: { date, mode, weekdays: rule?.weekdays } })
        .afterClosed(),
    );
    if (!result) return;
    if (result.modelName) this._plan.saveModel(result.modelName, date);
    const weekdays = result.weekdays;
    if (!weekdays) return;
    if (!weekdays.length) {
      this._plan.stopRepeat(date);
      return;
    }
    const choice = await this._askConflicts(this._plan.conflicts(date, weekdays));
    if (choice) this._plan.repeat(date, weekdays, choice);
  }

  async importPlan(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    // Permite escolher o mesmo arquivo de novo.
    input.value = '';
    if (!file) return;
    const imported = parsePlanFile(await file.text());
    if (!imported) {
      this._snack.open({ type: 'ERROR', msg: T.NUTRITION.PLAN.IMPORT_INVALID });
      return;
    }
    const { days, missing } = this._plan.resolveDays(imported);
    // Um dia sem nenhum alimento conhecido apagaria o plano dele sem pôr nada.
    if (!days.every(hasItems)) {
      this._snack.open({
        type: 'ERROR',
        msg: T.NUTRITION.PLAN.IMPORT_EMPTY_DAY,
        translateParams: { names: missing.join(', ') },
      });
      return;
    }
    const start = await firstValueFrom(
      this._dialog
        .open<
          DialogPlanImportComponent,
          DialogPlanImportData,
          string
        >(DialogPlanImportComponent, { data: { start: this.date(), days, missing } })
        .afterClosed(),
    );
    if (!start) return;
    const mode = await this._askConflicts({
      dates: this._plan.plannedDates(start, days.length),
      rules: [],
    });
    if (!mode) return;
    const undo = this._plan.setDays(start, days, mode);
    this.openDay(start);
    this._snack.open({
      type: 'SUCCESS',
      msg: T.NUTRITION.PLAN.IMPORTED,
      actionStr: T.G.UNDO,
      actionFn: undo,
    });
  }

  async openModels(): Promise<void> {
    const date = this.date();
    const result = await firstValueFrom(
      this._dialog
        .open<
          DialogPlanModelsComponent,
          undefined,
          DialogPlanModelsResult
        >(DialogPlanModelsComponent)
        .afterClosed(),
    );
    if (!result) return;
    const { action, model } = result;
    const isRemove = action === 'remove';
    if (isRemove || this._plan.day(date).hasPlan) {
      const choice = await askPlanChoice(this._dialog, {
        titleKey: isRemove
          ? T.NUTRITION.PLAN.REMOVE_MODEL_TITLE
          : T.NUTRITION.PLAN.REPLACE_TITLE,
        textKey: isRemove ? undefined : T.NUTRITION.PLAN.REPLACE_DAY,
        options: [
          {
            value: 'yes',
            labelKey: isRemove ? T.NUTRITION.REMOVE : T.NUTRITION.PLAN.REPLACE,
            primary: true,
          },
        ],
      });
      if (choice !== 'yes') return;
    }
    if (isRemove) this._plan.removeModel(model.id);
    else {
      this._plan.setDay(date, model.meals);
      this.view.set('day');
    }
  }

  /** Se algo já está planejado, pergunta se mantém ou substitui. */
  private async _askConflicts({
    dates,
    rules,
  }: PlanConflicts): Promise<'keep' | 'replace' | undefined> {
    if (!dates.length && !rules.length) return 'replace';
    const choice = await askPlanChoice(this._dialog, {
      titleKey: T.NUTRITION.PLAN.REPLACE_TITLE,
      textKey: dates.length
        ? T.NUTRITION.PLAN.REPLACE_DAYS
        : T.NUTRITION.PLAN.REPLACE_REPEAT,
      textParams: {
        days:
          dates
            .slice(0, 6)
            .map((d) => `${d.slice(8)}/${d.slice(5, 7)}`)
            .join(', ') + (dates.length > 6 ? '…' : ''),
      },
      options: [
        { value: 'keep', labelKey: T.NUTRITION.PLAN.KEEP },
        { value: 'replace', labelKey: T.NUTRITION.PLAN.REPLACE, primary: true },
      ],
    });
    return choice === 'keep' || choice === 'replace' ? choice : undefined;
  }

  /** Num dia que repete, pergunta se a mudança é só dele ou dali em diante. */
  private async _askScope(date: string): Promise<PlanScope | undefined> {
    if (!this._plan.day(date).rule) return 'day';
    const choice = await askPlanChoice(this._dialog, {
      titleKey: T.NUTRITION.PLAN.SCOPE_TITLE,
      textKey: T.NUTRITION.PLAN.SCOPE_TEXT,
      options: [
        { value: 'day', labelKey: T.NUTRITION.PLAN.SCOPE_DAY, primary: true },
        { value: 'forward', labelKey: T.NUTRITION.PLAN.SCOPE_FORWARD },
      ],
    });
    return choice === 'day' || choice === 'forward' ? choice : undefined;
  }
}
