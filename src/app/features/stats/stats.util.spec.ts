/* eslint-disable @typescript-eslint/naming-convention, no-mixed-operators -- datas como chaves e fórmulas */
import {
  buildEmaSeries,
  dateRange,
  estimateRealTdee,
  macroSplit,
  projectGoalDate,
  KCAL_PER_KG,
} from './stats-nutrition.util';
import {
  estimateAccuracy,
  hoursPerDay,
  hoursPerWeekBy,
  scheduleProgress,
  StatsTask,
  weekStart,
  weekdayAverages,
} from './stats-time.util';
import { addDays } from '../nutrition/nutrition-calc.util';
import { NutritionDayLog } from '../nutrition/nutrition.model';

const H = 3600000;
const task = (p: Partial<StatsTask>): StatsTask => ({
  id: Math.random().toString(36),
  projectId: 'p1',
  tagIds: [],
  subTaskIds: [],
  isDone: false,
  timeEstimate: 0,
  timeSpent: 0,
  timeSpentOnDay: {},
  ...p,
});

describe('stats nutrition', () => {
  it('dateRange inclui as pontas', () => {
    expect(dateRange('2026-11-29', '2026-12-02')).toEqual([
      '2026-11-29',
      '2026-11-30',
      '2026-12-01',
      '2026-12-02',
    ]);
  });

  it('macroSplit em % das kcal', () => {
    expect(macroSplit({ kcal: 0, protein: 25, carbs: 50, fat: 0, fiber: 0 })).toEqual({
      protein: 33,
      carbs: 67,
      fat: 0,
    });
    expect(macroSplit({ kcal: 0, protein: 0, carbs: 0, fat: 0, fiber: 0 })).toBeNull();
  });

  it('EMA suaviza e trata falhas de dias', () => {
    const s = buildEmaSeries([
      { date: '2026-12-01', weight: 80 },
      { date: '2026-12-02', weight: 81 },
      { date: '2026-12-12', weight: 81 },
    ]);
    expect(s[0].ema).toBe(80);
    expect(s[1].ema).toBeCloseTo(80.1, 5);
    // 10 dias de intervalo: α efetivo = 1 − 0,9^10 ≈ 0,651
    expect(s[2].ema).toBeCloseTo(80.1 + (1 - 0.9 ** 10) * 0.9, 5);
  });

  it('gasto real: ingestão − Δpeso × 7700 / dias', () => {
    const logs: Record<string, NutritionDayLog> = {};
    const weights: { date: string; weight: number }[] = [];
    for (let i = 0; i < 28; i++) {
      const date = addDays('2026-11-04', i);
      logs[date] = {
        date,
        meals: {
          lunch: [
            {
              id: 'x',
              foodId: '1',
              name: 'x',
              grams: 100,
              kcal: 2000,
              protein: 0,
              fat: 0,
              carbs: 0,
            },
          ],
        },
      };
      weights.push({ date, weight: 80 - i * 0.05 });
    }
    const ema = buildEmaSeries(weights, 1); // α = 1: tendência = peso
    const r = estimateRealTdee(logs, ema, '2026-12-01')!;
    expect(r.avgIntake).toBe(2000);
    expect(r.spanDays).toBe(27);
    expect(r.tdee).toBe(Math.round(2000 + (27 * 0.05 * KCAL_PER_KG) / 27));
  });

  it('gasto real exige dados suficientes', () => {
    expect(estimateRealTdee({}, [], '2026-12-01')).toBeNull();
  });

  it('projeção da meta de peso', () => {
    expect(projectGoalDate('2026-12-01', 82, 78, -0.5)).toBe(addDays('2026-12-01', 56));
    expect(projectGoalDate('2026-12-01', 82, 78, 0.3)).toBeNull();
    expect(projectGoalDate('2026-12-01', 82, 78, null)).toBeNull();
  });
});

describe('stats time', () => {
  it('weekStart é segunda-feira', () => {
    expect(weekStart('2026-12-01')).toBe('2026-11-30'); // terça → segunda
    expect(weekStart('2026-12-06')).toBe('2026-11-30'); // domingo
  });

  it('horas por dia ignoram tarefas-mãe', () => {
    const tasks = [
      task({ subTaskIds: ['c'], timeSpentOnDay: { '2026-12-01': 2 * H } }),
      task({ id: 'c', parentId: 'x', timeSpentOnDay: { '2026-12-01': 2 * H } }),
    ];
    expect(hoursPerDay(tasks, ['2026-12-01', '2026-12-02'])).toEqual([2, 0]);
  });

  it('horas por semana e por chave, com "outros"', () => {
    const tasks = [
      task({ projectId: 'a', timeSpentOnDay: { '2026-11-30': 3 * H, '2026-12-08': H } }),
      task({ projectId: 'b', timeSpentOnDay: { '2026-12-01': H } }),
      task({ projectId: 'c', timeSpentOnDay: { '2026-12-01': 0.5 * H } }),
    ];
    const r = hoursPerWeekBy(tasks, '2026-11-30', '2026-12-13', (t) => [t.projectId], 2);
    expect(r.weeks).toEqual(['2026-11-30', '2026-12-07']);
    expect(r.series.map((s) => s.key)).toEqual(['a', 'b', '__other']);
    expect(r.series[0].values).toEqual([3, 1]);
    expect(r.series[2].values).toEqual([0.5, 0]);
  });

  it('média por dia da semana', () => {
    const tasks = [
      task({ timeSpentOnDay: { '2026-11-30': 2 * H, '2026-12-07': 4 * H } }),
    ];
    const avg = weekdayAverages(tasks, '2026-11-30', '2026-12-13');
    expect(avg[0]).toBe(3);
    expect(avg[1]).toBe(0);
  });

  it('precisão das estimativas', () => {
    const tasks = [1, 1.5, 2, 0.5].map((r) =>
      task({ isDone: true, doneOn: 10, timeEstimate: H, timeSpent: r * H }),
    );
    const a = estimateAccuracy(tasks, 0)!;
    expect(a.count).toBe(4);
    expect(a.medianRatio).toBe(1.25);
    expect(a.overPct).toBe(50);
    expect(a.underPct).toBe(25);
    expect(estimateAccuracy(tasks.slice(0, 2), 0)).toBeNull();
  });

  it('progresso do cronograma e projeção', () => {
    const day = (s: string): number => Date.parse(`${s}T12:00:00Z`);
    const dayOf = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
    const tasks: StatsTask[] = [];
    for (let i = 0; i < 20; i++) {
      const due = addDays('2026-11-20', i);
      const isDone = i < 7;
      tasks.push(
        task({
          dueDay: due,
          isDone,
          doneOn: isDone ? day(addDays('2026-11-25', i)) : null,
        }),
      );
    }
    const p = scheduleProgress(tasks, '2026-12-01', dayOf)!;
    expect(p.total).toBe(20);
    expect(p.done).toBe(7);
    expect(p.pacePerDay).toBe(0.5);
    expect(p.projectedEnd).toBe(addDays('2026-12-01', 26));
    expect(p.plannedEnd).toBe(addDays('2026-11-20', 19));
    expect(p.overdue).toBe(4); // vencidas 20..30/11 não feitas: índices 7..10
  });
});
