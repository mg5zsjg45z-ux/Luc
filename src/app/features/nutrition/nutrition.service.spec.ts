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

  beforeEach(() => {
    persist = jasmine.createSpy('persist').and.resolveTo();
    TestBed.configureTestingModule({
      providers: [
        provideMockStore({
          selectors: [{ selector: selectPluginUserDataFeatureState, value: [] }],
        }),
        {
          provide: PluginUserPersistenceService,
          useValue: { persistPluginUserData: persist },
        },
      ],
    });
    TestBed.inject(MockStore);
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
    expect(persist.calls.mostRecent().args[0]).toBe('luc-nutrition:log:2026-12');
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
    expect(persist.calls.mostRecent().args[0]).toBe('luc-nutrition:foods');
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
    expect(persist.calls.mostRecent().args[0]).toBe('luc-nutrition:log:2026-12');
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
    expect(persist.calls.mostRecent().args[0]).toBe('luc-nutrition:log:2026-12');
  });

  it('remove o dia do registro quando fica vazio', () => {
    service.setWeight('2026-12-01', 80);
    expect(service.getDay('2026-12-01')?.weightKg).toBe(80);
    service.setWeight('2026-12-01', undefined);
    expect(service.getDay('2026-12-01')).toBeUndefined();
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
