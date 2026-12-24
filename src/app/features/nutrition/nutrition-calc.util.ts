/* eslint-disable no-mixed-operators -- fórmulas numéricas; o Prettier remove parênteses redundantes */
import {
  NutritionActivityLevel,
  NutritionDayLog,
  NutritionFood,
  NutritionGoal,
  NutritionMealEntry,
  NutritionProfile,
  NutritionTargets,
  NutritionTotals,
} from './nutrition.model';

/**
 * Fator multiplicado pela TMB para o gasto da rotina FORA do treino planejado.
 * O treino do dia é somado à parte (kcal de exercício), por isso os fatores
 * são os de Harris-Benedict/FAO sem contar exercício estruturado.
 */
export const ACTIVITY_FACTORS: Readonly<Record<NutritionActivityLevel, number>> = {
  sedentary: 1.2,
  light: 1.375,
  moderate: 1.55,
  high: 1.725,
  extreme: 1.9,
};

/** Ajuste calórico sobre o gasto total por objetivo. */
export const GOAL_ADJUST: Readonly<Record<NutritionGoal, number>> = {
  lose: -0.2,
  maintain: 0,
  gain: 0.1,
};

/** Metas de proteína (g/kg) sugeridas por objetivo. */
export const GOAL_PROTEIN_G_PER_KG: Readonly<Record<NutritionGoal, number>> = {
  lose: 2.0,
  maintain: 1.6,
  gain: 1.8,
};

export const KCAL_PER_G = { protein: 4, carbs: 4, fat: 9 } as const;

export const EMPTY_TOTALS: NutritionTotals = {
  kcal: 0,
  protein: 0,
  fat: 0,
  carbs: 0,
  fiber: 0,
};

/** Idade em anos completos na data `onDate` (AAAA-MM-DD). `null` se inválida. */
export const calcAgeYears = (birthDate: string, onDate: string): number | null => {
  const b = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birthDate);
  const d = /^(\d{4})-(\d{2})-(\d{2})$/.exec(onDate);
  if (!b || !d) return null;
  let age = +d[1] - +b[1];
  if (+d[2] < +b[2] || (+d[2] === +b[2] && +d[3] < +b[3])) age--;
  return age >= 0 && age < 130 ? age : null;
};

/** Taxa metabólica basal, Mifflin-St Jeor (1990), em kcal/dia. */
export const calcBmrMifflin = (
  sex: 'M' | 'F',
  weightKg: number,
  heightCm: number,
  ageYears: number,
): number => 10 * weightKg + 6.25 * heightCm - 5 * ageYears + (sex === 'M' ? 5 : -161);

export const calcBmi = (weightKg: number, heightCm: number): number | null =>
  weightKg > 0 && heightCm > 0 ? weightKg / (heightCm / 100) ** 2 : null;

/** Classificação do IMC (adultos, OMS). */
export const classifyBmi = (
  bmi: number,
): 'underweight' | 'normal' | 'overweight' | 'obese1' | 'obese2' | 'obese3' => {
  if (bmi < 18.5) return 'underweight';
  if (bmi < 25) return 'normal';
  if (bmi < 30) return 'overweight';
  if (bmi < 35) return 'obese1';
  if (bmi < 40) return 'obese2';
  return 'obese3';
};

/** Peso saudável (IMC 18,5–24,9) em kg para a altura. */
export const calcHealthyWeightRange = (
  heightCm: number,
): { min: number; max: number } | null =>
  heightCm > 0
    ? {
        min: 18.5 * (heightCm / 100) ** 2,
        max: 24.9 * (heightCm / 100) ** 2,
      }
    : null;

/**
 * Metas do dia. Retorna `null` quando faltam dados (peso, altura, idade).
 * Gasto = TMB × fator da rotina + kcal de exercício do dia.
 * Meta calórica = gasto × (1 + ajuste do objetivo), nunca abaixo da TMB.
 * Proteína e gordura em g/kg; carboidrato = calorias restantes ÷ 4.
 */
export const calcTargets = (
  profile: NutritionProfile,
  weightKg: number | undefined,
  todayStr: string,
  exerciseKcal = 0,
): NutritionTargets | null => {
  const age = calcAgeYears(profile.birthDate, todayStr);
  if (!weightKg || weightKg <= 0 || !profile.heightCm || age === null) {
    return null;
  }
  const bmr = calcBmrMifflin(profile.sex, weightKg, profile.heightCm, age);
  const tdee = bmr * ACTIVITY_FACTORS[profile.activityLevel] + Math.max(0, exerciseKcal);
  const wanted = tdee * (1 + GOAL_ADJUST[profile.goal]);
  const isFloorApplied = wanted < bmr;
  const kcal = Math.round(isFloorApplied ? bmr : wanted);

  const protein = Math.round(profile.proteinGPerKg * weightKg);
  const fat = Math.round(profile.fatGPerKg * weightKg);
  const carbsKcal = kcal - protein * KCAL_PER_G.protein - fat * KCAL_PER_G.fat;
  const carbs = Math.max(0, Math.round(carbsKcal / KCAL_PER_G.carbs));

  return {
    bmr: Math.round(bmr),
    tdee: Math.round(tdee),
    kcal,
    protein,
    fat,
    carbs,
    waterMl: Math.round((profile.waterMlPerKg * weightKg) / 50) * 50,
    isFloorApplied,
  };
};

/** Gasto estimado de um exercício: kcal = MET × peso(kg) × horas. */
export const calcExerciseKcal = (
  met: number,
  weightKg: number,
  minutes: number,
): number => Math.round(met * weightKg * (minutes / 60));

const r1 = (n: number): number => Math.round(n * 10) / 10;

/** Valores de uma porção de `grams` do alimento (valores por 100 g). */
export const calcEntryValues = (
  food: NutritionFood,
  grams: number,
): Omit<NutritionMealEntry, 'id' | 'foodId' | 'name' | 'grams'> => {
  const k = grams / 100;
  return {
    kcal: Math.round(food.kcal * k),
    protein: r1(food.protein * k),
    fat: r1(food.fat * k),
    carbs: r1(food.carbs * k),
    fiber: r1(food.fiber * k),
  };
};

/** A mesma comida em outra quantidade. */
export const scaleEntry = (e: NutritionMealEntry, grams: number): NutritionMealEntry => {
  if (grams === e.grams) return e;
  const k = grams / e.grams;
  return {
    ...e,
    grams: r1(grams),
    kcal: Math.round(e.kcal * k),
    protein: r1(e.protein * k),
    fat: r1(e.fat * k),
    carbs: r1(e.carbs * k),
    ...(e.fiber === undefined ? {} : { fiber: r1(e.fiber * k) }),
  };
};

/**
 * Muda a quantidade de um registro. Parte do alimento, e não dos valores já
 * arredondados do registro, para que ir e voltar não perca nutrientes. Se o
 * registro não veio desse alimento (ou ele mudou), escala o que está gravado.
 */
export const resizeEntry = (
  e: NutritionMealEntry,
  grams: number,
  food: NutritionFood | undefined,
): NutritionMealEntry => {
  if (grams === e.grams) return e;
  const was = food && calcEntryValues(food, e.grams);
  const isFromFood =
    !!was &&
    was.kcal === e.kcal &&
    was.protein === e.protein &&
    was.fat === e.fat &&
    was.carbs === e.carbs &&
    (e.fiber === undefined || was.fiber === e.fiber);
  return isFromFood
    ? { ...e, grams: r1(grams), ...calcEntryValues(food, r1(grams)) }
    : scaleEntry(e, grams);
};

export const sumEntries = (entries: readonly NutritionMealEntry[]): NutritionTotals =>
  entries.reduce<NutritionTotals>(
    (t, e) => ({
      kcal: t.kcal + e.kcal,
      protein: r1(t.protein + e.protein),
      fat: r1(t.fat + e.fat),
      carbs: r1(t.carbs + e.carbs),
      fiber: r1(t.fiber + (e.fiber ?? 0)),
    }),
    EMPTY_TOTALS,
  );

export const sumDay = (day: NutritionDayLog | undefined): NutritionTotals =>
  sumEntries(Object.values(day?.meals ?? {}).flatMap((m) => m ?? []));

/** Soma/subtrai dias de uma data AAAA-MM-DD (sem fuso). */
export const addDays = (dateStr: string, delta: number): string => {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return dt.toISOString().slice(0, 10);
};

export interface WeightPoint {
  date: string;
  weight: number;
  /** Média móvel dos pesos dos 7 dias que terminam nesta data. */
  trend: number;
}

/** Série de pesos ordenada com média móvel de 7 dias (só dias com registro). */
export const buildWeightSeries = (
  weights: ReadonlyArray<{ date: string; weight: number }>,
): WeightPoint[] => {
  const sorted = [...weights].sort((a, b) => a.date.localeCompare(b.date));
  return sorted.map((p) => {
    const from = addDays(p.date, -6);
    const win = sorted.filter((q) => q.date >= from && q.date <= p.date);
    const avg = win.reduce((s, q) => s + q.weight, 0) / win.length;
    return { date: p.date, weight: p.weight, trend: r1(avg) };
  });
};

/** Variação semanal (kg/semana) por regressão linear nos últimos `days` dias. */
export const calcWeeklyWeightChange = (
  series: readonly WeightPoint[],
  days = 28,
): number | null => {
  if (series.length < 2) return null;
  const last = series[series.length - 1].date;
  const from = addDays(last, -(days - 1));
  const pts = series.filter((p) => p.date >= from);
  if (pts.length < 2) return null;
  const t0 = Date.parse(pts[0].date);
  const xs = pts.map((p) => (Date.parse(p.date) - t0) / 86400000);
  const ys = pts.map((p) => p.weight);
  const mx = xs.reduce((a, b) => a + b, 0) / xs.length;
  const my = ys.reduce((a, b) => a + b, 0) / ys.length;
  const den = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  if (den === 0) return null;
  const slope = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / den;
  return r1(slope * 7);
};
