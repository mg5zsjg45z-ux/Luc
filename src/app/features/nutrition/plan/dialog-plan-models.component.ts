import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { TranslatePipe } from '@ngx-translate/core';
import { T } from '../../../t.const';
import { NutritionNumberPipe } from '../nutrition-number.pipe';
import { sumEntries } from '../nutrition-calc.util';
import { NutritionPlanService } from './nutrition-plan.service';
import { PlanModel } from './nutrition-plan.util';

export interface DialogPlanModelsResult {
  action: 'use' | 'remove';
  model: PlanModel;
}

@Component({
  selector: 'dialog-plan-models',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButtonModule,
    MatDialogModule,
    MatIconModule,
    TranslatePipe,
    NutritionNumberPipe,
  ],
  template: `
    <h1 mat-dialog-title>{{ T.NUTRITION.PLAN.MODELS | translate }}</h1>
    <mat-dialog-content>
      @for (model of models(); track model.id) {
        <div class="model">
          <span class="name">{{ model.name }}</span>
          <span>{{ kcal(model) | nutNumber: 0 : 0 }} kcal</span>
          <button
            mat-button
            type="button"
            [mat-dialog-close]="{ action: 'use', model }"
          >
            {{ T.NUTRITION.PLAN.USE_ON_DAY | translate }}
          </button>
          <button
            mat-icon-button
            type="button"
            [attr.aria-label]="T.NUTRITION.REMOVE | translate"
            [mat-dialog-close]="{ action: 'remove', model }"
          >
            <mat-icon>delete</mat-icon>
          </button>
        </div>
      } @empty {
        <p>{{ T.NUTRITION.PLAN.NO_MODELS | translate }}</p>
      }
    </mat-dialog-content>
    <mat-dialog-actions align="end">
      <button
        mat-button
        type="button"
        mat-dialog-close
      >
        {{ 'G.CLOSE' | translate }}
      </button>
    </mat-dialog-actions>
  `,
  styles: `
    .model {
      display: flex;
      align-items: center;
      gap: var(--s);
    }
    .name {
      flex: 1;
    }
  `,
})
export class DialogPlanModelsComponent {
  readonly T = T;
  readonly models = inject(NutritionPlanService).models;

  kcal(model: PlanModel): number {
    return sumEntries(Object.values(model.meals).flat()).kcal;
  }
}
