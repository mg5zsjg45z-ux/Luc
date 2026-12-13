import { effect, inject, Injectable, signal, computed } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { Store } from '@ngrx/store';
import { PluginUserPersistenceService } from '../../plugins/plugin-user-persistence.service';
import { selectPluginUserDataFeatureState } from '../../plugins/store/plugin-user-data.reducer';
import { decodeFromPersist } from '../../plugins/util/plugin-data-codec';
import { DateService } from '../../core/date/date.service';
import { Log } from '../../core/log';
import {
  calcEntryValues,
  calcTargets,
  sumDay,
  buildWeightSeries,
} from './nutrition-calc.util';
import {
  DEFAULT_NUTRITION_PROFILE,
  NUTRITION_MEAL_TYPES,
  NutritionDayLog,
  NutritionFood,
  NutritionMealEntry,
  NutritionMealType,
  NutritionProfile,
  NutritionTargets,
  NutritionTotals,
} from './nutrition.model';

/**
 * Os dados da Alimentação ficam no armazenamento sincronizado do Luc (o mesmo
 * dos plugins), então vão junto com o backup e a sincronização do Dropbox sem
 * precisar de um novo formato de dados. Três tipos de registro:
 *   luc-nutrition:profile        perfil e metas
 *   luc-nutrition:foods          alimentos próprios
 *   luc-nutrition:log:AAAA-MM    dias do mês (peso, água, refeições)
 */
const OWNER = 'luc-nutrition';
const PROFILE_ID = `${OWNER}:profile`;
const FOODS_ID = `${OWNER}:foods`;
const LOG_PREFIX = `${OWNER}:log:`;
/** Janela em que uma mudança vinda do estado é tratada como eco da gravação local. */
const OWN_WRITE_ECHO_MS = 6000;

const monthOf = (date: string): string => date.slice(0, 7);
const newId = (): string => crypto.randomUUID();

@Injectable({ providedIn: 'root' })
export class NutritionService {
  private _store = inject(Store);
  private _persistence = inject(PluginUserPersistenceService);
  private _dateService = inject(DateService);

  private _raw = toSignal(this._store.select(selectPluginUserDataFeatureState), {
    initialValue: [],
  });

  private _profile = signal<NutritionProfile | null>(null);
  private _customFoods = signal<NutritionFood[]>([]);
  private _logs = signal<Record<string, NutritionDayLog>>({});

  readonly profile = this._profile.asReadonly();
  readonly customFoods = this._customFoods.asReadonly();
  readonly logs = this._logs.asReadonly();
  private readonly _printDataLoaded = signal(false);
  readonly isPrintDataLoaded = this._printDataLoaded.asReadonly();

  /** Peso registrado mais recente, para exibir e calcular metas. */
  readonly weightSeries = computed(() =>
    buildWeightSeries(
      Object.values(this._logs())
        .filter((d) => !!d.weightKg)
        .map((d) => ({ date: d.date, weight: d.weightKg as number })),
    ),
  );

  private _lastRaw = new Map<string, string>();
  private _lastLocalWrite = new Map<string, number>();
  private _decodeSeq = 0;
  private _writeSequence = 0;
  private _latestWrite = new Map<string, number>();
  private _failedWrites = signal<ReadonlySet<string>>(new Set());
  readonly hasPersistenceError = computed(() => this._failedWrites().size > 0);

  constructor() {
    effect(() => {
      const raw = this._raw();
      void this._syncFromState(raw);
    });
  }

  today(): string {
    return this._dateService.todayStr();
  }

  // ---- leitura -------------------------------------------------------

  getDay(date: string): NutritionDayLog | undefined {
    return this._logs()[date];
  }

  /** Peso do dia ou, se não houver, o último registrado antes dele. */
  weightOnOrBefore(date: string): number | undefined {
    const series = this.weightSeries();
    for (let i = series.length - 1; i >= 0; i--) {
      if (series[i].date <= date) return series[i].weight;
    }
    return series[0]?.weight;
  }

  targetsFor(date: string): NutritionTargets | null {
    const profile = this._profile();
    if (!profile) return null;
    return calcTargets(
      profile,
      this.weightOnOrBefore(date),
      date,
      this._logs()[date]?.exerciseKcal ?? 0,
    );
  }

  totalsFor(date: string): NutritionTotals {
    return sumDay(this._logs()[date]);
  }

  /** Recent food IDs from logged days, newest day and meal first. */
  recentFoodIds(date: string, limit = 8): string[] {
    const ids = new Set<string>();
    const days = Object.keys(this._logs())
      .filter((key) => key <= date)
      .sort()
      .reverse();
    for (const day of days) {
      for (const meal of [...NUTRITION_MEAL_TYPES].reverse()) {
        for (const entry of [...(this._logs()[day].meals?.[meal] ?? [])].reverse()) {
          ids.add(entry.foodId);
          if (ids.size >= limit) return [...ids];
        }
      }
    }
    return [...ids];
  }

  /** Copy a meal snapshot only into an empty destination, in one monthly write. */
  copyMeal(from: string, to: string, meal: NutritionMealType): boolean {
    const source = this.getDay(from)?.meals?.[meal] ?? [];
    if (from === to || !source.length || this.getDay(to)?.meals?.[meal]?.length) {
      return false;
    }
    this._updateDay(to, (day) => ({
      ...day,
      meals: {
        ...day.meals,
        [meal]: source.map((entry) => ({ ...entry, id: newId() })),
      },
    }));
    return true;
  }

  // ---- escrita -------------------------------------------------------

  saveProfile(profile: NutritionProfile): void {
    this._profile.set({ ...DEFAULT_NUTRITION_PROFILE, ...profile });
    this._persist(PROFILE_ID, JSON.stringify(this._profile()));
  }

  setWeight(date: string, weightKg: number | undefined): void {
    if (
      weightKg !== undefined &&
      (!Number.isFinite(weightKg) || weightKg < 20 || weightKg > 400)
    ) {
      return;
    }
    const w = weightKg === undefined ? undefined : Math.round(weightKg * 10) / 10;
    this._updateDay(date, (d) => ({ ...d, weightKg: w }));
  }

  addWater(date: string, deltaMl: number): void {
    if (!Number.isFinite(deltaMl)) return;
    this._updateDay(date, (d) => ({
      ...d,
      waterMl: Math.max(0, (d.waterMl ?? 0) + deltaMl),
    }));
  }

  setExerciseKcal(date: string, kcal: number | undefined): void {
    if (kcal !== undefined && !Number.isFinite(kcal)) return;
    this._updateDay(date, (d) => ({
      ...d,
      exerciseKcal: kcal && kcal > 0 ? Math.round(kcal) : undefined,
    }));
  }

  /** Undo only while the field still has the value written by this action. */
  restoreDayMetric(
    date: string,
    field: 'weightKg' | 'waterMl' | 'exerciseKcal',
    previous: number | undefined,
    expected: number | undefined,
  ): boolean {
    if (previous === expected || this.getDay(date)?.[field] !== expected) return false;
    this._updateDay(date, (day) => ({ ...day, [field]: previous }));
    return true;
  }

  addEntry(
    date: string,
    meal: NutritionMealType,
    food: NutritionFood,
    grams: number,
  ): void {
    if (!Number.isFinite(grams) || grams < 1) return;
    const entry: NutritionMealEntry = {
      id: newId(),
      foodId: food.id,
      name: food.name,
      grams: Math.round(grams * 10) / 10,
      ...calcEntryValues(food, grams),
    };
    this._updateDay(date, (d) => ({
      ...d,
      meals: { ...d.meals, [meal]: [...(d.meals?.[meal] ?? []), entry] },
    }));
  }

  setEntryGrams(
    date: string,
    meal: NutritionMealType,
    entryId: string,
    grams: number,
  ): void {
    if (!Number.isFinite(grams) || grams < 1) return;
    this._updateDay(date, (d) => ({
      ...d,
      meals: {
        ...d.meals,
        [meal]: (d.meals?.[meal] ?? []).map((e) => {
          if (e.id !== entryId) return e;
          const k = grams / e.grams;
          const r1 = (n: number): number => Math.round(n * 10) / 10;
          return {
            ...e,
            grams: r1(grams),
            kcal: Math.round(e.kcal * k),
            protein: r1(e.protein * k),
            fat: r1(e.fat * k),
            carbs: r1(e.carbs * k),
            fiber: e.fiber === undefined ? undefined : r1(e.fiber * k),
          };
        }),
      },
    }));
  }

  removeEntry(date: string, meal: NutritionMealType, entryId: string): void {
    this._updateDay(date, (d) => ({
      ...d,
      meals: {
        ...d.meals,
        [meal]: (d.meals?.[meal] ?? []).filter((e) => e.id !== entryId),
      },
    }));
  }

  /** Desfaz uma remoção: devolve o alimento à posição em que estava. */
  restoreEntry(
    date: string,
    meal: NutritionMealType,
    entry: NutritionMealEntry,
    index: number,
  ): void {
    this._updateDay(date, (d) => {
      const list = [...(d.meals?.[meal] ?? [])];
      if (list.some((e) => e.id === entry.id)) return d;
      list.splice(Math.min(index, list.length), 0, entry);
      return { ...d, meals: { ...d.meals, [meal]: list } };
    });
  }

  addCustomFood(
    food: Omit<NutritionFood, 'id' | 'isCustom' | 'measures'>,
  ): NutritionFood {
    const created: NutritionFood = {
      ...food,
      id: `c${newId()}`,
      isCustom: true,
      measures: [],
    };
    this._customFoods.set([...this._customFoods(), created]);
    this._persist(FOODS_ID, JSON.stringify(this._customFoods()));
    return created;
  }

  removeCustomFood(id: string): void {
    this._customFoods.set(this._customFoods().filter((f) => f.id !== id));
    this._persist(FOODS_ID, JSON.stringify(this._customFoods()));
  }

  // ---- interno -------------------------------------------------------

  private _updateDay(date: string, fn: (d: NutritionDayLog) => NutritionDayLog): void {
    const next = fn(this._logs()[date] ?? { date });
    const logs = { ...this._logs() };
    if (this._isEmptyDay(next)) delete logs[date];
    else logs[date] = this._compactDay(next);
    this._logs.set(logs);
    this._persistMonth(monthOf(date));
  }

  private _compactDay(d: NutritionDayLog): NutritionDayLog {
    const meals = Object.fromEntries(
      Object.entries(d.meals ?? {}).filter(([, v]) => v && v.length),
    ) as NutritionDayLog['meals'];
    const out: NutritionDayLog = { date: d.date };
    if (d.weightKg) out.weightKg = d.weightKg;
    if (d.waterMl) out.waterMl = d.waterMl;
    if (d.exerciseKcal) out.exerciseKcal = d.exerciseKcal;
    if (meals && Object.keys(meals).length) out.meals = meals;
    return out;
  }

  private _isEmptyDay(d: NutritionDayLog): boolean {
    const c = this._compactDay(d);
    return Object.keys(c).length <= 1;
  }

  private _persistMonth(month: string): void {
    const days = Object.values(this._logs())
      .filter((d) => monthOf(d.date) === month)
      .sort((a, b) => a.date.localeCompare(b.date));
    this._persist(`${LOG_PREFIX}${month}`, JSON.stringify({ days }));
  }

  private _persist(id: string, json: string): void {
    const sequence = ++this._writeSequence;
    this._latestWrite.set(id, sequence);
    this._lastLocalWrite.set(id, Date.now());
    const onFailure = (err: unknown): void => {
      Log.err('NutritionService: could not persist', {
        id,
        errName: (err as Error)?.name,
      });
      if (this._latestWrite.get(id) !== sequence) return;
      this._failedWrites.update((failed) => new Set([...failed, id]));
    };
    try {
      void this._persistence.persistPluginUserData(id, json).then(
        () => {
          if (this._latestWrite.get(id) !== sequence) return;
          this._failedWrites.update((failed) => {
            if (!failed.has(id)) return failed;
            const next = new Set(failed);
            next.delete(id);
            return next;
          });
        },
        onFailure,
      );
    } catch (err) {
      onFailure(err);
    }
  }

  private async _syncFromState(
    raw: ReadonlyArray<{ id: string; data: string }>,
  ): Promise<void> {
    const seq = ++this._decodeSeq;
    this._printDataLoaded.set(false);
    const mine = raw.filter((r) => r.id.startsWith(`${OWNER}:`));
    const seenIds = new Set(mine.map((r) => r.id));

    for (const item of mine) {
      if (this._lastRaw.get(item.id) === item.data) continue;
      this._lastRaw.set(item.id, item.data);
      const wroteLocally =
        Date.now() - (this._lastLocalWrite.get(item.id) ?? 0) < OWN_WRITE_ECHO_MS;
      if (wroteLocally) continue;
      try {
        const json = JSON.parse(await decodeFromPersist(item.data));
        if (seq !== this._decodeSeq) {
          // Chegou estado mais novo enquanto decodificava; força nova leitura deste item.
          this._lastRaw.delete(item.id);
          continue;
        }
        this._applyRemote(item.id, json);
      } catch (err) {
        Log.err('NutritionService: could not read stored data', {
          id: item.id,
          errName: (err as Error)?.name,
        });
      }
    }

    // Registro apagado em outro aparelho.
    for (const id of [...this._lastRaw.keys()]) {
      if (!seenIds.has(id) && !this._lastLocalWrite.has(id)) {
        this._lastRaw.delete(id);
        this._applyRemote(id, null);
      }
    }
    if (seq === this._decodeSeq) this._printDataLoaded.set(true);
  }

  private _applyRemote(id: string, json: unknown): void {
    if (id === PROFILE_ID) {
      this._profile.set(
        json ? { ...DEFAULT_NUTRITION_PROFILE, ...(json as object) } : null,
      );
    } else if (id === FOODS_ID) {
      this._customFoods.set(Array.isArray(json) ? (json as NutritionFood[]) : []);
    } else if (id.startsWith(LOG_PREFIX)) {
      const month = id.slice(LOG_PREFIX.length);
      const logs = Object.fromEntries(
        Object.entries(this._logs()).filter(([date]) => monthOf(date) !== month),
      );
      const days = (json as { days?: NutritionDayLog[] } | null)?.days ?? [];
      for (const d of days) logs[d.date] = d;
      this._logs.set(logs);
    }
  }
}
