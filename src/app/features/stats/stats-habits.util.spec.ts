/* eslint-disable @typescript-eslint/naming-convention -- datas como chaves */
import {
  habitStats,
  habitStreak,
  isHabitMilestone,
  isPlannedDay,
  weeklyHabitRate,
} from './stats-habits.util';
import { weekStart } from './stats-time.util';
import { dateRange } from './stats-nutrition.util';
import { SimpleCounter, SimpleCounterType } from '../simple-counter/simple-counter.model';

const counter = (p: Partial<SimpleCounter>): SimpleCounter => ({
  id: 'h1',
  title: 'Escovar',
  isEnabled: true,
  icon: null,
  type: SimpleCounterType.ClickCounter,
  countOnDay: {},
  isOn: false,
  streakMinValue: 3,
  ...p,
});

describe('stats-habits.util', () => {
  const dates = dateRange('2026-11-25', '2026-11-30');

  it('computes rate, best and current streak (today pending does not break)', () => {
    const s = habitStats(
      counter({
        countOnDay: {
          '2026-11-25': 3,
          '2026-11-26': 3,
          '2026-11-27': 1,
          '2026-11-28': 3,
          '2026-11-29': 4,
          '2026-11-30': 1,
        },
      }),
      dates,
    );
    expect(s.rate).toBe(67);
    expect(s.best).toBe(2);
    expect(s.current).toBe(2);
    expect(s.doneToday).toBe(false);
    expect(s.cells[2]).toBeCloseTo(1 / 3);
  });

  it('skips days outside the planned weekdays', () => {
    const c = counter({
      streakMode: 'specific-days',
      streakWeekDays: { 1: true, 3: true, 5: true },
    });
    // 2026-11-30 é segunda-feira
    expect(isPlannedDay(c, '2026-11-30')).toBe(true);
    expect(isPlannedDay(c, '2026-11-29')).toBe(false);
  });

  it('aggregates weekly rate over habits', () => {
    const s = habitStats(counter({ countOnDay: { '2026-11-30': 3 } }), dates);
    const w = weeklyHabitRate([s], dates, weekStart);
    expect(w.weeks).toEqual(['2026-11-23', '2026-11-30']);
    expect(w.values).toEqual([0, 100]);
  });

  describe('habitStreak', () => {
    const days = { '2026-11-24': 3, '2026-11-25': 3, '2026-11-26': 3, '2026-11-28': 3 };
    it('breaks on a missed day without rest days', () => {
      const r = habitStreak(counter({ countOnDay: days }), '2026-11-29', 0);
      expect(r.current).toBe(1);
      expect(r.best).toBe(3);
    });
    it('rest day keeps the streak alive', () => {
      const r = habitStreak(counter({ countOnDay: days }), '2026-11-29', 1);
      expect(r.current).toBe(4);
      expect(r.best).toBe(4);
    });
    it('records best over the whole history', () => {
      const r = habitStreak(counter({ countOnDay: days }), '2026-12-10', 0);
      expect(r.current).toBe(0);
      expect(r.best).toBe(3);
    });
    it('knows milestones', () => {
      expect([7, 30, 100, 365].every(isHabitMilestone)).toBe(true);
      expect(isHabitMilestone(8)).toBe(false);
    });
  });
});
