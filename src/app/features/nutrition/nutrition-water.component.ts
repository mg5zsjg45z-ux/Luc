import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { TranslateModule } from '@ngx-translate/core';
import { T } from '../../t.const';
import { NutritionNumberPipe } from './nutrition-number.pipe';
import { MatTooltipModule } from '@angular/material/tooltip';

@Component({
  selector: 'nutrition-water',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatIconModule, MatTooltipModule, TranslateModule, NutritionNumberPipe],
  templateUrl: './nutrition-water.component.html',
  styleUrl: './nutrition-water.component.scss',
})
export class NutritionWaterComponent {
  readonly T = T;
  readonly waterMl = input.required<number>();
  readonly targetMl = input.required<number>();
  readonly waterButtons = [250, 500];
  readonly drops = [1, 2, 3, 4, 5, 6, 7, 8];
  readonly waterChanged = output<number>();

  pct(value: number, target: number): number {
    return target > 0 ? Math.min(100, (value / target) * 100) : 0;
  }
}
