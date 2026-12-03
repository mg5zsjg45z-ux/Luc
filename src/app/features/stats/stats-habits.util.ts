import { SimpleCounter } from '../simple-counter/simple-counter.model';
import { dateRange } from './stats-nutrition.util';
import { weekStart } from './stats-time.util';

/** Meta diária do hábito (vale 1 quando o contador não tem meta). */
export const habitGoal = (c: SimpleCounter): number =>
  c.streakMinValue && c.streakMinValue > 0 ? c.streakMinValue : 1;

/** O dia conta para o hábito? (dias fora do plano semanal não contam). */
export const isPlannedDay = (c: SimpleCounter, dateStr: string): boolean => {
  if (c.streakMode !== 'specific-days' || !c.streakWeekDays) return true;
  const wd = new Date(`${dateStr}T12:00:00`).getDay();
  // Sem nenhum dia marcado = todos os dias.
  const any = Object.values(c.streakWeekDays).some(Boolean);
  return !any || !!c.streakWeekDays[wd];
};

/** 0..1 de quanto da meta foi cumprida no dia (limitado a 1). */
export const habitRatio = (c: SimpleCounter, dateStr: string): number =>
  Math.min(1, (c.countOnDay?.[dateStr] ?? 0) / habitGoal(c));

/** Marcos de sequência que merecem comemoração. */
export const HABIT_MILESTONES: readonly number[] = [7, 30, 100, 365];

export const isHabitMilestone = (n: number): boolean => HABIT_MILESTONES.includes(n);

export interface HabitStreak {
  current: number;
  /** Recorde em todo o histórico (não só no período exibido). */
  best: number;
}

/**
 * Sequência com dia de folga: em cada semana (seg-dom) até `restPerWeek` dias
 * planejados não cumpridos não quebram a sequência (e também não somam).
 * Hoje pendente nunca quebra a sequência.
 */
export const habitStreak = (
  c: SimpleCounter,
  todayStr: string,
  restPerWeek: number = c.streakRestDaysPerWeek ?? 0,
): HabitStreak => {
  const keys = Object.keys(c.countOnDay ?? {})
    .filter((k) => k <= todayStr && (c.countOnDay[k] ?? 0) > 0)
    .sort();
  if (!keys.length) return { current: 0, best: 0 };
  const rest = Math.max(0, Math.floor(restPerWeek));
  const restUsed = new Map<string, number>();
  let run = 0;
  let best = 0;
  for (const d of dateRange(keys[0], todayStr)) {
    if (!isPlannedDay(c, d)) continue;
    if (habitRatio(c, d) >= 1) {
      run++;
      best = Math.max(best, run);
    } else if (d === todayStr) {
      continue;
    } else {
      const w = weekStart(d);
      const used = restUsed.get(w) ?? 0;
      if (used < rest) restUsed.set(w, used + 1);
      else run = 0;
    }
  }
  return { current: run, best };
};

export interface HabitStats {
  id: string;
  title: string;
  icon: string | null;
  /** Fração por dia (null = dia fora do plano). */
  cells: (number | null)[];
  /** % dos dias planejados em que a meta foi cumprida. */
  rate: number;
  /** Maior sequência de dias planejados cumpridos dentro do período. */
  best: number;
  /** Sequência atual (hoje só quebra se já tiver passado sem cumprir: não conta hoje pendente). */
  current: number;
  doneToday: boolean;
  countToday: number;
  goal: number;
}

export const habitStats = (c: SimpleCounter, dates: readonly string[]): HabitStats => {
  const cells = dates.map((d) => (isPlannedDay(c, d) ? habitRatio(c, d) : null));
  let planned = 0;
  let hit = 0;
  let run = 0;
  let best = 0;
  cells.forEach((v) => {
    if (v === null) return;
    planned++;
    if (v >= 1) {
      hit++;
      run++;
      best = Math.max(best, run);
    } else {
      run = 0;
    }
  });
  const today = dates[dates.length - 1];
  const streak = habitStreak(c, today);
  const current = streak.current;
  best = Math.max(best, streak.best);
  const goal = habitGoal(c);
  const countToday = c.countOnDay?.[today] ?? 0;
  return {
    id: c.id,
    title: c.title,
    icon: c.icon,
    cells,
    rate: planned ? Math.round((hit / planned) * 100) : 0,
    best,
    current,
    doneToday: countToday >= goal,
    countToday,
    goal,
  };
};

/** % de cumprimento por semana (segunda a domingo) somando todos os hábitos. */
export const weeklyHabitRate = (
  stats: readonly HabitStats[],
  dates: readonly string[],
  weekStartOf: (d: string) => string,
): { weeks: string[]; values: number[] } => {
  const acc = new Map<string, { planned: number; hit: number }>();
  dates.forEach((d, i) => {
    const w = weekStartOf(d);
    const a = acc.get(w) ?? { planned: 0, hit: 0 };
    stats.forEach((s) => {
      const v = s.cells[i];
      if (v === null) return;
      a.planned++;
      if (v >= 1) a.hit++;
    });
    acc.set(w, a);
  });
  const weeks = [...acc.keys()];
  return {
    weeks,
    values: weeks.map((w) => {
      const a = acc.get(w) as { planned: number; hit: number };
      return a.planned ? Math.round((a.hit / a.planned) * 100) : 0;
    }),
  };
};
