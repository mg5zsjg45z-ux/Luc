import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../../t.const';
import { scaleEntry } from '../nutrition-calc.util';
import { MEAL_LABELS } from '../nutrition-meals.const';
import { NutritionMealEntry, NutritionMealType } from '../nutrition.model';
import { NutritionNumberPipe } from '../nutrition-number.pipe';
import { NutritionService } from '../nutrition.service';
import { NutritionPlanService, PlanConfirmation } from './nutrition-plan.service';

export interface DialogPlanConfirmData {
  date: string;
  meals: readonly NutritionMealType[];
}

interface Row {
  item: NutritionMealEntry;
  checked: boolean;
  grams: number;
}

@Component({
  selector: 'dialog-plan-confirm',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatDialogModule, TranslatePipe, NutritionNumberPipe],
  templateUrl: './dialog-plan-confirm.component.html',
  styleUrl: './dialog-plan-confirm.component.scss',
})
export class DialogPlanConfirmComponent {
  private _plan = inject(NutritionPlanService);
  private _nutrition = inject(NutritionService);
  private _ref =
    inject<MatDialogRef<DialogPlanConfirmComponent, PlanConfirmation[]>>(MatDialogRef);
  readonly data = inject<DialogPlanConfirmData>(MAT_DIALOG_DATA);

  readonly T = T;

  readonly sections = this.data.meals
    .map((meal) => ({
      meal,
      label: MEAL_LABELS[meal],
      logged: (this._nutrition.getDay(this.data.date)?.meals?.[meal] ?? [])
        .map((e) => e.name)
        .join(', '),
      rows: this._plan
        .pending(this.data.date, meal)
        .map((item): Row => ({ item, checked: true, grams: item.grams })),
    }))
    .filter((s) => s.rows.length);

  kcal(row: Row): number {
    return row.grams >= 1 ? scaleEntry(row.item, row.grams).kcal : 0;
  }

  setGrams(row: Row, value: string): void {
    row.grams = parseFloat(value);
  }

  add(): void {
    this._ref.close(
      this.sections.flatMap((s) =>
        s.rows
          .filter((r) => r.checked)
          .map((r) => ({ meal: s.meal, item: r.item, grams: r.grams })),
      ),
    );
  }
}
