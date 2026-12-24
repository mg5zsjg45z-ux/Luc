import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  output,
} from '@angular/core';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../../t.const';
import { LocaleDatePipe } from '../../../ui/pipes/locale-date.pipe';
import { MEAL_LABELS } from '../nutrition-meals.const';
import { sumEntries } from '../nutrition-calc.util';
import { NUTRITION_MEAL_TYPES, NutritionMealType } from '../nutrition.model';
import { NutritionNumberPipe } from '../nutrition-number.pipe';
import { NutritionService } from '../nutrition.service';
import { GlobalTrackingIntervalService } from '../../../core/global-tracking-interval/global-tracking-interval.service';
import { NutritionPlanService } from './nutrition-plan.service';
import { weekOf } from './nutrition-plan.util';

@Component({
  selector: 'nutrition-plan-week',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe, LocaleDatePipe, NutritionNumberPipe],
  templateUrl: './nutrition-plan-week.component.html',
  styleUrl: './nutrition-plan-week.component.scss',
})
export class NutritionPlanWeekComponent {
  private _plan = inject(NutritionPlanService);
  private _nutrition = inject(NutritionService);

  readonly date = input.required<string>();
  readonly openDay = output<string>();
  readonly addFood = output<{ date: string; meal: NutritionMealType }>();

  readonly T = T;
  readonly mealLabels = MEAL_LABELS;
  readonly meals = NUTRITION_MEAL_TYPES;
  readonly today = inject(GlobalTrackingIntervalService).todayDateStr;

  readonly days = computed(() =>
    weekOf(this.date()).map((date) => {
      const plan = this._plan.day(date);
      const logged = new Set(
        Object.values(this._nutrition.getDay(date)?.meals ?? {})
          .flat()
          .map((e) => e.id),
      );
      const cells = this.meals.map((meal) => ({
        meal,
        names: plan.meals[meal].map((e) => e.name).join(', '),
        kcal: sumEntries(plan.meals[meal]).kcal,
        isDone:
          plan.meals[meal].length > 0 &&
          this._plan.pending(date, meal).length < plan.meals[meal].length,
      }));
      const totals = this._plan.totals(date);
      const target = this._nutrition.targetsFor(date)?.kcal ?? 0;
      return {
        date,
        cells,
        totals,
        target,
        hasPlan: plan.hasPlan,
        pct: target ? Math.min(100, (totals.kcal / target) * 100) : 0,
        isOver: !!target && totals.kcal > target,
        eatenKcal: logged.size ? this._nutrition.totalsFor(date).kcal : null,
        isDone: cells.some((c) => c.isDone),
      };
    }),
  );
}
