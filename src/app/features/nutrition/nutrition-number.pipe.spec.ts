import { TestBed } from '@angular/core/testing';
import { DateTimeFormatService } from '../../core/date-time-format/date-time-format.service';
import { NutritionNumberPipe } from './nutrition-number.pipe';

describe('NutritionNumberPipe', () => {
  const create = (locale: string): NutritionNumberPipe => {
    TestBed.configureTestingModule({
      providers: [
        NutritionNumberPipe,
        { provide: DateTimeFormatService, useValue: { currentLocale: () => locale } },
      ],
    });
    return TestBed.inject(NutritionNumberPipe);
  };

  it('formata no padrão brasileiro', () => {
    const pipe = create('pt-BR');
    expect(pipe.transform(1628)).toBe('1.628');
    expect(pipe.transform(12.345, 1, 1)).toBe('12,3');
  });

  it('formata no padrão inglês', () => {
    expect(create('en-US').transform(1628.5, 0, 1)).toBe('1,628.5');
  });

  it('devolve texto vazio para valores ausentes ou inválidos', () => {
    const pipe = create('pt-BR');
    expect(pipe.transform(null)).toBe('');
    expect(pipe.transform(undefined)).toBe('');
    expect(pipe.transform(NaN)).toBe('');
    expect(pipe.transform(Infinity)).toBe('');
  });

  it('não quebra com um idioma inválido', () => {
    expect(create('xx_invalid!').transform(3.14159, 0, 2)).toBe('3.14');
  });
});
