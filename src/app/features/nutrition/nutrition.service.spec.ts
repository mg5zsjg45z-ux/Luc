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
