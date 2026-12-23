/* eslint-disable no-mixed-operators -- fórmulas numéricas; o Prettier remove parênteses redundantes */
import { TestBed } from '@angular/core/testing';
import { provideMockStore, MockStore } from '@ngrx/store/testing';
import { NutritionService } from './nutrition.service';
import { NutritionFoodsService, normalizeFoodSearch } from './nutrition-foods.service';
import { PluginUserPersistenceService } from '../../plugins/plugin-user-persistence.service';
import { selectPluginUserDataFeatureState } from '../../plugins/store/plugin-user-data.reducer';
import { TACO_ROWS } from './nutrition-foods.data';

describe('NutritionService', () => {
  let service: NutritionService;
  let foods: NutritionFoodsService;
  let persist: jasmine.Spy;
  let remove: jasmine.Spy;
  let pending: jasmine.Spy;
  let store: MockStore;

  /** Coloca registros no estado (como a sincronização faria) e espera a leitura. */
  const setStored = async (items: { id: string; data: string }[]): Promise<void> => {
    store.overrideSelector(selectPluginUserDataFeatureState, items);
    store.refreshState();
    TestBed.tick();
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r));
  };

  beforeEach(() => {
    persist = jasmine.createSpy('persist').and.resolveTo();
    remove = jasmine.createSpy('remove').and.resolveTo();
    pending = jasmine.createSpy('pending').and.returnValue(false);
    TestBed.configureTestingModule({
      providers: [
        provideMockStore({
          selectors: [{ selector: selectPluginUserDataFeatureState, value: [] }],
        }),
        {
          provide: PluginUserPersistenceService,
          useValue: {
            persistPluginUserData: persist,
            removePluginUserData: remove,
            hasPendingWrite: pending,
          },
        },
      ],
    });
    store = TestBed.inject(MockStore);
    service = TestBed.inject(NutritionService);
    foods = TestBed.inject(NutritionFoodsService);
  });

  it('mantém o dado visível e sinaliza erro síncrono de persistência', () => {
    persist.and.throwError('size limit');
    expect(() => service.setWeight('2026-12-01', 80)).not.toThrow();
    expect(service.getDay('2026-12-01')?.weightKg).toBe(80);
    expect(service.hasPersistenceError()).toBeTrue();
  });

  it('sinaliza rejeição assíncrona sem apagar alimento próprio', async () => {
    persist.and.rejectWith(new Error('write failed'));
    const food = service.addCustomFood({
      name: 'Teste',
      kcal: 100,
      protein: 1,
      carbs: 20,
      fat: 1,
      fiber: 0,
    });
    await Promise.resolve();
    expect(service.customFoods().some((item) => item.id === food.id)).toBeTrue();
    expect(service.hasPersistenceError()).toBeTrue();
  });

  it('gera UUIDs distintos e mantém as chaves de persistência', () => {
    const rice = foods.search('arroz tipo 1 cozido')[0];
    const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    service.addEntry('2026-12-01', 'lunch', rice, 100);
    service.addEntry('2026-12-01', 'lunch', rice, 100);
    const entries = service.getDay('2026-12-01')!.meals!.lunch!;
    expect(entries.length).toBe(2);
    expect(entries.every((entry) => uuid.test(entry.id))).toBeTrue();
    expect(entries[0].id).not.toBe(entries[1].id);
    expect(persist.calls.mostRecent().args[0]).toBe(
      `luc-nutrition:meal:${entries[1].id}`,
    );
    const custom = service.addCustomFood({
      name: 'Teste',
      kcal: 100,
      protein: 1,
      carbs: 20,
      fat: 1,
      fiber: 0,
    });
    expect(custom.id.startsWith('c')).toBeTrue();
    expect(uuid.test(custom.id.slice(1))).toBeTrue();
    expect(persist.calls.mostRecent().args[0]).toBe(`luc-nutrition:food:${custom.id}`);
  });

  it('preserva o peso registrado diante de valores inválidos', () => {
    service.setWeight('2026-12-01', 75.5);
    for (const invalid of [NaN, Infinity, 0, 19, 401]) {
      service.setWeight('2026-12-01', invalid);
    }
    expect(service.getDay('2026-12-01')?.weightKg).toBe(75.5);
    expect(persist.calls.count()).toBe(1);
  });

  it('não grava quantidades não finitas ou menores que um grama', () => {
    const rice = foods.search('arroz tipo 1 cozido')[0];
    service.addEntry('2026-12-01', 'lunch', rice, Infinity);
    service.addEntry('2026-12-01', 'lunch', rice, 0.1);
    expect(service.getDay('2026-12-01')).toBeUndefined();
    service.addEntry('2026-12-01', 'lunch', rice, 100);
    const entry = service.getDay('2026-12-01')!.meals!.lunch![0];
    service.setEntryGrams('2026-12-01', 'lunch', entry.id, Infinity);
    expect(service.getDay('2026-12-01')!.meals!.lunch![0].grams).toBe(100);
    expect(persist.calls.count()).toBe(1);
  });

  it('copia refeição com novos IDs, sem sobrescrever nem duplicar', () => {
    const rice = foods.search('arroz tipo 1 cozido')[0];
    service.addEntry('2026-11-30', 'lunch', rice, 150);
    const original = service.getDay('2026-11-30')!.meals!.lunch![0];
    const before = persist.calls.count();
    expect(service.copyMeal('2026-11-30', '2026-12-01', 'lunch')).toBeTrue();
    const copied = service.getDay('2026-12-01')!.meals!.lunch![0];
    expect(copied.id).not.toBe(original.id);
    expect({ ...copied, id: original.id }).toEqual(original);
    expect(service.copyMeal('2026-11-30', '2026-12-01', 'lunch')).toBeFalse();
    expect(persist.calls.count()).toBe(before + 1);
    expect(persist.calls.mostRecent().args[0]).toBe(`luc-nutrition:meal:${copied.id}`);
  });

  it('lista alimentos recentes sem duplicatas nem registros futuros', () => {
    const rice = foods.search('arroz tipo 1 cozido')[0];
    const egg = foods.search('ovo galinha inteiro cozido')[0];
    service.addEntry('2026-11-30', 'lunch', rice, 100);
    service.addEntry('2026-12-01', 'breakfast', egg, 100);
    service.addEntry('2026-12-01', 'dinner', egg, 100);
    expect(service.recentFoodIds('2026-11-30')).toEqual([rice.id]);
    expect(service.recentFoodIds('2026-12-01')).toEqual([egg.id, rice.id]);
  });

  it('desfaz peso, água e exercício sem alterar os outros campos do dia', () => {
    const date = '2026-12-01';
    service.setWeight(date, 80);
    service.addWater(date, 500);
    service.setExerciseKcal(date, 150);
    expect(service.restoreDayMetric(date, 'waterMl', undefined, 500)).toBeTrue();
    expect(service.getDay(date)).toEqual({ date, weightKg: 80, exerciseKcal: 150 });
    expect(service.restoreDayMetric(date, 'weightKg', 79, 80)).toBeTrue();
    expect(service.restoreDayMetric(date, 'exerciseKcal', undefined, 150)).toBeTrue();
    expect(service.getDay(date)).toEqual({ date, weightKg: 79 });
  });

  it('não desfaz uma métrica que já recebeu um valor diferente', () => {
    const date = '2026-12-01';
    service.addWater(date, 250);
    service.addWater(date, 500);
    const count = persist.calls.count();
    expect(service.restoreDayMetric(date, 'waterMl', undefined, 250)).toBeFalse();
    expect(service.getDay(date)?.waterMl).toBe(750);
    expect(persist.calls.count()).toBe(count);
  });

  it('registra refeição, soma o dia e grava no mês certo', () => {
    const rice = foods.search('arroz tipo 1 cozido')[0];
    service.addEntry('2026-12-01', 'lunch', rice, 150);
    const day = service.getDay('2026-12-01')!;
    expect(day.meals!.lunch!.length).toBe(1);
    expect(service.totalsFor('2026-12-01').kcal).toBe(Math.round(rice.kcal * 1.5));
    const [id, json] = persist.calls.mostRecent().args;
    expect(id).toBe(`luc-nutrition:meal:${day.meals!.lunch![0].id}`);
    expect(JSON.parse(json)).toEqual(
      jasmine.objectContaining({ date: '2026-12-01', meal: 'lunch' }),
    );
  });

  it('remove o dia do registro quando fica vazio', () => {
    service.setWeight('2026-12-01', 80);
    expect(service.getDay('2026-12-01')?.weightKg).toBe(80);
    service.setWeight('2026-12-01', undefined);
    expect(service.getDay('2026-12-01')).toBeUndefined();
    expect(remove).toHaveBeenCalledWith('luc-nutrition:day:2026-12-01:weightKg');
  });

  describe('sincronização de alimentos próprios', () => {
    const food = {
      name: 'Base',
      kcal: 100,
      protein: 1,
      carbs: 20,
      fat: 1,
      fiber: 0,
    };
    const legacy = { ...food, id: 'c-antigo', isCustom: true, measures: [] };
    const legacyItem = {
      id: 'luc-nutrition:foods',
      data: JSON.stringify([legacy]),
    };

    it('junta alimentos antigos, locais e remotos sem regravar a lista antiga', async () => {
      await setStored([legacyItem]);
      const local = service.addCustomFood({ ...food, name: 'Local' });
      const remote = { ...legacy, id: 'c-remoto', name: 'Remoto' };
      const localItem = {
        id: `luc-nutrition:food:${local.id}`,
        data: JSON.stringify(local),
      };
      await setStored([
        legacyItem,
        localItem,
        { id: 'luc-nutrition:food:c-remoto', data: JSON.stringify(remote) },
      ]);
      expect(
        service
          .customFoods()
          .map((f) => f.name)
          .sort(),
      ).toEqual(['Base', 'Local', 'Remoto']);
      expect(persist.calls.allArgs()).toEqual([[localItem.id, localItem.data]]);
    });

    it('mantém a remoção mesmo quando a lista antiga chega depois', async () => {
      const tombstone = {
        id: 'luc-nutrition:food:c-antigo',
        data: JSON.stringify({ deleted: true }),
      };
      await setStored([tombstone]);
      await setStored([tombstone, legacyItem]);
      expect(service.customFoods()).toEqual([]);
      expect(persist).not.toHaveBeenCalled();
    });

    it('remove alimento antigo sem alterar a lista legada', async () => {
      await setStored([legacyItem]);
      service.removeCustomFood(legacy.id);
      expect(service.customFoods()).toEqual([]);
      expect(persist.calls.allArgs()).toEqual([
        ['luc-nutrition:food:c-antigo', JSON.stringify({ deleted: true })],
      ]);
      await setStored([
        legacyItem,
        { id: 'luc-nutrition:food:c-antigo', data: JSON.stringify({ deleted: true }) },
      ]);
      expect(service.customFoods()).toEqual([]);
    });
  });

  describe('sincronização entre aparelhos', () => {
    const date = '2026-12-01';
    const metric = (m: string, v: number): { id: string; data: string } => ({
      id: `luc-nutrition:day:${date}:${m}`,
      data: JSON.stringify({ v }),
    });

    it('grava peso, água e exercício do mesmo dia em registros separados', () => {
      service.setWeight(date, 80);
      service.addWater(date, 250);
      service.setExerciseKcal(date, 123);
      expect(persist.calls.allArgs().map(([id]) => id)).toEqual([
        `luc-nutrition:day:${date}:weightKg`,
        `luc-nutrition:day:${date}:waterMl`,
        `luc-nutrition:day:${date}:exerciseKcal`,
      ]);
    });

    it('junta a edição de outro aparelho sem apagar a local', async () => {
      service.setWeight(date, 80);
      service.addWater(date, 250);
      await setStored([metric('weightKg', 80), metric('waterMl', 250)]);
      // O outro aparelho lançou exercício no mesmo dia.
      await setStored([
        metric('weightKg', 80),
        metric('waterMl', 250),
        metric('exerciseKcal', 123),
      ]);
      expect(service.getDay(date)).toEqual({
        date,
        weightKg: 80,
        waterMl: 250,
        exerciseKcal: 123,
      });
    });

    it('aplica alimento adicionado e removido em outro aparelho', async () => {
      const rice = foods.search('arroz tipo 1 cozido')[0];
      service.addEntry(date, 'lunch', rice, 100);
      const local = service.getDay(date)!.meals!.lunch![0];
      const localItem = {
        id: `luc-nutrition:meal:${local.id}`,
        data: persist.calls.mostRecent().args[1] as string,
      };
      const remoteEntry = { ...local, id: 'remoto', grams: 50 };
      const remoteItem = {
        id: 'luc-nutrition:meal:remoto',
        data: JSON.stringify({ date, meal: 'lunch', at: 1, entry: remoteEntry }),
      };
      await setStored([localItem, remoteItem]);
      expect(service.getDay(date)!.meals!.lunch!.map((e) => e.id)).toEqual([
        'remoto',
        local.id,
      ]);
      await setStored([localItem]);
      expect(service.getDay(date)!.meals!.lunch!.map((e) => e.id)).toEqual([local.id]);
    });

    it('ignora o próprio eco atrasado quando já há valor mais novo', async () => {
      service.addWater(date, 250);
      service.addWater(date, 250);
      // A segunda gravação ainda espera a vez na persistência.
      pending.and.returnValue(true);
      await setStored([metric('waterMl', 250)]);
      expect(service.getDay(date)?.waterMl).toBe(500);
    });

    it('lê o mês antigo e grava só o que muda, sem regravar a base', async () => {
      const rice = foods.search('arroz tipo 1 cozido')[0];
      service.addEntry('2026-11-01', 'lunch', rice, 100);
      const entry = service.getDay('2026-11-01')!.meals!.lunch![0];
      persist.calls.reset();
      const legacy = {
        id: 'luc-nutrition:log:2026-12',
        data: JSON.stringify({
          days: [
            {
              date,
              weightKg: 80,
              meals: {
                lunch: [
                  { ...entry, id: 'antigo1' },
                  { ...entry, id: 'antigo2' },
                ],
              },
            },
          ],
        }),
      };
      await setStored([legacy]);
      expect(service.getDay(date)?.weightKg).toBe(80);
      expect(persist).not.toHaveBeenCalled();

      service.addWater(date, 250);
      expect(persist.calls.allArgs()).toEqual([
        [`luc-nutrition:day:${date}:waterMl`, JSON.stringify({ v: 250 })],
      ]);
      expect(remove).not.toHaveBeenCalled();

      // Apagar fatos da base grava remoções; a base continua intacta.
      persist.calls.reset();
      service.setWeight(date, undefined);
      service.removeEntry(date, 'lunch', 'antigo1');
      const written = new Map(
        persist.calls
          .allArgs()
          .map(([id, json]) => [id, JSON.parse(json)] as [string, unknown]),
      );
      expect(written.get(`luc-nutrition:day:${date}:weightKg`)).toEqual({ v: null });
      expect(written.get('luc-nutrition:meal:antigo1')).toEqual(
        jasmine.objectContaining({ date, meal: 'lunch', deleted: true }),
      );
      expect(remove).not.toHaveBeenCalled();
      expect(service.getDay(date)?.weightKg).toBeUndefined();
      expect(service.getDay(date)!.meals!.lunch!.map((e) => e.id)).toEqual(['antigo2']);

      // Desfazer devolve o alimento da base ao mesmo lugar.
      service.restoreEntry(date, 'lunch', { ...entry, id: 'antigo1' }, 0);
      expect(service.getDay(date)!.meals!.lunch!.map((e) => e.id)).toEqual([
        'antigo1',
        'antigo2',
      ]);
    });

    it('aplica valor remoto que volta ao que este aparelho gravou antes', async () => {
      service.addWater(date, 250);
      await setStored([metric('waterMl', 250)]);
      await setStored([metric('waterMl', 500)]);
      expect(service.getDay(date)?.waterMl).toBe(500);
      await setStored([metric('waterMl', 250)]);
      expect(service.getDay(date)?.waterMl).toBe(250);
    });

    it('segue o backup restaurado logo depois de uma edição', async () => {
      const id = 'luc-nutrition:plan:rule:nova';
      service.writePlanRecord(id, { start: date, weekdays: [1], meals: {} });
      service.addWater(date, 250);
      await setStored([
        { id, data: persist.calls.first().args[1] as string },
        metric('waterMl', 250),
      ]);
      service.addWater(date, 250);
      await setStored([
        { id, data: persist.calls.first().args[1] as string },
        metric('waterMl', 500),
      ]);
      // O backup não tem a repetição e traz a água de antes.
      await setStored([metric('waterMl', 250)]);
      expect(service.planRecords().has(id)).toBeFalse();
      expect(service.getDay(date)?.waterMl).toBe(250);
    });

    it('mantém o que ainda está a caminho do estado', async () => {
      service.addWater(date, 250);
      await setStored([metric('waterMl', 250)]);
      service.addWater(date, 250);
      pending.and.returnValue(true);
      await setStored([]);
      expect(service.getDay(date)?.waterMl).toBe(500);
    });
  });

  it('água não fica negativa e usa o peso mais recente nas metas', () => {
    service.addWater('2026-12-01', -250);
    expect(service.getDay('2026-12-01')).toBeUndefined();
    service.setWeight('2026-11-20', 82);
    expect(service.weightOnOrBefore('2026-12-01')).toBe(82);
  });

  it('ajusta gramas proporcionalmente e remove alimento', () => {
    const egg = foods.search('ovo galinha inteiro cozido')[0];
    service.addEntry('2026-12-01', 'breakfast', egg, 100);
    const e = service.getDay('2026-12-01')!.meals!.breakfast![0];
    service.setEntryGrams('2026-12-01', 'breakfast', e.id, 50);
    const e2 = service.getDay('2026-12-01')!.meals!.breakfast![0];
    expect(e2.kcal).toBe(Math.round(e.kcal / 2));
    service.removeEntry('2026-12-01', 'breakfast', e.id);
    expect(service.getDay('2026-12-01')).toBeUndefined();
  });

  it('desfaz a remoção devolvendo o alimento à mesma posição', () => {
    const rice = foods.search('arroz tipo 1 cozido')[0];
    service.addEntry('2026-12-01', 'lunch', rice, 100);
    service.addEntry('2026-12-01', 'lunch', rice, 200);
    service.addEntry('2026-12-01', 'lunch', rice, 300);
    const list = service.getDay('2026-12-01')!.meals!.lunch!;
    const second = list[1];
    service.removeEntry('2026-12-01', 'lunch', second.id);
    expect(service.getDay('2026-12-01')!.meals!.lunch!.length).toBe(2);
    service.restoreEntry('2026-12-01', 'lunch', second, 1);
    service.restoreEntry('2026-12-01', 'lunch', second, 1);
    const after = service.getDay('2026-12-01')!.meals!.lunch!;
    expect(after.map((e) => e.id)).toEqual(list.map((e) => e.id));
  });

  it('busca ignora acentos e inclui alimentos próprios', () => {
    expect(normalizeFoodSearch('Pão, Francês')).toBe('pao frances');
    expect(foods.search('pao frances')[0].name).toContain('francês');
    service.addCustomFood({
      name: 'Bolo da vovó',
      kcal: 300,
      protein: 5,
      fat: 10,
      carbs: 50,
      fiber: 1,
    });
    expect(foods.search('vovo')[0].isCustom).toBeTrue();
  });

  it('arredonda o peso, preserva peso inválido e ignora exercício zerado', () => {
    service.setWeight('2026-12-02', 80.26);
    expect(service.getDay('2026-12-02')?.weightKg).toBe(80.3);
    service.setWeight('2026-12-02', 0);
    expect(service.getDay('2026-12-02')?.weightKg).toBe(80.3);
    service.setWeight('2026-12-02', undefined);
    expect(service.getDay('2026-12-02')).toBeUndefined();
    service.setExerciseKcal('2026-12-02', 250.6);
    expect(service.getDay('2026-12-02')?.exerciseKcal).toBe(251);
    service.setExerciseKcal('2026-12-02', -5);
    expect(service.getDay('2026-12-02')).toBeUndefined();
  });

  it('ignora quantidade inválida ao adicionar ou ajustar alimento', () => {
    const egg = foods.search('ovo galinha inteiro cozido')[0];
    service.addEntry('2026-12-03', 'lunch', egg, 0);
    service.addEntry('2026-12-03', 'lunch', egg, -10);
    expect(service.getDay('2026-12-03')).toBeUndefined();
    service.addEntry('2026-12-03', 'lunch', egg, 100);
    const e = service.getDay('2026-12-03')!.meals!.lunch![0];
    service.setEntryGrams('2026-12-03', 'lunch', e.id, 0);
    expect(service.getDay('2026-12-03')!.meals!.lunch![0].grams).toBe(100);
  });

  it('desfazer duas vezes não duplica o alimento', () => {
    const egg = foods.search('ovo galinha inteiro cozido')[0];
    service.addEntry('2026-12-04', 'dinner', egg, 100);
    const e = service.getDay('2026-12-04')!.meals!.dinner![0];
    service.removeEntry('2026-12-04', 'dinner', e.id);
    service.restoreEntry('2026-12-04', 'dinner', e, 0);
    service.restoreEntry('2026-12-04', 'dinner', e, 0);
    expect(service.getDay('2026-12-04')!.meals!.dinner!.length).toBe(1);
  });

  it('cria e remove alimento próprio', () => {
    const created = service.addCustomFood({
      categoryId: 11,
      name: 'Bolo da vovó',
      kcal: 300,
      protein: 5,
      fat: 10,
      carbs: 45,
    } as Parameters<NutritionService['addCustomFood']>[0]);
    expect(created.isCustom).toBe(true);
    expect(foods.getById(created.id)?.name).toBe('Bolo da vovó');
    service.removeCustomFood(created.id);
    expect(foods.getById(created.id)).toBeUndefined();
  });

  it('tabela TACO tem os alimentos e valores coerentes', () => {
    expect(TACO_ROWS.length).toBeGreaterThan(590);
    // Álcool (7 kcal/g) e fermento químico têm kcal sem macros listados na TACO.
    for (const r of TACO_ROWS.filter((x) => !/aguardente|cerveja|fermento/i.test(x[2]))) {
      // kcal ≈ 4P + 4C + 9G (tolerância ampla: fibras, álcool, arredondamento)
      const est = 4 * r[4] + 4 * r[6] + 9 * r[5];
      expect(r[3]).toBeGreaterThanOrEqual(0);
      expect(Math.abs(r[3] - est)).toBeLessThan(Math.max(60, est * 0.35), r[2]);
    }
  });
});
