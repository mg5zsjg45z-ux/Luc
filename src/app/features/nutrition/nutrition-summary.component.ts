import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { T } from '../../t.const';
import { NutritionTargets, NutritionTotals } from './nutrition.model';
import { NutritionNumberPipe } from './nutrition-number.pipe';

@Component({
  selector: 'nutrition-summary',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, TranslateModule, NutritionNumberPipe],
  templateUrl: './nutrition-summary.component.html',
  styleUrl: './nutrition-summary.component.scss',
})
export class NutritionSummaryComponent {
  readonly T = T;
  readonly totals = input.required<NutritionTotals>();
  readonly targets = input.required<NutritionTargets | null>();
  readonly remainingKcal = computed(() => {
    const target = this.targets();
    return target ? target.kcal - this.totals().kcal : null;
  });

  pct(value: number, target: number): number {
    return target > 0 ? Math.min(100, (value / target) * 100) : 0;
  }

  isOver(value: number, target: number | undefined): boolean {
    return !!target && value > target;
  }
}
