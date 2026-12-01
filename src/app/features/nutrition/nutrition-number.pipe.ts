import { inject, Pipe, PipeTransform } from '@angular/core';
import { DateTimeFormatService } from '../../core/date-time-format/date-time-format.service';

/** Formata números no idioma configurado (ex.: 1.628 em pt-BR). */
@Pipe({ name: 'nutNumber', standalone: true })
export class NutritionNumberPipe implements PipeTransform {
  private _locale = inject(DateTimeFormatService);

  transform(value: number | null | undefined, minFrac = 0, maxFrac = 0): string {
    if (value === null || value === undefined || !Number.isFinite(value)) return '';
    try {
      return new Intl.NumberFormat(this._locale.currentLocale(), {
        minimumFractionDigits: minFrac,
        maximumFractionDigits: maxFrac,
      }).format(value);
    } catch {
      return value.toFixed(maxFrac);
    }
  }
}
