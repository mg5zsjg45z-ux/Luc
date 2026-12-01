/* eslint-disable no-mixed-operators -- fórmulas numéricas; o Prettier remove parênteses redundantes */
import { addDays, sumDay } from '../nutrition/nutrition-calc.util';
import { NutritionDayLog, NutritionTotals } from '../nutrition/nutrition.model';

/** kcal armazenadas em 1 kg de massa corporal perdida/ganha (aproximação clássica). */
export const KCAL_PER_KG = 7700;

export const dateRange = (from: string, to: string): string[] => {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
};

export const daysBetween = (a: string, b: string): number =>
  Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

export const hasFood = (d: NutritionDayLog | undefined): boolean =>
  !!d?.meals && Object.values(d.meals).some((m) => !!m?.length);

export interface DayEnergy {
  date: string;
  totals: NutritionTotals;
  isLogged: boolean;
}

export const buildDailyTotals = (
  logs: Readonly<Record<string, NutritionDayLog>>,
  dates: readonly string[],
): DayEnergy[] =>
  dates.map((date) => ({
    date,
    totals: sumDay(logs[date]),
    isLogged: hasFood(logs[date]),
  }));

/** Percentual das calorias vindo de cada macro (P/C/G). `null` sem calorias. */
export const macroSplit = (
  t: NutritionTotals,
): { protein: number; carbs: number; fat: number } | null => {
  const p = t.protein * 4;
  const c = t.carbs * 4;
  const f = t.fat * 9;
  const sum = p + c + f;
  if (sum <= 0) return null;
  return {
    protein: Math.round((p / sum) * 100),
    carbs: Math.round((c / sum) * 100),
    fat: Math.round((f / sum) * 100),
  };
};

export interface EmaPoint {
  date: string;
  weight: number;
  ema: number;
}

/**
 * Média móvel exponencial do peso (estilo "Hacker's Diet"): suaviza retenção
 * de água e variação diária. Com dias sem registro, o peso do intervalo cresce
 * como 1 − (1 − α)^dias, então falhas não distorcem a tendência.
 */
export const buildEmaSeries = (
  weights: ReadonlyArray<{ date: string; weight: number }>,
  alpha = 0.1,
): EmaPoint[] => {
  const sorted = [...weights].sort((a, b) => a.date.localeCompare(b.date));
  const out: EmaPoint[] = [];
  for (const p of sorted) {
    const prev = out[out.length - 1];
    if (!prev) {
      out.push({ date: p.date, weight: p.weight, ema: p.weight });
      continue;
    }
    const gap = Math.max(1, daysBetween(prev.date, p.date));
    const a = 1 - (1 - alpha) ** gap;
    out.push({
      date: p.date,
      weight: p.weight,
      ema: prev.ema + a * (p.weight - prev.ema),
    });
  }
  return out;
};

/** Valor da tendência numa data (último ponto até ela). */
export const emaAt = (series: readonly EmaPoint[], date: string): number | null => {
  let v: number | null = null;
  for (const p of series) {
    if (p.date > date) break;
    v = p.ema;
  }
  return v;
};

export interface RealTdee {
  tdee: number;
  avgIntake: number;
  deltaKg: number;
  loggedDays: number;
  spanDays: number;
}

/**
 * Gasto real estimado: ingestão média − variação de peso convertida em kcal.
 * Usa a tendência (EMA) no início e fim da janela e só dias com comida
 * registrada. Exige ≥ 10 dias registrados e ≥ 14 dias de janela.
 */
export const estimateRealTdee = (
  logs: Readonly<Record<string, NutritionDayLog>>,
  ema: readonly EmaPoint[],
  endDate: string,
  windowDays = 28,
): RealTdee | null => {
  const start = addDays(endDate, -(windowDays - 1));
  const logged = dateRange(start, endDate).filter((d) => hasFood(logs[d]));
  if (logged.length < 10) return null;
  const inWin = ema.filter((p) => p.date >= start && p.date <= endDate);
  if (inWin.length < 2) return null;
  const first = inWin[0];
  const last = inWin[inWin.length - 1];
  const spanDays = daysBetween(first.date, last.date);
  if (spanDays < 14) return null;
  const avgIntake = logged.reduce((s, d) => s + sumDay(logs[d]).kcal, 0) / logged.length;
  const deltaKg = last.ema - first.ema;
  const tdee = avgIntake - (deltaKg * KCAL_PER_KG) / spanDays;
  return {
    tdee: Math.round(tdee),
    avgIntake: Math.round(avgIntake),
    deltaKg: Math.round(deltaKg * 10) / 10,
    loggedDays: logged.length,
    spanDays,
  };
};

/** Data prevista para chegar ao peso desejado no ritmo atual (kg/semana). */
export const projectGoalDate = (
  fromDate: string,
  currentKg: number,
  goalKg: number,
  kgPerWeek: number | null,
): string | null => {
  if (!kgPerWeek || !goalKg) return null;
  const diff = goalKg - currentKg;
  if (Math.abs(diff) < 0.05) return fromDate;
  if (Math.sign(diff) !== Math.sign(kgPerWeek)) return null;
  const weeks = diff / kgPerWeek;
  if (weeks > 520) return null;
  return addDays(fromDate, Math.round(weeks * 7));
};
