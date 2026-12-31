import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltip } from '@angular/material/tooltip';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { GlobalTrackingIntervalService } from '../../../core/global-tracking-interval/global-tracking-interval.service';
import { SnackService } from '../../../core/snack/snack.service';
import { T } from '../../../t.const';
import { LocaleDatePipe } from '../../../ui/pipes/locale-date.pipe';
import { addDays } from '../nutrition-calc.util';
import { NutritionNumberPipe } from '../nutrition-number.pipe';
import { NutritionPlanService, ShoppingRow } from './nutrition-plan.service';
import { NutritionShoppingTaskService } from './nutrition-shopping-task.service';
import { weekOf } from './nutrition-plan.util';
import { SHOPPING_GROUPS, ShoppingGroup } from './nutrition-shopping.util';

const GROUP_LABELS: Record<ShoppingGroup, string> = {
  produce: T.NUTRITION.PLAN.SHOP_PRODUCE,
  meat: T.NUTRITION.PLAN.SHOP_MEAT,
  dairy: T.NUTRITION.PLAN.SHOP_DAIRY,
  grocery: T.NUTRITION.PLAN.SHOP_GROCERY,
  pantry: T.NUTRITION.PLAN.SHOP_PANTRY,
};

const FAIR_HOUR = 8;
const HOUR_MS = 60 * 60 * 1000;

/** Lista de compras da semana, sempre calculada a partir do planejamento. */
@Component({
  selector: 'nutrition-shopping-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatCheckboxModule, MatIconModule, MatTooltip, TranslatePipe],
  providers: [LocaleDatePipe, NutritionNumberPipe],
  templateUrl: './nutrition-shopping-list.component.html',
  styleUrl: './nutrition-shopping-list.component.scss',
})
export class NutritionShoppingListComponent {
  private _plan = inject(NutritionPlanService);
  private _shoppingTask = inject(NutritionShoppingTaskService);
  private _snack = inject(SnackService);
  private _translate = inject(TranslateService);
  private _localeDate = inject(LocaleDatePipe);
  private _number = inject(NutritionNumberPipe);
  private _today = inject(GlobalTrackingIntervalService).todayDateStr;

  readonly date = input.required<string>();
  readonly T = T;
  readonly isBusy = signal(false);

  readonly rows = computed(() => this._plan.shoppingList(this.date()));
  readonly doneCount = computed(() => this.rows().filter((r) => r.isDone).length);
  readonly groups = computed(() =>
    SHOPPING_GROUPS.map((group) => ({
      group,
      labelKey: GROUP_LABELS[group],
      rows: this.rows().filter((r) => r.group === group),
    })).filter((g) => g.rows.length),
  );

  toggle(row: ShoppingRow, isBought: boolean): void {
    this._plan.setBought(this.date(), row, isBought, this._today());
  }

  weight(grams: number): string {
    return grams >= 1000
      ? `${this._number.transform(grams / 1000, 0, 2)} kg`
      : `${this._number.transform(grams)} g`;
  }

  amount(row: ShoppingRow): string {
    return row.units
      ? this._translate.instant(T.NUTRITION.PLAN.SHOP_UNITS, { count: row.units })
      : this.weight(row.grams);
  }

  async createTask(): Promise<void> {
    if (this.isBusy()) return;
    this.isBusy.set(true);
    try {
      const week = weekOf(this.date());
      const day = (date: string): string =>
        this._localeDate.transform(date, 'dd/MM') ?? '';
      const items = this.groups().flatMap((g) =>
        g.rows
          .filter((row) => !row.isDone)
          .map((row) => ({ group: g.group, name: row.name, amount: this.amount(row) })),
      );
      const result = await this._shoppingTask.createOrUpdate(
        this._translate.instant(T.NUTRITION.PLAN.SHOP_TASK_TITLE, {
          start: day(week[0]),
          end: day(week[6]),
        }),
        this._fairTime(week[0]),
        items,
      );
      this._snack.open({
        type: 'SUCCESS',
        msg:
          result === 'created'
            ? T.NUTRITION.PLAN.SHOP_TASK_CREATED
            : T.NUTRITION.PLAN.SHOP_TASK_UPDATED,
      });
    } finally {
      this.isBusy.set(false);
    }
  }

  /** Sábado de manhã, véspera da semana; se já passou, daqui a uma hora. */
  private _fairTime(sunday: string): number {
    const [y, m, d] = addDays(sunday, -1).split('-').map(Number);
    const saturday = new Date(y, m - 1, d, FAIR_HOUR).getTime();
    return saturday > Date.now() ? saturday : Date.now() + HOUR_MS;
  }
}
