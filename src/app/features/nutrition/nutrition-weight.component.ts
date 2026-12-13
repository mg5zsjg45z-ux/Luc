import { ChangeDetectionStrategy, Component, computed, inject, input, output, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { T } from '../../t.const';
import { LS } from '../../core/persistence/storage-keys.const';
import { addDays, calcBmi, calcWeeklyWeightChange, classifyBmi } from './nutrition-calc.util';
import { NutritionNumberPipe } from './nutrition-number.pipe';
import { NutritionService } from './nutrition.service';
import { NutritionWeightChartComponent } from './weight-chart/nutrition-weight-chart.component';

const BMI_LABELS = {
  underweight: T.NUTRITION.BMI_CLASS.UNDERWEIGHT,
  normal: T.NUTRITION.BMI_CLASS.NORMAL,
  overweight: T.NUTRITION.BMI_CLASS.OVERWEIGHT,
  obese1: T.NUTRITION.BMI_CLASS.OBESE1,
  obese2: T.NUTRITION.BMI_CLASS.OBESE2,
  obese3: T.NUTRITION.BMI_CLASS.OBESE3,
} as const;

@Component({
  selector: 'nutrition-weight',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatIconModule, TranslateModule, NutritionNumberPipe, NutritionWeightChartComponent],
  templateUrl: './nutrition-weight.component.html',
  styleUrl: './nutrition-weight.component.scss',
})
export class NutritionWeightComponent {
  private _nutrition = inject(NutritionService);
  readonly T = T;
  readonly date = input.required<string>();
  readonly today = input.required<string>();
  readonly weightKg = input.required<number | null>();
  readonly weightChanged = output<{ value: string; badInput: boolean }>();

  // ---- peso ----------------------------------------------------------
  readonly chartRange = signal<30 | 90 | 0>(90);
  /** Gráfico recolhido por padrão: a página fica mais curta; a escolha é lembrada. */
  readonly isChartOpen = signal(
    localStorage.getItem(LS.LUC_NUTRITION_CHART_OPEN) === 'true',
  );

  toggleChart(): void {
    const next = !this.isChartOpen();
    this.isChartOpen.set(next);
    localStorage.setItem(LS.LUC_NUTRITION_CHART_OPEN, String(next));
  }
  readonly series = this._nutrition.weightSeries;
  readonly chartPoints = computed(() => {
    const all = this.series();
    const range = this.chartRange();
    return range ? all.filter((p) => p.date >= addDays(this.today(), -(range - 1))) : all;
  });
  readonly latest = computed(() => this.series().at(-1) ?? null);
  readonly weeklyChange = computed(() => calcWeeklyWeightChange(this.series()));
  readonly bmi = computed(() => {
    const p = this._nutrition.profile();
    const w = this._nutrition.weightOnOrBefore(this.date());
    return p && w ? calcBmi(w, p.heightCm) : null;
  });
  readonly bmiLabel = computed(() => {
    const b = this.bmi();
    return b ? BMI_LABELS[classifyBmi(b)] : null;
  });
}
