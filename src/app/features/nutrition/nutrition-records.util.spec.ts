import {
  buildNutritionLogs,
  diffDay,
  NutritionRecords,
  parseNutritionRecordId,
} from './nutrition-records.util';
import { NutritionDayLog, NutritionMealEntry } from './nutrition.model';

const entry = (id: string): NutritionMealEntry => ({
  id,
  foodId: 'f1',
  name: 'Arroz',
  grams: 100,
  kcal: 128,
  protein: 2.5,
  fat: 0.2,
  carbs: 28,
});

const empty = (): NutritionRecords => ({
  legacy: new Map(),
  metrics: new Map(),
  entries: new Map(),
  deletedEntries: new Map(),
});

describe('nutrition-records.util', () => {
  it('reconhece os ids dos registros', () => {
    expect(parseNutritionRecordId('luc-nutrition:log:2026-12')).toEqual({
      kind: 'legacy',
      month: '2026-12',
    });
    expect(parseNutritionRecordId('luc-nutrition:day:2026-12-01:waterMl')).toEqual({
      kind: 'metric',
      date: '2026-12-01',
      metric: 'waterMl',
    });
    expect(parseNutritionRecordId('luc-nutrition:meal:abc')).toEqual({
      kind: 'entry',
      entryId: 'abc',
    });
    expect(parseNutritionRecordId('luc-nutrition:day:2026-12-01:outro')).toBeNull();
    expect(parseNutritionRecordId('luc-nutrition:profile')).toBeNull();
  });

  it('registro novo vale mais que o mesmo fato no mês antigo', () => {
    const records = empty();
    records.legacy.set('2026-12', [
      { date: '2026-12-01', weightKg: 80, meals: { lunch: [entry('a'), entry('b')] } },
    ]);
    records.metrics.set('2026-12-01', { weightKg: 79, waterMl: 250 });
    records.entries.set('b', {
      date: '2026-12-01',
      meal: 'lunch',
      at: 5,
      entry: { ...entry('b'), grams: 50 },
    });
    const day = buildNutritionLogs(records)['2026-12-01'];
    expect(day.weightKg).toBe(79);
    expect(day.waterMl).toBe(250);
    expect(day.meals!.lunch!.map((e) => [e.id, e.grams])).toEqual([
      ['a', 100],
      ['b', 50],
    ]);
  });

  it('remoção registrada esconde o fato do mês antigo', () => {
    const records = empty();
    records.legacy.set('2026-12', [
      {
        date: '2026-12-01',
        weightKg: 80,
        waterMl: 500,
        meals: { lunch: [entry('a'), entry('b'), entry('c')] },
      },
    ]);
    records.metrics.set('2026-12-01', { weightKg: null });
    records.deletedEntries.set('b', { date: '2026-12-01', meal: 'lunch', at: 1 });
    records.entries.set('c', {
      date: '2026-12-01',
      meal: 'lunch',
      at: 2,
      entry: { ...entry('c'), grams: 10 },
    });
    records.entries.set('d', {
      date: '2026-12-01',
      meal: 'lunch',
      at: 1000,
      entry: entry('d'),
    });
    const day = buildNutritionLogs(records)['2026-12-01'];
    expect(day.weightKg).toBeUndefined();
    expect(day.waterMl).toBe(500);
    expect(day.meals!.lunch!.map((e) => [e.id, e.grams])).toEqual([
      ['a', 100],
      ['c', 10],
      ['d', 100],
    ]);
  });

  it('grava só o que mudou no dia e posiciona alimento novo entre vizinhos', () => {
    const at: Record<string, number> = { a: 10, c: 20 };
    const prev: NutritionDayLog = {
      date: '2026-12-01',
      waterMl: 250,
      meals: { lunch: [entry('a'), entry('c')] },
    };
    const next: NutritionDayLog = {
      date: '2026-12-01',
      waterMl: 500,
      meals: { lunch: [entry('a'), entry('b'), entry('c')] },
    };
    const changes = diffDay('2026-12-01', prev, next, (id) => at[id], 1000);
    expect(changes.metrics).toEqual([
      { date: '2026-12-01', metric: 'waterMl', value: 500 },
    ]);
    expect(changes.upsertEntries.map((r) => [r.entry.id, r.at])).toEqual([['b', 15]]);
    expect(changes.deleteEntries).toEqual([]);

    const removed = diffDay('2026-12-01', next, undefined, (id) => at[id], 1000);
    expect(removed.metrics).toEqual([
      { date: '2026-12-01', metric: 'waterMl', value: undefined },
    ]);
    expect(removed.deleteEntries.map((d) => d.id)).toEqual(['a', 'b', 'c']);
  });
});
