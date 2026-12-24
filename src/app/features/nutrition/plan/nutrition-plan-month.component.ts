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
import { addDays } from '../nutrition-calc.util';
import { NutritionNumberPipe } from '../nutrition-number.pipe';
import { NutritionService } from '../nutrition.service';
import { GlobalTrackingIntervalService } from '../../../core/global-tracking-interval/global-tracking-interval.service';
import { NUTRITION_MEAL_TYPES, NutritionTotals } from '../nutrition.model';
import { NutritionPlanService } from './nutrition-plan.service';
import { weekdayOf, weekOf } from './nutrition-plan.util';

export interface PlanMonthDay {
  date: string;
  number: number;
  totals: NutritionTotals;
  hasPlan: boolean;
  isRepeated: boolean;
  isDone: boolean;
  pct: number;
  isOver: boolean;
}

@Component({
  selector: 'nutrition-plan-month',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe, LocaleDatePipe, NutritionNumberPipe],
  templateUrl: './nutrition-plan-month.component.html',
  styleUrl: './nutrition-plan-month.component.scss',
})
export class NutritionPlanMonthComponent {
  private _plan = inject(NutritionPlanService);
  private _nutrition = inject(NutritionService);

  readonly date = input.required<string>();
  readonly selectDay = output<string>();

  readonly T = T;
  readonly today = inject(GlobalTrackingIntervalService).todayDateStr;
  readonly weekdays = computed(() => weekOf(this.date()));
  /** Espaços antes do dia 1. */
  readonly blanks = computed(() =>
    Array.from({ length: weekdayOf(`${this.date().slice(0, 7)}-01`) }, (_, i) => i),
  );

  readonly days = computed(() => {
    const month = this.date().slice(0, 7);
    const out: PlanMonthDay[] = [];
    for (let d = `${month}-01`; d.startsWith(month); d = addDays(d, 1)) {
      const plan = this._plan.day(d);
      const totals = this._plan.totals(d);
      const target = this._nutrition.targetsFor(d)?.kcal ?? 0;
      out.push({
        date: d,
        number: Number(d.slice(8)),
        totals,
        hasPlan: plan.hasPlan,
        isRepeated: plan.hasPlan && !!plan.rule,
        isDone: NUTRITION_MEAL_TYPES.some(
          (meal) => this._plan.pending(d, meal).length < plan.meals[meal].length,
        ),
        pct: target ? Math.min(100, (totals.kcal / target) * 100) : 0,
        isOver: !!target && totals.kcal > target,
      });
    }
    return out;
  });
}
