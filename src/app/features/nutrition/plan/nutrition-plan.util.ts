import { addDays } from '../nutrition-calc.util';
import {
  NUTRITION_MEAL_TYPES,
  NutritionMealEntry,
  NutritionMealType,
} from '../nutrition.model';
import { NUTRITION_OWNER } from '../nutrition-records.util';

/**
 * O plano de refeições fica em registros próprios, separados do que foi comido:
 *   luc-nutrition:plan:slot:AAAA-MM-DD:<refeição>  {items}  plano de um dia
 *   luc-nutrition:plan:rule:<id>                   repetição (dias da semana)
 *   luc-nutrition:plan:model:<id>                  modelo salvo
 *   luc-nutrition:plan:shop:<domingo>:<item>       comprado: {grams}
 * Um dia mostra, por refeição, o seu próprio registro; sem ele, o da repetição
 * que cobre o dia. Versões antigas do app ignoram esses registros.
 */
export const PLAN_PREFIX = `${NUTRITION_OWNER}:plan:`;
const SLOT_PREFIX = `${PLAN_PREFIX}slot:`;
const RULE_PREFIX = `${PLAN_PREFIX}rule:`;
const MODEL_PREFIX = `${PLAN_PREFIX}model:`;
const SHOP_PREFIX = `${PLAN_PREFIX}shop:`;

export const ALL_WEEKDAYS: readonly number[] = [0, 1, 2, 3, 4, 5, 6];

export type PlanMeals = Record<NutritionMealType, NutritionMealEntry[]>;

export interface PlanRule {
  id: string;
  /** AAAA-MM-DD */
  start: string;
  /** Último dia, inclusive. */
  end?: string;
  /** 0 = domingo. */
  weekdays: number[];
  /** Entre repetições que cobrem o mesmo dia, vale a maior. */
  priority: number;
  meals: PlanMeals;
}

export interface PlanModel {
  id: string;
  name: string;
  meals: PlanMeals;
}

export interface PlanState {
  slots: Map<string, NutritionMealEntry[]>;
  rules: PlanRule[];
  models: PlanModel[];
  /** `<domingo da semana>:<item>` → gramas já compradas. */
  bought: Map<string, number>;
}

export interface PlanWrite {
  id: string;
  /** null apaga o registro. */
  value: object | null;
}

export interface PlanDay {
  meals: PlanMeals;
  rule?: PlanRule;
  hasPlan: boolean;
}

export type PlanScope = 'day' | 'forward';

export const emptyMeals = (): PlanMeals => ({
  breakfast: [],
  lunch: [],
  snack: [],
  dinner: [],
  supper: [],
});

export const hasItems = (meals: PlanMeals): boolean =>
  NUTRITION_MEAL_TYPES.some((m) => meals[m].length > 0);

export const weekdayOf = (date: string): number =>
  new Date(`${date}T00:00:00Z`).getUTCDay();

/** Domingo da semana da data e os seis dias seguintes. */
export const weekOf = (date: string): string[] => {
  const first = addDays(date, -weekdayOf(date));
  return Array.from({ length: 7 }, (_, i) => addDays(first, i));
};

const slotKey = (date: string, meal: NutritionMealType): string => `${date}:${meal}`;

const isItem = (e: unknown): e is NutritionMealEntry => {
  const x = e as Partial<NutritionMealEntry> | null;
  return (
    !!x &&
    typeof x.id === 'string' &&
    typeof x.foodId === 'string' &&
    typeof x.name === 'string' &&
    [x.grams, x.kcal, x.protein, x.fat, x.carbs].every((n) => Number.isFinite(n))
  );
};

const items = (list: unknown): NutritionMealEntry[] =>
  Array.isArray(list) ? list.filter(isItem) : [];

const toMeals = (value: unknown): PlanMeals => {
  const source = (value ?? {}) as Partial<Record<NutritionMealType, unknown>>;
  const meals = emptyMeals();
  for (const meal of NUTRITION_MEAL_TYPES) meals[meal] = items(source[meal]);
  return meals;
};

export const decodePlan = (records: ReadonlyMap<string, unknown>): PlanState => {
  const state: PlanState = {
    slots: new Map(),
    rules: [],
    models: [],
    bought: new Map(),
  };
  for (const [id, raw] of records) {
    if (!raw || typeof raw !== 'object') continue;
    const value = raw as Record<string, unknown>;
    if (id.startsWith(SLOT_PREFIX)) {
      state.slots.set(id.slice(SLOT_PREFIX.length), items(value.items));
    } else if (id.startsWith(RULE_PREFIX)) {
      const { start, end, weekdays, priority } = value;
      if (typeof start !== 'string' || !Array.isArray(weekdays)) continue;
      state.rules.push({
        id: id.slice(RULE_PREFIX.length),
        start,
        end: typeof end === 'string' ? end : undefined,
        weekdays: weekdays.filter((d): d is number => ALL_WEEKDAYS.includes(d)),
        priority: typeof priority === 'number' ? priority : 0,
        meals: toMeals(value.meals),
      });
    } else if (id.startsWith(MODEL_PREFIX) && typeof value.name === 'string') {
      state.models.push({
        id: id.slice(MODEL_PREFIX.length),
        name: value.name,
        meals: toMeals(value.meals),
      });
    } else if (id.startsWith(SHOP_PREFIX) && typeof value.grams === 'number') {
      state.bought.set(id.slice(SHOP_PREFIX.length), value.grams);
    }
  }
  state.models.sort((a, b) => a.name.localeCompare(b.name));
  return state;
};

const byPriority = (a: PlanRule, b: PlanRule): number =>
  b.priority - a.priority || (a.id < b.id ? -1 : 1);

export const ruleFor = (state: PlanState, date: string): PlanRule | undefined => {
  const day = weekdayOf(date);
  return state.rules
    .filter(
      (r) => r.start <= date && (!r.end || date <= r.end) && r.weekdays.includes(day),
    )
    .sort(byPriority)[0];
};

export const planFor = (state: PlanState, date: string): PlanDay => {
  const rule = ruleFor(state, date);
  const meals = emptyMeals();
  for (const meal of NUTRITION_MEAL_TYPES) {
    meals[meal] = state.slots.get(slotKey(date, meal)) ?? rule?.meals[meal] ?? [];
  }
  return { meals, rule, hasPlan: hasItems(meals) };
};

const slotWrite = (
  date: string,
  meal: NutritionMealType,
  value: NutritionMealEntry[] | null,
): PlanWrite => ({
  id: `${SLOT_PREFIX}${slotKey(date, meal)}`,
  value: value && { items: value },
});

const ruleWrite = (rule: PlanRule): PlanWrite => {
  const { id, ...value } = rule;
  return { id: `${RULE_PREFIX}${id}`, value };
};

export const modelWrite = (id: string, model: PlanModel | null): PlanWrite => ({
  id: `${MODEL_PREFIX}${id}`,
  value: model && { name: model.name, meals: model.meals },
});

/** Marca (gramas) ou desmarca (null) um item e apaga marcas de semanas passadas. */
export const boughtWrites = (
  state: PlanState,
  week: string,
  itemKey: string,
  grams: number | null,
  currentWeek: string,
): PlanWrite[] => [
  ...[...state.bought.keys()]
    .filter((key) => key.slice(0, 10) < currentWeek && key.slice(0, 10) !== week)
    .map((key) => ({ id: `${SHOP_PREFIX}${key}`, value: null })),
  { id: `${SHOP_PREFIX}${week}:${itemKey}`, value: grams === null ? null : { grams } },
];

/** Encerra a repetição na véspera de `date`; sem dias anteriores, apaga. */
const endBefore = (rule: PlanRule, date: string): PlanWrite =>
  rule.start >= date
    ? { id: `${RULE_PREFIX}${rule.id}`, value: null }
    : ruleWrite({ ...rule, end: addDays(date, -1) });

/** Tira dias da semana de uma repetição, de `date` em diante. */
const withoutWeekdays = (
  rule: PlanRule,
  date: string,
  weekdays: readonly number[],
  newId: () => string,
): PlanWrite[] => {
  const rest = rule.weekdays.filter((d) => !weekdays.includes(d));
  if (!rest.length) return [endBefore(rule, date)];
  if (rule.start >= date) return [ruleWrite({ ...rule, weekdays: rest })];
  return [
    endBefore(rule, date),
    ruleWrite({ ...rule, id: newId(), start: date, weekdays: rest }),
  ];
};

/** Repetições que ainda valem a partir de `date` em algum destes dias. */
const activeRules = (
  state: PlanState,
  date: string,
  weekdays: readonly number[],
): PlanRule[] =>
  state.rules.filter(
    (r) => (!r.end || r.end >= date) && r.weekdays.some((d) => weekdays.includes(d)),
  );

const dropSlots = (state: PlanState, date: string): PlanWrite[] =>
  NUTRITION_MEAL_TYPES.filter((m) => state.slots.has(slotKey(date, m))).map((m) =>
    slotWrite(date, m, null),
  );

export const setMealWrites = (
  state: PlanState,
  date: string,
  meal: NutritionMealType,
  value: NutritionMealEntry[],
  scope: PlanScope,
  newId: () => string,
): PlanWrite[] => {
  const { rule, meals } = planFor(state, date);
  if (!rule) return [slotWrite(date, meal, value.length ? value : null)];
  if (scope === 'day') return [slotWrite(date, meal, value)];
  return [
    endBefore(rule, date),
    ruleWrite({
      ...rule,
      id: newId(),
      start: date,
      meals: { ...meals, [meal]: value },
    }),
    ...dropSlots(state, date),
  ];
};

/** Substitui o plano de um dia inteiro (usar um modelo). */
export const setDayWrites = (
  state: PlanState,
  date: string,
  meals: PlanMeals,
): PlanWrite[] => {
  const hasRule = !!ruleFor(state, date);
  return NUTRITION_MEAL_TYPES.map((m) =>
    slotWrite(date, m, meals[m].length || hasRule ? meals[m] : null),
  );
};

export interface PlanConflicts {
  /** Dias com plano próprio que a repetição cobriria. */
  dates: string[];
  /** Outras repetições nos mesmos dias da semana. */
  rules: PlanRule[];
}

export const repeatConflicts = (
  state: PlanState,
  date: string,
  weekdays: readonly number[],
): PlanConflicts => {
  const source = ruleFor(state, date);
  const dates = new Set<string>();
  for (const [key, list] of state.slots) {
    const d = key.slice(0, 10);
    if (d > date && list.length && weekdays.includes(weekdayOf(d))) dates.add(d);
  }
  const rules = activeRules(state, date, weekdays).filter(
    (r) => r.id !== source?.id && hasItems(r.meals),
  );
  return { dates: [...dates].sort(), rules };
};

export const repeatWrites = (
  state: PlanState,
  date: string,
  weekdays: number[],
  mode: 'replace' | 'keep',
  newId: () => string,
  now: number,
): PlanWrite[] => {
  const { meals, rule: source } = planFor(state, date);
  const conflicts = repeatConflicts(state, date, weekdays);
  const writes: PlanWrite[] = [];
  const coversDate = weekdays.includes(weekdayOf(date));

  if (source) writes.push(endBefore(source, date));
  if (coversDate) writes.push(...dropSlots(state, date));
  else writes.push(...NUTRITION_MEAL_TYPES.map((m) => slotWrite(date, m, meals[m])));

  let priority = now;
  if (mode === 'replace') {
    for (const key of state.slots.keys()) {
      const d = key.slice(0, 10);
      if (d > date && weekdays.includes(weekdayOf(d))) {
        writes.push({ id: `${SLOT_PREFIX}${key}`, value: null });
      }
    }
  } else if (conflicts.rules.length) {
    priority = Math.min(...conflicts.rules.map((r) => r.priority)) - 1;
  }
  for (const other of state.rules) {
    if (other.id === source?.id || (other.end && other.end < date)) continue;
    // Escondida pela repetição que termina agora: não pode reaparecer.
    const hidden = source && byPriority(source, other) < 0 ? source.weekdays : [];
    const replaced = mode === 'replace' || !hasItems(other.meals) ? weekdays : [];
    const gone = [...hidden, ...replaced];
    if (other.weekdays.some((d) => gone.includes(d))) {
      writes.push(...withoutWeekdays(other, date, gone, newId));
    }
  }

  writes.push(ruleWrite({ id: newId(), start: date, weekdays, priority, meals }));
  return writes;
};

/** Grava dias seguidos a partir de `start`; "keep" pula os que já têm plano. */
export const setDaysWrites = (
  state: PlanState,
  start: string,
  days: readonly PlanMeals[],
  mode: 'replace' | 'keep',
): PlanWrite[] =>
  days
    .map((meals, i) => ({ date: addDays(start, i), meals }))
    .filter(({ date }) => mode === 'replace' || !planFor(state, date).hasPlan)
    .flatMap(({ date, meals }) => setDayWrites(state, date, meals));

/** Para de repetir depois de `date`; o próprio dia continua planejado. */
export const stopRepeatWrites = (
  state: PlanState,
  date: string,
  newId: () => string,
): PlanWrite[] => {
  const { rule, meals } = planFor(state, date);
  if (!rule) return [];
  const hidden = activeRules(state, date, rule.weekdays).filter(
    (r) => r.id !== rule.id && byPriority(rule, r) < 0,
  );
  return [
    endBefore(rule, date),
    ...hidden.flatMap((r) => withoutWeekdays(r, date, rule.weekdays, newId)),
    ...NUTRITION_MEAL_TYPES.map((m) =>
      slotWrite(date, m, meals[m].length ? meals[m] : null),
    ),
  ];
};

/** Id do lançamento no registro: confirmar de novo não duplica nem altera. */
export const loggedPlanId = (
  date: string,
  meal: NutritionMealType,
  itemId: string,
): string => `p-${date}-${meal}-${itemId}`;
