/* eslint-disable no-mixed-operators -- fórmulas numéricas; o Prettier remove parênteses redundantes */
import {
  addDays,
  buildWeightSeries,
  calcAgeYears,
  calcBmi,
  calcBmrMifflin,
  calcEntryValues,
  calcExerciseKcal,
  calcTargets,
  calcWeeklyWeightChange,
  classifyBmi,
  resizeEntry,
  sumDay,
} from './nutrition-calc.util';
import {
  DEFAULT_NUTRITION_PROFILE,
  NutritionFood,
  NutritionMealEntry,
} from './nutrition.model';

describe('nutrition-calc.util', () => {
  describe('calcAgeYears', () => {
    it('conta anos completos', () => {
      expect(calcAgeYears('1996-06-15', '2026-06-14')).toBe(29);
      expect(calcAgeYears('1996-06-15', '2026-06-15')).toBe(30);
    });
    it('retorna null para datas inválidas ou futuras', () => {
      expect(calcAgeYears('', '2026-06-15')).toBeNull();
      expect(calcAgeYears('2030-01-01', '2026-06-15')).toBeNull();
    });
  });

  describe('calcBmrMifflin', () => {
    it('homem 80 kg, 180 cm, 30 anos = 1780', () => {
      expect(calcBmrMifflin('M', 80, 180, 30)).toBe(1780);
    });
    it('mulher 60 kg, 165 cm, 25 anos = 1345,25', () => {
      expect(calcBmrMifflin('F', 60, 165, 25)).toBeCloseTo(1345.25, 5);
    });
  });

  describe('IMC', () => {
    it('calcula e classifica', () => {
      expect(calcBmi(80, 180)).toBeCloseTo(24.69, 2);
      expect(classifyBmi(18.4)).toBe('underweight');
      expect(classifyBmi(24.9)).toBe('normal');
      expect(classifyBmi(25)).toBe('overweight');
      expect(classifyBmi(30)).toBe('obese1');
      expect(classifyBmi(35)).toBe('obese2');
      expect(classifyBmi(40)).toBe('obese3');
      expect(calcBmi(0, 180)).toBeNull();
    });
  });

  describe('calcTargets', () => {
    const base = {
      ...DEFAULT_NUTRITION_PROFILE,
      sex: 'M' as const,
      birthDate: '1996-01-01',
      heightCm: 180,
      activityLevel: 'light' as const,
    };

    it('retorna null sem dados', () => {
      expect(calcTargets(base, undefined, '2026-12-01')).toBeNull();
      expect(calcTargets({ ...base, heightCm: 0 }, 80, '2026-12-01')).toBeNull();
      expect(calcTargets({ ...base, birthDate: '' }, 80, '2026-12-01')).toBeNull();
    });

    it('manter: gasto = TMB × fator + exercício; macros fecham em kcal', () => {
      const t = calcTargets(base, 80, '2026-12-01', 300)!;
      // idade 30: TMB = 800 + 1125 - 150 + 5 = 1780
      expect(t.bmr).toBe(1780);
      expect(t.tdee).toBe(Math.round(1780 * 1.375 + 300));
      expect(t.kcal).toBe(t.tdee);
      expect(t.protein).toBe(128);
      expect(t.fat).toBe(64);
      const sum = t.protein * 4 + t.fat * 9 + t.carbs * 4;
      expect(Math.abs(sum - t.kcal)).toBeLessThanOrEqual(4);
      expect(t.waterMl).toBe(2800);
    });

    it('perder: déficit de 20 % e proteína maior', () => {
      const t = calcTargets(
        { ...base, goal: 'lose', proteinGPerKg: 2 },
        80,
        '2026-12-01',
      )!;
      expect(t.kcal).toBe(Math.round(1780 * 1.375 * 0.8));
      expect(t.protein).toBe(160);
    });

    it('ganhar: superávit de 10 %', () => {
      const t = calcTargets({ ...base, goal: 'gain' }, 80, '2026-12-01')!;
      expect(t.kcal).toBe(Math.round(1780 * 1.375 * 1.1));
    });

    it('nunca fica abaixo da TMB', () => {
      const t = calcTargets(
        { ...base, goal: 'lose', activityLevel: 'sedentary' },
        80,
        '2026-12-01',
      )!;
      // 1780 × 1,2 × 0,8 = 1708,8 < TMB 1780
      expect(t.isFloorApplied).toBe(true);
      expect(t.kcal).toBe(1780);
    });

    it('carboidrato nunca negativo', () => {
      const t = calcTargets(
        { ...base, proteinGPerKg: 5, fatGPerKg: 3 },
        80,
        '2026-12-01',
      )!;
      expect(t.carbs).toBe(0);
    });
  });

  it('calcExerciseKcal usa MET × kg × horas', () => {
    expect(calcExerciseKcal(6, 80, 40)).toBe(320);
  });

  describe('porções', () => {
    const food: NutritionFood = {
      id: '1',
      name: 'Teste',
      kcal: 128,
      protein: 2.5,
      fat: 0.2,
      carbs: 28.1,
      fiber: 1.6,
      measures: [],
    };
    it('escala os valores por 100 g', () => {
      expect(calcEntryValues(food, 150)).toEqual({
        kcal: 192,
        protein: 3.8,
        fat: 0.3,
        carbs: 42.2,
        fiber: 2.4,
      });
    });
    it('soma o dia', () => {
      const e = (kcal: number, protein: number): NutritionMealEntry => ({
        id: 'a',
        foodId: '1',
        name: 'x',
        grams: 100,
        kcal,
        protein,
        fat: 1,
        carbs: 2,
      });
      const total = sumDay({
        date: '2026-12-01',
        meals: { breakfast: [e(100, 5)], lunch: [e(200, 10.5)] },
      });
      expect(total).toEqual({ kcal: 300, protein: 15.5, fat: 2, carbs: 4, fiber: 0 });
      expect(sumDay(undefined).kcal).toBe(0);
    });
  });

  describe('peso', () => {
    it('addDays atravessa mês e ano', () => {
      expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
      expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    });

    it('média móvel de 7 dias', () => {
      const s = buildWeightSeries([
        { date: '2026-12-03', weight: 80 },
        { date: '2026-12-01', weight: 82 },
        { date: '2026-12-02', weight: 81 },
        { date: '2026-12-20', weight: 79 },
      ]);
      expect(s.map((p) => p.date)).toEqual([
        '2026-12-01',
        '2026-12-02',
        '2026-12-03',
        '2026-12-20',
      ]);
      expect(s[2].trend).toBe(81);
      expect(s[3].trend).toBe(79);
    });

    it('variação semanal por regressão', () => {
      const pts = Array.from({ length: 15 }, (_, i) => ({
        date: addDays('2026-11-01', i),
        weight: 80 - i * 0.1,
      }));
      const s = buildWeightSeries(pts);
      expect(calcWeeklyWeightChange(s)).toBeCloseTo(-0.7, 1);
      expect(calcWeeklyWeightChange(s.slice(0, 1))).toBeNull();
    });
  });

  describe('resizeEntry', () => {
    const food = {
      id: 'f',
      name: 'F',
      categoryId: 1,
      kcal: 123,
      protein: 2.5,
      fat: 0.4,
      carbs: 28.1,
      fiber: 1.6,
      measures: [],
    } as unknown as NutritionFood;
    const entry = {
      id: 'e',
      foodId: 'f',
      name: 'F',
      grams: 100,
      ...calcEntryValues(food, 100),
    } as NutritionMealEntry;

    it('ir a 1 g e voltar não perde nutrientes', () => {
      const small = resizeEntry(entry, 1, food);
      expect(resizeEntry(small, 100, food)).toEqual(entry);
    });

    it('se o alimento mudou, escala o que está gravado', () => {
      const changed = { ...food, kcal: 999 };
      expect(resizeEntry(entry, 200, changed).kcal).toBe(entry.kcal * 2);
      expect(resizeEntry(entry, 200, undefined).kcal).toBe(entry.kcal * 2);
    });
  });
});
