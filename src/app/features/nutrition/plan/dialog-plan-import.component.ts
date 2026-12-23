import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../../t.const';
import { LocaleDatePipe } from '../../../ui/pipes/locale-date.pipe';
import { addDays, sumEntries } from '../nutrition-calc.util';
import { NutritionNumberPipe } from '../nutrition-number.pipe';
import { PlanMeals } from './nutrition-plan.util';

export interface DialogPlanImportData {
  /** AAAA-MM-DD */
  start: string;
  /** Um plano por dia, em sequência. */
  days: PlanMeals[];
  /** Alimentos do arquivo que o app não tem. */
  missing: string[];
}

/** Mostra o plano lido do arquivo; devolve a data de início, ou nada se cancelar. */
@Component({
  selector: 'dialog-plan-import',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButtonModule,
    MatDialogModule,
    TranslatePipe,
    LocaleDatePipe,
    NutritionNumberPipe,
  ],
  template: `
    <h1 mat-dialog-title>{{ T.NUTRITION.PLAN.IMPORT | translate }}</h1>
    <mat-dialog-content>
      <label>
        {{ T.NUTRITION.PLAN.STARTS_ON | translate }}
        <input
          class="field"
          type="date"
          #startInput
          [value]="start()"
          (input)="start.set(startInput.value)"
        />
      </label>
      @if (data.missing.length) {
        <p>
          {{
            T.NUTRITION.PLAN.IMPORT_MISSING
              | translate: { names: data.missing.join(', ') }
          }}
        </p>
      }
      <ul>
        @for (row of rows(); track $index) {
          <li>
            <strong>{{ row.date | localeDate: 'EEE, d MMM' }}</strong>
            <span>{{ row.totals.kcal | nutNumber: 0 : 0 }} kcal</span>
            <span class="muted">
              P {{ row.totals.protein | nutNumber: 0 : 0 }} · C
              {{ row.totals.carbs | nutNumber: 0 : 0 }} · G
              {{ row.totals.fat | nutNumber: 0 : 0 }}
            </span>
          </li>
        }
      </ul>
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button
        mat-button
        type="button"
        mat-dialog-close
      >
        {{ 'G.CANCEL' | translate }}
      </button>
      <button
        mat-flat-button
        color="primary"
        type="button"
        [disabled]="!start()"
        (click)="submit()"
      >
        {{ 'G.SAVE' | translate }}
      </button>
    </mat-dialog-actions>
  `,
  styleUrl: './dialog-plan-import.component.scss',
})
export class DialogPlanImportComponent {
  private _ref = inject<MatDialogRef<DialogPlanImportComponent, string>>(MatDialogRef);
  readonly data = inject<DialogPlanImportData>(MAT_DIALOG_DATA);

  readonly T = T;
  readonly start = signal(this.data.start);
  private readonly _totals = this.data.days.map((meals) =>
    sumEntries(Object.values(meals).flat()),
  );
  readonly rows = computed(() => {
    const start = this.start();
    return start
      ? this._totals.map((totals, i) => ({ date: addDays(start, i), totals }))
      : [];
  });

  submit(): void {
    if (this.start()) this._ref.close(this.start());
  }
}
