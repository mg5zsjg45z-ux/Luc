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
  scaleEntry,
  sumDay,
  buildWeightSeries,
} from './nutrition-calc.util';
import {
  buildNutritionLogs,
  compactDay,
  decodeEntryRecord,
  decodeLegacyMonth,
  decodeMetric,
  diffDay,
  encodeEntryRecord,
  encodeEntryTombstone,
  encodeMetric,
  entryRecordId,
  isEmptyDay,
  legacyDayOf,
  legacyEntryIndex,
  metricRecordId,
  NUTRITION_OWNER,
  NutritionRecordChanges,
  NutritionRecords,
  parseNutritionRecordId,
} from './nutrition-records.util';
import { PLAN_PREFIX } from './plan/nutrition-plan.util';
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
 * precisar de um novo formato de dados:
 *   luc-nutrition:profile        perfil e metas
 *   luc-nutrition:foods          alimentos próprios antigos (somente leitura)
 *   luc-nutrition:food:…         um registro por alimento próprio ou remoção
 *   luc-nutrition:day:… / meal:… peso, água, exercício e alimentos de cada dia,
 *                                um registro por fato (ver nutrition-records.util)
 *   luc-nutrition:log:AAAA-MM    formato antigo, um registro por mês, só lido
 *                                (base do mês; os registros por fato valem mais)
 */
const OWNER = NUTRITION_OWNER;
const PROFILE_ID = `${OWNER}:profile`;
const FOODS_ID = `${OWNER}:foods`;
const FOOD_PREFIX = `${OWNER}:food:`;
/** Janela em que o estado ainda pode trazer valores antigos de uma gravação local. */
const OWN_WRITE_ECHO_MS = 6000;
/** Quantas gravações recentes por registro são reconhecidas como eco local. */
const OWN_WRITE_MEMORY = 20;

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
  private _legacyFoods: NutritionFood[] = [];
  private _foodRecords = new Map<string, NutritionFood | null>();
  private _logs = signal<Record<string, NutritionDayLog>>({});
  private _planRecords = signal<ReadonlyMap<string, unknown>>(new Map());

  readonly profile = this._profile.asReadonly();
  readonly customFoods = this._customFoods.asReadonly();
  readonly logs = this._logs.asReadonly();
  /** Registros do plano de refeições (ver plan/nutrition-plan.util). */
  readonly planRecords = this._planRecords.asReadonly();

  /** Peso registrado mais recente, para exibir e calcular metas. */
  readonly weightSeries = computed(() =>
    buildWeightSeries(
      Object.values(this._logs())
        .filter((d) => !!d.weightKg)
        .map((d) => ({ date: d.date, weight: d.weightKg as number })),
    ),
  );

  private _records: NutritionRecords = {
    legacy: new Map(),
    metrics: new Map(),
    entries: new Map(),
    deletedEntries: new Map(),
  };
  /** Posição de alimentos removidos aqui, para o desfazer voltar ao mesmo lugar. */
  private _removedAt = new Map<string, number>();
  private _lastRaw = new Map<string, string>();
  private _lastLocalWrite = new Map<string, number>();
  /** Últimos valores gravados aqui por registro: reconhecer o próprio eco. */
  private _ownWrites = new Map<string, string[]>();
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

  /** Copy a meal snapshot only into an empty destination, with new entry ids. */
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
        [meal]: (d.meals?.[meal] ?? []).map((e) =>
          e.id === entryId ? scaleEntry(e, grams) : e,
        ),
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
    this._foodRecords.set(created.id, created);
    this._rebuildCustomFoods();
    this._persist(`${FOOD_PREFIX}${created.id}`, JSON.stringify(created));
    return created;
  }

  removeCustomFood(id: string): void {
    if (!this._customFoods().some((f) => f.id === id)) return;
    // Keep a tombstone even if the legacy list has not been loaded yet.
    this._foodRecords.set(id, null);
    this._rebuildCustomFoods();
    this._persist(`${FOOD_PREFIX}${id}`, JSON.stringify({ deleted: true }));
  }

  /** Lança alimentos com id próprio; um id já lançado no dia é ignorado. */
  appendEntries(
    date: string,
    meal: NutritionMealType,
    entries: NutritionMealEntry[],
  ): void {
    this._updateDay(date, (d) => {
      const logged = new Set(
        Object.values(d.meals ?? {})
          .flat()
          .map((e) => e.id),
      );
      const added = entries.filter((e) => !logged.has(e.id));
      return {
        ...d,
        meals: { ...d.meals, [meal]: [...(d.meals?.[meal] ?? []), ...added] },
      };
    });
  }

  writePlanRecord(id: string, value: object | null): void {
    if (!id.startsWith(PLAN_PREFIX)) return;
    this._setPlanRecord(id, value);
    if (value === null) this._remove(id);
    else this._persist(id, JSON.stringify(value));
  }

  // ---- interno -------------------------------------------------------

  private _setPlanRecord(id: string, value: unknown): void {
    this._planRecords.update((records) => {
      const next = new Map(records);
      if (value === null) next.delete(id);
      else next.set(id, value);
      return next;
    });
  }

  private _updateDay(date: string, fn: (d: NutritionDayLog) => NutritionDayLog): void {
    const prev = this._logs()[date];
    const result = fn(prev ?? { date });
    const next = isEmptyDay(result) ? undefined : compactDay(result);
    const legacyDay = legacyDayOf(this._records, date);
    const changes = diffDay(
      date,
      prev,
      next,
      (id, meal) =>
        this._records.entries.get(id)?.at ??
        legacyEntryIndex(legacyDay, meal, id) ??
        this._removedAt.get(id),
      Date.now(),
    );
    this._applyLocalChanges(date, changes);
    this._rebuildLogs();
  }

  /**
   * Grava só os fatos que mudaram. Apagar algo que existe no mês antigo grava
   * uma remoção em vez de apagar o registro, para a base não reaparecer.
   */
  private _applyLocalChanges(date: string, changes: NutritionRecordChanges): void {
    const legacyDay = legacyDayOf(this._records, date);
    for (const { metric, value } of changes.metrics) {
      const metrics = { ...this._records.metrics.get(date) };
      const id = metricRecordId(date, metric);
      if (value !== undefined) {
        metrics[metric] = value;
        this._persist(id, encodeMetric(value));
      } else if (legacyDay?.[metric]) {
        metrics[metric] = null;
        this._persist(id, encodeMetric(null));
      } else {
        delete metrics[metric];
        this._remove(id);
      }
      if (Object.keys(metrics).length) this._records.metrics.set(date, metrics);
      else this._records.metrics.delete(date);
    }
    for (const record of changes.upsertEntries) {
      this._records.entries.set(record.entry.id, record);
      this._records.deletedEntries.delete(record.entry.id);
      this._removedAt.delete(record.entry.id);
      this._persist(entryRecordId(record.entry.id), encodeEntryRecord(record));
    }
    for (const { id, meal } of changes.deleteEntries) {
      const legacyIndex = legacyEntryIndex(legacyDay, meal, id);
      const at = this._records.entries.get(id)?.at ?? legacyIndex;
      if (at !== undefined) this._removedAt.set(id, at);
      this._records.entries.delete(id);
      if (legacyIndex !== undefined) {
        const tombstone = { date, meal, at: legacyIndex };
        this._records.deletedEntries.set(id, tombstone);
        this._persist(entryRecordId(id), encodeEntryTombstone(tombstone));
      } else {
        this._remove(entryRecordId(id));
      }
    }
  }

  private _rebuildCustomFoods(): void {
    const foods = new Map(this._legacyFoods.map((food) => [food.id, food]));
    for (const [id, food] of this._foodRecords) {
      if (food === null) foods.delete(id);
      else foods.set(id, food);
    }
    this._customFoods.set([...foods.values()]);
  }

  private _rebuildLogs(): void {
    this._logs.set(buildNutritionLogs(this._records));
  }

  private _rememberOwnWrite(id: string, json: string): void {
    const recent = [...(this._ownWrites.get(id) ?? []), json];
    this._ownWrites.set(id, recent.slice(-OWN_WRITE_MEMORY));
    this._lastLocalWrite.set(id, Date.now());
  }

  /**
   * A última gravação local é sempre eco. Uma gravação local anterior só é
   * eco logo depois de feita: mais tarde, o mesmo valor vindo do estado é
   * outro aparelho que venceu e voltou o registro para ele.
   */
  private _isOwnEcho(id: string, text: string): boolean {
    const recent = this._ownWrites.get(id);
    if (!recent?.length) return false;
    if (recent[recent.length - 1] === text) return true;
    const isFresh = Date.now() - (this._lastLocalWrite.get(id) ?? 0) < OWN_WRITE_ECHO_MS;
    return isFresh && recent.includes(text);
  }

  private _remove(id: string): void {
    const sequence = ++this._writeSequence;
    this._latestWrite.set(id, sequence);
    this._ownWrites.delete(id);
    this._lastLocalWrite.set(id, Date.now());
    const done = (ok: boolean, err?: unknown): void => {
      if (!ok) {
        Log.err('NutritionService: could not remove', {
          id,
          errName: (err as Error)?.name,
        });
      }
      this._markWriteResult(id, sequence, ok);
    };
    try {
      void this._persistence.removePluginUserData(id).then(
        () => done(true),
        (err: unknown) => done(false, err),
      );
    } catch (err) {
      done(false, err);
    }
  }

  private _markWriteResult(id: string, sequence: number, ok: boolean): void {
    if (this._latestWrite.get(id) !== sequence) return;
    this._failedWrites.update((failed) => {
      if (ok === !failed.has(id)) return failed;
      const next = new Set(failed);
      if (ok) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  private _persist(id: string, json: string): void {
    const sequence = ++this._writeSequence;
    this._latestWrite.set(id, sequence);
    this._rememberOwnWrite(id, json);
    const onFailure = (err: unknown): void => {
      Log.err('NutritionService: could not persist', {
        id,
        errName: (err as Error)?.name,
      });
      this._markWriteResult(id, sequence, false);
    };
    try {
      void this._persistence
        .persistPluginUserData(id, json)
        .then(() => this._markWriteResult(id, sequence, true), onFailure);
    } catch (err) {
      onFailure(err);
    }
  }

  private async _syncFromState(
    raw: ReadonlyArray<{ id: string; data: string }>,
  ): Promise<void> {
    const seq = ++this._decodeSeq;
    const mine = raw.filter((r) => r.id.startsWith(`${OWNER}:`));
    const seenIds = new Set(mine.map((r) => r.id));
    let logsChanged = false;

    for (const item of mine) {
      if (this._lastRaw.get(item.id) === item.data) continue;
      this._lastRaw.set(item.id, item.data);
      try {
        const text = await decodeFromPersist(item.data);
        // Uma leitura mais nova já marcou outro valor deste registro; ela aplica.
        if (this._lastRaw.get(item.id) !== item.data) continue;
        // Eco de uma gravação feita aqui: o valor local já está aplicado (e
        // pode haver um mais novo a caminho).
        if (this._isOwnEcho(item.id, text)) continue;
        // Valor de outro aparelho: daqui em diante, voltar a um valor que este
        // aparelho já gravou também é mudança remota.
        this._ownWrites.delete(item.id);
        logsChanged = this._applyRemote(item.id, JSON.parse(text)) || logsChanged;
      } catch (err) {
        Log.err('NutritionService: could not read stored data', {
          id: item.id,
          errName: (err as Error)?.name,
        });
      }
    }
    if (seq !== this._decodeSeq) {
      // A leitura mais nova cuida das remoções; o que foi aplicado aqui entra já.
      if (logsChanged) this._rebuildLogs();
      return;
    }

    // Registro apagado em outro aparelho. Uma gravação local recente ainda pode
    // estar a caminho do estado; nesse caso ela vale.
    for (const id of [...this._lastRaw.keys()]) {
      if (seenIds.has(id)) continue;
      this._lastRaw.delete(id);
      const recentLocal =
        Date.now() - (this._lastLocalWrite.get(id) ?? 0) < OWN_WRITE_ECHO_MS;
      if (recentLocal && this._ownWrites.has(id)) continue;
      this._ownWrites.delete(id);
      logsChanged = this._applyRemote(id, null) || logsChanged;
    }
    if (logsChanged) this._rebuildLogs();
  }

  /** Aplica um registro vindo do estado. Devolve true se os dias mudaram. */
  private _applyRemote(id: string, json: unknown): boolean {
    if (id === PROFILE_ID) {
      this._profile.set(
        json ? { ...DEFAULT_NUTRITION_PROFILE, ...(json as object) } : null,
      );
      return false;
    }
    if (id === FOODS_ID) {
      this._legacyFoods = Array.isArray(json)
        ? (json as NutritionFood[]).filter((food) => food && typeof food.id === 'string')
        : [];
      this._rebuildCustomFoods();
      return false;
    }
    if (id.startsWith(FOOD_PREFIX)) {
      const foodId = id.slice(FOOD_PREFIX.length);
      if (!foodId) return false;
      if (json === null) {
        this._foodRecords.delete(foodId);
      } else if (typeof json === 'object') {
        if ('deleted' in json && json.deleted === true) {
          this._foodRecords.set(foodId, null);
        } else if (
          'id' in json &&
          json.id === foodId &&
          'name' in json &&
          typeof json.name === 'string'
        ) {
          this._foodRecords.set(foodId, json as NutritionFood);
        }
      }
      this._rebuildCustomFoods();
      return false;
    }
    if (id.startsWith(PLAN_PREFIX)) {
      this._setPlanRecord(id, json);
      return false;
    }
    const parsed = parseNutritionRecordId(id);
    if (!parsed) return false;
    if (parsed.kind === 'legacy') {
      const days = json === null ? [] : decodeLegacyMonth(json);
      if (days.length) this._records.legacy.set(parsed.month, days);
      else this._records.legacy.delete(parsed.month);
    } else if (parsed.kind === 'metric') {
      const metrics = { ...this._records.metrics.get(parsed.date) };
      const value = json === null ? undefined : decodeMetric(json);
      if (value === undefined) delete metrics[parsed.metric];
      else metrics[parsed.metric] = value;
      if (Object.keys(metrics).length) this._records.metrics.set(parsed.date, metrics);
      else this._records.metrics.delete(parsed.date);
    } else {
      const decoded = json === null ? undefined : decodeEntryRecord(parsed.entryId, json);
      this._records.entries.delete(parsed.entryId);
      this._records.deletedEntries.delete(parsed.entryId);
      if (decoded?.kind === 'entry') {
        this._records.entries.set(parsed.entryId, decoded.record);
      } else if (decoded?.kind === 'deleted') {
        this._records.deletedEntries.set(parsed.entryId, decoded.tombstone);
      }
    }
    return true;
  }
}
