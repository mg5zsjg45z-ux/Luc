import {
  buildDailyTotals,
  daysBetween,
  emaAt,
  hasFood,
  EmaPoint,
} from './stats-nutrition.util';
import { leafTasks, StatsTask } from './stats-time.util';
import { NutritionDayLog } from '../nutrition/nutrition.model';

describe('stats basics', () => {
  describe('daysBetween', () => {
    it('conta dias entre datas, inclusive na virada de mês e ano', () => {
      expect(daysBetween('2026-01-30', '2026-02-02')).toBe(3);
      expect(daysBetween('2025-12-31', '2026-01-01')).toBe(1);
      expect(daysBetween('2026-03-05', '2026-03-05')).toBe(0);
    });

    it('é negativo quando a segunda data é anterior', () => {
      expect(daysBetween('2026-03-05', '2026-03-01')).toBe(-4);
    });
  });

  describe('hasFood', () => {
    it('é falso sem dia, sem refeições ou com refeições vazias', () => {
      expect(hasFood(undefined)).toBe(false);
      expect(hasFood({ date: '2026-03-01' })).toBe(false);
      expect(hasFood({ date: '2026-03-01', meals: { breakfast: [] } })).toBe(false);
    });

    it('é verdadeiro com pelo menos um alimento', () => {
      const day = {
        date: '2026-03-01',
        meals: { lunch: [{ foodId: 'x' }] },
      } as unknown as NutritionDayLog;
      expect(hasFood(day)).toBe(true);
    });
  });

  describe('buildDailyTotals', () => {
    it('devolve uma linha por data, marcando dias sem registro', () => {
      const res = buildDailyTotals({}, ['2026-03-01', '2026-03-02']);
      expect(res.map((r) => r.date)).toEqual(['2026-03-01', '2026-03-02']);
      expect(res.every((r) => !r.isLogged)).toBe(true);
      expect(res[0].totals.kcal).toBe(0);
    });
  });

  describe('emaAt', () => {
    const series: EmaPoint[] = [
      { date: '2026-03-01', weight: 80, ema: 80 },
      { date: '2026-03-05', weight: 79, ema: 79.6 },
    ];

    it('é null antes do primeiro ponto', () => {
      expect(emaAt(series, '2026-02-28')).toBeNull();
    });

    it('usa o último ponto até a data', () => {
      expect(emaAt(series, '2026-03-03')).toBe(80);
      expect(emaAt(series, '2026-03-05')).toBe(79.6);
      expect(emaAt(series, '2026-04-01')).toBe(79.6);
    });
  });

  describe('leafTasks', () => {
    const t = (id: string, subTaskIds: string[]): StatsTask =>
      ({ id, subTaskIds }) as unknown as StatsTask;

    it('ignora tarefas-mãe e mantém só as folhas', () => {
      const res = leafTasks([t('a', ['b']), t('b', []), t('c', [])]);
      expect(res.map((x) => x.id)).toEqual(['b', 'c']);
    });
  });
});
