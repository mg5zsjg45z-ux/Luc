import {
  ChangeDetectionStrategy,
  Component,
  computed,
  input,
  output,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslateModule } from '@ngx-translate/core';
import { T } from '../../t.const';
import { sumEntries } from './nutrition-calc.util';
import { MEAL_LABELS } from './nutrition-meals.const';
import { NutritionMealEntry, NutritionMealType } from './nutrition.model';
import { NutritionNumberPipe } from './nutrition-number.pipe';

@Component({
  selector: 'nutrition-meal-list',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButtonModule,
    MatIconModule,
    MatTooltipModule,
    TranslateModule,
    NutritionNumberPipe,
  ],
  templateUrl: './nutrition-meal-list.component.html',
  styleUrl: './nutrition-meal-list.component.scss',
})
export class NutritionMealListComponent {
  readonly T = T;
  readonly meal = input.required<NutritionMealType>();
  readonly entries = input.required<readonly NutritionMealEntry[]>();
  readonly canCopyYesterday = input(false);
  readonly mealLabel = computed(() => MEAL_LABELS[this.meal()]);
  readonly total = computed(() => sumEntries(this.entries()));
  readonly addFood = output<void>();
  readonly copyYesterday = output<void>();
  readonly createTask = output<void>();
  readonly gramsChanged = output<{ entry: NutritionMealEntry; value: string }>();
  readonly entryRemoved = output<NutritionMealEntry>();
}
