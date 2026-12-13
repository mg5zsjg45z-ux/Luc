import { ChangeDetectionStrategy, Component, inject, input, output, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { T } from '../../t.const';
import { calcExerciseKcal } from './nutrition-calc.util';
import { NUTRITION_EXERCISE_TYPES } from './nutrition-exercise.const';
import { NutritionService } from './nutrition.service';

@Component({
  selector: 'nutrition-exercise',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, MatButtonModule, MatIconModule, TranslateModule],
  templateUrl: './nutrition-exercise.component.html',
  styleUrl: './nutrition-exercise.component.scss',
})
export class NutritionExerciseComponent {
  private _nutrition = inject(NutritionService);
  readonly T = T;
  readonly date = input.required<string>();
  readonly exerciseKcal = input.required<number | null>();
  readonly exerciseType = signal<string>('WALK');
  readonly exerciseMinutes = signal<number | null>(40);
  readonly exerciseTypes = NUTRITION_EXERCISE_TYPES;
  readonly exerciseChanged = output<{ value: string; badInput: boolean }>();
  readonly estimated = output<number>();

  estimateExercise(): void {
    const weight = this._nutrition.weightOnOrBefore(this.date());
    const minutes = this.exerciseMinutes();
    const type = this.exerciseTypes.find((t) => t.id === this.exerciseType());
    if (!weight || !minutes || !Number.isFinite(minutes) || minutes < 1 || !type) return;
    // MET líquido (MET − 1): o gasto de repouso já está na TMB do dia.
    this.estimated.emit(calcExerciseKcal(type.met - 1, weight, minutes));
  }
}
