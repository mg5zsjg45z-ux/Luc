import {
  NUTRITION_MEAL_TYPES,
  NutritionDayLog,
  NutritionMealEntry,
  NutritionMealType,
} from './nutrition.model';

/**
 * Registros da Alimentação no armazenamento sincronizado.
 *
 * Antes, cada mês era um único registro (`luc-nutrition:log:AAAA-MM`). A
 * sincronização resolve conflitos por registro, ficando com a gravação mais
 * nova, então dois aparelhos que mexiam no mesmo mês ao mesmo tempo perdiam
 * a edição um do outro (água num aparelho, exercício no outro).
 *
 * Agora cada fato tem o seu registro, e edições de fatos diferentes nunca se
 * encontram no mesmo registro:
 *   luc-nutrition:day:AAAA-MM-DD:<métrica>   {"v": número}
 *   luc-nutrition:meal:<id do alimento>      {date, meal, at, entry}
 *
 * O registro mensal antigo continua sendo lido. Na primeira edição de um mês
 * que ainda está no formato antigo, os dados dele viram registros novos e o
 * registro mensal é apagado (`legacyMonthToRecords`). O conteúdo gerado é
 * determinístico, então dois aparelhos convertendo o mesmo mês gravam
 * exatamente o mesmo valor.
 */
export const NUTRITION_OWNER = 'luc-nutrition';
export const LEGACY_LOG_PREFIX = `${NUTRITION_OWNER}:log:`;
export const METRIC_PREFIX = `${NUTRITION_OWNER}:day:`;
export const ENTRY_PREFIX = `${NUTRITION_OWNER}:meal:`;

export type NutritionMetric = 'weightKg' | 'waterMl' | 'exerciseKcal';
export const NUTRITION_METRICS: readonly NutritionMetric[] = [
  'weightKg',
  'waterMl',
  'exerciseKcal',
];

export interface NutritionEntryRecord {
  /** AAAA-MM-DD */
  date: string;
  meal: NutritionMealType;
  /** Ordem dentro da refeição (menor primeiro; empate pelo id). */
  at: number;
  entry: NutritionMealEntry;
}

export interface NutritionRecords {
  /** Meses ainda no formato antigo: AAAA-MM → dias. */
  legacy: Map<string, NutritionDayLog[]>;
  /** AAAA-MM-DD → métricas do dia. */
  metrics: Map<string, Partial<Record<NutritionMetric, number>>>;
  /** id do alimento lançado → registro. */
  entries: Map<string, NutritionEntryRecord>;
}

export type NutritionRecordId =
  | { kind: 'legacy'; month: string }
  | { kind: 'metric'; date: string; metric: NutritionMetric }
  | { kind: 'entry'; entryId: string };

export interface NutritionMetricWrite {
  date: string;
  metric: NutritionMetric;
  /** undefined apaga o registro. */
  value: number | undefined;
}

export interface NutritionRecordChanges {
  metrics: NutritionMetricWrite[];
  upsertEntries: NutritionEntryRecord[];
  deleteEntryIds: string[];
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_RE = /^\d{4}-\d{2}$/;

export const monthOf = (date: string): string => date.slice(0, 7);

export const metricRecordId = (date: string, metric: NutritionMetric): string =>
  `${METRIC_PREFIX}${date}:${metric}`;

export const entryRecordId = (entryId: string): string => `${ENTRY_PREFIX}${entryId}`;

export const legacyRecordId = (month: string): string => `${LEGACY_LOG_PREFIX}${month}`;

export const parseNutritionRecordId = (id: string): NutritionRecordId | null => {
  if (id.startsWith(LEGACY_LOG_PREFIX)) {
    const month = id.slice(LEGACY_LOG_PREFIX.length);
    return MONTH_RE.test(month) ? { kind: 'legacy', month } : null;
  }
  if (id.startsWith(METRIC_PREFIX)) {
    const rest = id.slice(METRIC_PREFIX.length);
    const date = rest.slice(0, 10);
    const metric = rest.slice(11) as NutritionMetric;
    return DATE_RE.test(date) && rest[10] === ':' && NUTRITION_METRICS.includes(metric)
      ? { kind: 'metric', date, metric }
      : null;
  }
  if (id.startsWith(ENTRY_PREFIX)) {
    const entryId = id.slice(ENTRY_PREFIX.length);
    return entryId ? { kind: 'entry', entryId } : null;
  }
  return null;
};

const isFiniteNumber = (n: unknown): n is number =>
  typeof n === 'number' && Number.isFinite(n);

export const encodeMetric = (value: number): string => JSON.stringify({ v: value });

export const decodeMetric = (json: unknown): number | undefined => {
  const v = (json as { v?: unknown } | null)?.v;
  return isFiniteNumber(v) ? v : undefined;
};

export const encodeEntryRecord = (record: NutritionEntryRecord): string =>
  JSON.stringify({
    date: record.date,
    meal: record.meal,
    at: record.at,
    entry: record.entry,
  });

const isMealEntry = (e: unknown): e is NutritionMealEntry => {
  const x = e as Partial<NutritionMealEntry> | null;
  return (
    !!x &&
    typeof x.id === 'string' &&
    typeof x.foodId === 'string' &&
    typeof x.name === 'string' &&
    isFiniteNumber(x.grams) &&
    isFiniteNumber(x.kcal) &&
    isFiniteNumber(x.protein) &&
    isFiniteNumber(x.fat) &&
    isFiniteNumber(x.carbs) &&
    (x.fiber === undefined || isFiniteNumber(x.fiber))
  );
};

export const decodeEntryRecord = (
  entryId: string,
  json: unknown,
): NutritionEntryRecord | undefined => {
  const r = json as Partial<NutritionEntryRecord> | null;
  if (
    !r ||
    typeof r.date !== 'string' ||
    !DATE_RE.test(r.date) ||
    !NUTRITION_MEAL_TYPES.includes(r.meal as NutritionMealType) ||
    !isFiniteNumber(r.at) ||
    !isMealEntry(r.entry) ||
    r.entry.id !== entryId
  ) {
    return undefined;
  }
  return { date: r.date, meal: r.meal as NutritionMealType, at: r.at, entry: r.entry };
};

export const decodeLegacyMonth = (json: unknown): NutritionDayLog[] => {
  const days = (json as { days?: unknown } | null)?.days;
  return Array.isArray(days)
    ? (days as NutritionDayLog[]).filter(
        (d) => !!d && typeof d.date === 'string' && DATE_RE.test(d.date),
      )
    : [];
};

export const compactDay = (d: NutritionDayLog): NutritionDayLog => {
  const meals = Object.fromEntries(
    Object.entries(d.meals ?? {}).filter(([, v]) => v && v.length),
  ) as NutritionDayLog['meals'];
  const out: NutritionDayLog = { date: d.date };
  if (d.weightKg) out.weightKg = d.weightKg;
  if (d.waterMl) out.waterMl = d.waterMl;
  if (d.exerciseKcal) out.exerciseKcal = d.exerciseKcal;
  if (meals && Object.keys(meals).length) out.meals = meals;
  return out;
};

export const isEmptyDay = (d: NutritionDayLog): boolean =>
  Object.keys(compactDay(d)).length <= 1;

const byOrder = (a: NutritionEntryRecord, b: NutritionEntryRecord): number =>
  a.at - b.at || (a.entry.id < b.entry.id ? -1 : a.entry.id > b.entry.id ? 1 : 0);

/**
 * Monta os dias a partir dos registros. Um registro novo vale mais que o
 * mesmo fato no registro mensal antigo.
 */
export const buildNutritionLogs = (
  records: NutritionRecords,
): Record<string, NutritionDayLog> => {
  const days: Record<string, NutritionDayLog> = {};
  const day = (date: string): NutritionDayLog => (days[date] ??= { date });

  for (const legacyDays of records.legacy.values()) {
    for (const d of legacyDays) {
      const target = day(d.date);
      for (const metric of NUTRITION_METRICS) {
        if (d[metric] !== undefined) target[metric] = d[metric];
      }
      for (const meal of NUTRITION_MEAL_TYPES) {
        const list = (d.meals?.[meal] ?? []).filter(
          (e) => isMealEntry(e) && !records.entries.has(e.id),
        );
        if (list.length) target.meals = { ...target.meals, [meal]: list };
      }
    }
  }

  for (const [date, metrics] of records.metrics) {
    const target = day(date);
    for (const metric of NUTRITION_METRICS) {
      if (metrics[metric] !== undefined) target[metric] = metrics[metric];
    }
  }

  for (const record of [...records.entries.values()].sort(byOrder)) {
    const target = day(record.date);
    const meals = { ...target.meals };
    meals[record.meal] = [...(meals[record.meal] ?? []), record.entry];
    target.meals = meals;
  }

  const out: Record<string, NutritionDayLog> = {};
  for (const [date, d] of Object.entries(days)) {
    if (!isEmptyDay(d)) out[date] = compactDay(d);
  }
  return out;
};

/**
 * Converte um mês antigo em registros novos, só para os fatos que ainda não
 * têm registro próprio. A ordem dos alimentos vira o índice na refeição, para
 * que aparelhos diferentes gerem o mesmo conteúdo.
 */
export const legacyMonthToRecords = (
  days: readonly NutritionDayLog[],
  records: NutritionRecords,
): NutritionRecordChanges => {
  const changes: NutritionRecordChanges = {
    metrics: [],
    upsertEntries: [],
    deleteEntryIds: [],
  };
  for (const d of days) {
    for (const metric of NUTRITION_METRICS) {
      const value = d[metric];
      if (
        isFiniteNumber(value) &&
        value !== 0 &&
        records.metrics.get(d.date)?.[metric] === undefined
      ) {
        changes.metrics.push({ date: d.date, metric, value });
      }
    }
    for (const meal of NUTRITION_MEAL_TYPES) {
      (d.meals?.[meal] ?? []).forEach((entry, index) => {
        if (isMealEntry(entry) && !records.entries.has(entry.id)) {
          changes.upsertEntries.push({ date: d.date, meal, at: index, entry });
        }
      });
    }
  }
  return changes;
};

/**
 * O que gravar para levar o dia de `prev` para `next`. Alimentos novos ganham
 * uma posição entre os vizinhos (`knownAt` guarda a posição de quem já tem).
 */
export const diffDay = (
  date: string,
  prev: NutritionDayLog | undefined,
  next: NutritionDayLog | undefined,
  knownAt: (entryId: string) => number | undefined,
  now: number,
): NutritionRecordChanges => {
  const changes: NutritionRecordChanges = {
    metrics: [],
    upsertEntries: [],
    deleteEntryIds: [],
  };
  for (const metric of NUTRITION_METRICS) {
    const before = prev?.[metric] || undefined;
    const after = next?.[metric] || undefined;
    if (before !== after) changes.metrics.push({ date, metric, value: after });
  }

  const prevEntries = new Map<string, { meal: NutritionMealType; json: string }>();
  for (const meal of NUTRITION_MEAL_TYPES) {
    for (const e of prev?.meals?.[meal] ?? []) {
      prevEntries.set(e.id, { meal, json: JSON.stringify(e) });
    }
  }
  const nextIds = new Set<string>();
  for (const meal of NUTRITION_MEAL_TYPES) {
    const list = next?.meals?.[meal] ?? [];
    const order: (number | undefined)[] = list.map((e) => {
      const p = prevEntries.get(e.id);
      return p && p.meal === meal ? knownAt(e.id) : undefined;
    });
    let stamp = 0;
    list.forEach((entry, i) => {
      nextIds.add(entry.id);
      const before = prevEntries.get(entry.id);
      const unchanged =
        before && before.meal === meal && before.json === JSON.stringify(entry);
      if (unchanged && order[i] !== undefined) return;
      let at = order[i] ?? knownAt(entry.id);
      if (at === undefined) {
        const left = i > 0 ? order[i - 1] : undefined;
        const right = order.slice(i + 1).find((x) => x !== undefined);
        if (left !== undefined && right !== undefined) at = (left + right) / 2;
        else if (left !== undefined) at = Math.max(left + 1, now + stamp++);
        else if (right !== undefined) at = right - 1;
        else at = now + stamp++;
      }
      order[i] = at;
      changes.upsertEntries.push({ date, meal, at, entry });
    });
  }
  for (const id of prevEntries.keys()) {
    if (!nextIds.has(id)) changes.deleteEntryIds.push(id);
  }
  return changes;
};
