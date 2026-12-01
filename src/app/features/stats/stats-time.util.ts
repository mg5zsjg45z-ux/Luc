import { addDays } from '../nutrition/nutrition-calc.util';
import { dateRange, daysBetween } from './stats-nutrition.util';

/** Recorte mínimo de tarefa usado nas estatísticas (ativas + arquivo). */
export interface StatsTask {
  id: string;
  projectId: string;
  tagIds: readonly string[];
  subTaskIds: readonly string[];
  parentId?: string | null;
  isDone: boolean;
  doneOn?: number | null;
  dueDay?: string | null;
  timeEstimate: number;
  timeSpent: number;
  timeSpentOnDay: Readonly<Record<string, number>>;
}

const HOUR = 3600000;

/** Só tarefas "folha": o tempo da tarefa-mãe é a soma das subtarefas. */
export const leafTasks = (tasks: readonly StatsTask[]): StatsTask[] =>
  tasks.filter((t) => !t.subTaskIds?.length);

/** Horas por dia no intervalo (somando todas as tarefas). */
export const hoursPerDay = (
  tasks: readonly StatsTask[],
  dates: readonly string[],
): number[] => {
  const set = new Map(dates.map((d) => [d, 0]));
  for (const t of leafTasks(tasks)) {
    for (const [d, ms] of Object.entries(t.timeSpentOnDay ?? {})) {
      if (set.has(d)) set.set(d, (set.get(d) as number) + ms);
    }
  }
  return dates.map((d) => Math.round(((set.get(d) as number) / HOUR) * 100) / 100);
};

/** Segunda-feira da semana de `date` (AAAA-MM-DD). */
export const weekStart = (date: string): string => {
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
  return addDays(date, -((dow + 6) % 7));
};

export interface KeyedSeries {
  key: string;
  values: number[];
  total: number;
}

/**
 * Horas por semana agrupadas por chave (projeto ou etiqueta). As chaves menores
 * que não entram nas `top` primeiras são somadas em "__other".
 */
export const hoursPerWeekBy = (
  tasks: readonly StatsTask[],
  from: string,
  to: string,
  keysOf: (t: StatsTask) => readonly string[],
  top = 6,
): { weeks: string[]; series: KeyedSeries[] } => {
  const weeks: string[] = [];
  for (let w = weekStart(from); w <= to; w = addDays(w, 7)) weeks.push(w);
  const idx = new Map(weeks.map((w, i) => [w, i]));
  const acc = new Map<string, number[]>();
  for (const t of leafTasks(tasks)) {
    const keys = keysOf(t);
    if (!keys.length) continue;
    for (const [d, ms] of Object.entries(t.timeSpentOnDay ?? {})) {
      if (d < from || d > to) continue;
      const i = idx.get(weekStart(d));
      if (i === undefined) continue;
      for (const k of keys) {
        const arr = acc.get(k) ?? weeks.map(() => 0);
        arr[i] += ms / HOUR;
        acc.set(k, arr);
      }
    }
  }
  const all = [...acc.entries()]
    .map(([key, values]) => ({
      key,
      values: values.map((v) => Math.round(v * 10) / 10),
      total: Math.round(values.reduce((a, b) => a + b, 0) * 10) / 10,
    }))
    .sort((a, b) => b.total - a.total);
  const series = all.slice(0, top);
  const rest = all.slice(top);
  if (rest.length) {
    series.push({
      key: '__other',
      values: weeks.map(
        (_, i) => Math.round(rest.reduce((s, r) => s + r.values[i], 0) * 10) / 10,
      ),
      total: Math.round(rest.reduce((s, r) => s + r.total, 0) * 10) / 10,
    });
  }
  return { weeks, series };
};

/** Média de horas por dia da semana (seg..dom) no intervalo. */
export const weekdayAverages = (
  tasks: readonly StatsTask[],
  from: string,
  to: string,
): number[] => {
  const dates = dateRange(from, to);
  const hours = hoursPerDay(tasks, dates);
  const sum = [0, 0, 0, 0, 0, 0, 0];
  const cnt = [0, 0, 0, 0, 0, 0, 0];
  dates.forEach((d, i) => {
    const dow = (new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7;
    sum[dow] += hours[i];
    cnt[dow]++;
  });
  return sum.map((s, i) => (cnt[i] ? Math.round((s / cnt[i]) * 100) / 100 : 0));
};

export interface EstimateAccuracy {
  count: number;
  /** Mediana de real ÷ estimado (1 = acertou). */
  medianRatio: number;
  overPct: number;
  underPct: number;
}

/** Quão bem você estima: tarefas concluídas com estimativa e tempo registrado. */
export const estimateAccuracy = (
  tasks: readonly StatsTask[],
  fromMs: number,
): EstimateAccuracy | null => {
  const ratios = leafTasks(tasks)
    .filter(
      (t) =>
        t.isDone && t.timeEstimate > 0 && t.timeSpent > 0 && (t.doneOn ?? 0) >= fromMs,
    )
    .map((t) => t.timeSpent / t.timeEstimate)
    .sort((a, b) => a - b);
  if (ratios.length < 3) return null;
  const mid = Math.floor(ratios.length / 2);
  const median = ratios.length % 2 ? ratios[mid] : (ratios[mid - 1] + ratios[mid]) / 2;
  return {
    count: ratios.length,
    medianRatio: Math.round(median * 100) / 100,
    overPct: Math.round((ratios.filter((r) => r > 1.1).length / ratios.length) * 100),
    underPct: Math.round((ratios.filter((r) => r < 0.9).length / ratios.length) * 100),
  };
};

export interface ScheduleProgress {
  total: number;
  done: number;
  overdue: number;
  /** Tarefas concluídas por dia nos últimos 14 dias. */
  pacePerDay: number;
  projectedEnd: string | null;
  plannedEnd: string | null;
}

/** Progresso de um cronograma (tarefas principais de um projeto). */
export const scheduleProgress = (
  tasks: readonly StatsTask[],
  today: string,
  dayOf: (ms: number) => string,
): ScheduleProgress | null => {
  const main = tasks.filter((t) => !t.parentId);
  if (!main.length) return null;
  const done = main.filter((t) => t.isDone);
  const from = addDays(today, -13);
  const recent = done.filter((t) => t.doneOn && dayOf(t.doneOn) >= from).length;
  const pacePerDay = Math.round((recent / 14) * 100) / 100;
  const remaining = main.length - done.length;
  const dues = main
    .map((t) => t.dueDay)
    .filter((d): d is string => !!d)
    .sort();
  return {
    total: main.length,
    done: done.length,
    overdue: main.filter((t) => !t.isDone && !!t.dueDay && t.dueDay < today).length,
    pacePerDay,
    projectedEnd:
      remaining === 0
        ? today
        : pacePerDay > 0
          ? addDays(today, Math.ceil(remaining / pacePerDay))
          : null,
    plannedEnd: dues.length ? dues[dues.length - 1] : null,
  };
};

export { daysBetween };
