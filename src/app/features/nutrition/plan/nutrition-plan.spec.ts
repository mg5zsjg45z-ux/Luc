import { TestBed } from '@angular/core/testing';
import { provideMockStore, MockStore } from '@ngrx/store/testing';
import { PluginUserPersistenceService } from '../../../plugins/plugin-user-persistence.service';
import { selectPluginUserDataFeatureState } from '../../../plugins/store/plugin-user-data.reducer';
import { NutritionFoodsService } from '../nutrition-foods.service';
import { NutritionService } from '../nutrition.service';
import { NutritionFood } from '../nutrition.model';
import { NutritionPlanService } from './nutrition-plan.service';
import { ALL_WEEKDAYS, weekOf } from './nutrition-plan.util';

describe('NutritionPlanService', () => {
  // 2026-12-21 é segunda; 23 é quarta.
  const MON = '2026-12-21';
  const TUE = '2026-12-22';
  const WED = '2026-12-23';
  const NEXT_WED = '2026-12-30';

  let plan: NutritionPlanService;
  let nutrition: NutritionService;
  let store: MockStore;
  let persisted: Map<string, string>;
  let rice: NutritionFood;
  let egg: NutritionFood;

  const create = (): void => {
    TestBed.configureTestingModule({
      providers: [
        provideMockStore({
          selectors: [{ selector: selectPluginUserDataFeatureState, value: [] }],
        }),
        {
          provide: PluginUserPersistenceService,
          useValue: {
            hasPendingWrite: () => false,
            persistPluginUserData: (id: string, data: string) => {
              persisted.set(id, data);
              return Promise.resolve();
            },
            removePluginUserData: (id: string) => {
              persisted.delete(id);
              return Promise.resolve();
            },
          },
        },
      ],
    });
    store = TestBed.inject(MockStore);
    nutrition = TestBed.inject(NutritionService);
    plan = TestBed.inject(NutritionPlanService);
  };

  beforeEach(() => {
    persisted = new Map();
    create();
    const foods = TestBed.inject(NutritionFoodsService);
    rice = foods.search('arroz tipo 1 cozido')[0];
    egg = foods.search('ovo galinha inteiro cozido')[0];
  });

  const names = (date: string): string[] => plan.day(date).meals.lunch.map((e) => e.name);
  const logSnapshot = (): string => JSON.stringify(nutrition.logs());
  const logKeys = (): string[] =>
    [...persisted.keys()].filter((k) => !k.startsWith('luc-nutrition:plan:'));

  it('planejar não conta como comido nem grava registro do dia', () => {
    plan.addItem(WED, 'lunch', rice, 100, 'day');
    expect(plan.totals(WED).kcal).toBeGreaterThan(0);
    expect(nutrition.totalsFor(WED).kcal).toBe(0);
    expect(nutrition.getDay(WED)).toBeUndefined();
    expect(logKeys()).toEqual([]);
  });

  it('confirmar soma ao registro sem alterar o que já estava e sem duplicar', () => {
    nutrition.addEntry(WED, 'lunch', egg, 50);
    const before = nutrition.getDay(WED)!.meals!.lunch![0];
    plan.addItem(WED, 'lunch', rice, 100, 'day');
    const [item] = plan.pending(WED, 'lunch');

    plan.confirm(WED, [{ meal: 'lunch', item, grams: 150 }]);
    plan.confirm(WED, [{ meal: 'lunch', item, grams: 300 }]);

    const lunch = nutrition.getDay(WED)!.meals!.lunch!;
    expect(lunch.length).toBe(2);
    expect(lunch[0]).toEqual(before);
    expect(lunch[1].grams).toBe(150);
    expect(plan.pending(WED, 'lunch')).toEqual([]);
    expect(plan.day(WED).meals.lunch[0].grams).toBe(100);
  });

  it('mexer no plano nunca muda o registro', () => {
    nutrition.addEntry(WED, 'lunch', egg, 50);
    const before = logSnapshot();
    plan.addItem(WED, 'lunch', rice, 100, 'day');
    const id = plan.day(WED).meals.lunch[0].id;
    plan.setGrams(WED, 'lunch', id, 250, 'day');
    plan.repeat(WED, [...ALL_WEEKDAYS], 'replace');
    plan.removeItem(WED, 'lunch', id, 'forward');
    plan.stopRepeat(NEXT_WED);
    expect(logSnapshot()).toBe(before);
  });

  it('repete toda semana a partir do dia, sem voltar no passado', () => {
    plan.addItem(WED, 'lunch', rice, 100, 'day');
    plan.repeat(WED, [3], 'replace');
    expect(names(NEXT_WED)).toEqual([rice.name]);
    expect(names(WED)).toEqual([rice.name]);
    expect(names('2026-12-16')).toEqual([]);
    expect(names('2026-12-31')).toEqual([]);
  });

  it('"só este dia" muda apenas o dia; "daqui em diante" preserva o passado', () => {
    plan.addItem(MON, 'lunch', rice, 100, 'day');
    plan.repeat(MON, [...ALL_WEEKDAYS], 'replace');

    plan.addItem(TUE, 'lunch', egg, 100, 'day');
    expect(names(TUE)).toEqual([rice.name, egg.name]);
    expect(names(WED)).toEqual([rice.name]);

    plan.addItem(WED, 'lunch', egg, 100, 'forward');
    expect(names(MON)).toEqual([rice.name]);
    expect(names(TUE)).toEqual([rice.name, egg.name]);
    expect(names(WED)).toEqual([rice.name, egg.name]);
    expect(names(NEXT_WED)).toEqual([rice.name, egg.name]);
  });

  it('um dia esvaziado "só este dia" continua vazio', () => {
    plan.addItem(MON, 'lunch', rice, 100, 'day');
    plan.repeat(MON, [...ALL_WEEKDAYS], 'replace');
    plan.removeItem(TUE, 'lunch', plan.day(TUE).meals.lunch[0].id, 'day');
    expect(names(TUE)).toEqual([]);
    expect(names(WED)).toEqual([rice.name]);
  });

  it('avisa dos dias com plano; "manter" preserva e "substituir" troca', () => {
    plan.addItem(NEXT_WED, 'lunch', egg, 100, 'day');
    plan.addItem(MON, 'lunch', rice, 100, 'day');
    expect(plan.conflicts(MON, [...ALL_WEEKDAYS]).dates).toEqual([NEXT_WED]);

    plan.repeat(MON, [...ALL_WEEKDAYS], 'keep');
    expect(names(NEXT_WED)).toEqual([egg.name]);
    expect(names(TUE)).toEqual([rice.name]);

    plan.repeat(MON, [...ALL_WEEKDAYS], 'replace');
    expect(names(NEXT_WED)).toEqual([rice.name]);
  });

  it('entre duas repetições, "manter" conserva a antiga nos dias em comum', () => {
    plan.addItem(WED, 'lunch', egg, 100, 'day');
    plan.repeat(WED, [3], 'replace');
    plan.addItem(MON, 'lunch', rice, 100, 'day');
    expect(plan.conflicts(MON, [1, 3]).rules.length).toBe(1);
    plan.repeat(MON, [1, 3], 'keep');
    expect(names(NEXT_WED)).toEqual([egg.name]);
    expect(names('2026-12-28')).toEqual([rice.name]);
  });

  it('substituir só tira os dias em comum da repetição antiga', () => {
    plan.addItem(WED, 'lunch', egg, 100, 'day');
    plan.repeat(WED, [3, 5], 'replace');
    plan.addItem(MON, 'lunch', rice, 100, 'day');
    plan.repeat(MON, [1, 3], 'replace');
    expect(names(NEXT_WED)).toEqual([rice.name]);
    expect(names('2027-01-01')).toEqual([egg.name]);
  });

  it('parar de repetir mantém o dia e limpa os seguintes', () => {
    plan.addItem(MON, 'lunch', rice, 100, 'day');
    plan.repeat(MON, [...ALL_WEEKDAYS], 'replace');
    plan.stopRepeat(WED);
    expect(names(TUE)).toEqual([rice.name]);
    expect(names(WED)).toEqual([rice.name]);
    expect(names('2026-12-24')).toEqual([]);
  });

  it('parar não faz reaparecer uma repetição escondida, nem mexe na que ficou', () => {
    plan.addItem(WED, 'lunch', egg, 100, 'day');
    plan.repeat(WED, [3], 'replace');
    plan.addItem(MON, 'lunch', rice, 100, 'day');
    plan.repeat(MON, [1, 3], 'keep');
    // Parar a de segunda conserva a de quarta.
    plan.stopRepeat('2026-12-28');
    expect(names('2027-01-04')).toEqual([]);
    expect(names(NEXT_WED)).toEqual([egg.name]);
    // Parar a de quarta não revela a de segunda.
    plan.stopRepeat(NEXT_WED);
    expect(names('2027-01-06')).toEqual([]);
  });

  it('parar a repetição de cima também encerra a de baixo nos mesmos dias', () => {
    plan.addItem(WED, 'lunch', egg, 100, 'day');
    plan.repeat(WED, [3], 'replace');
    plan.addItem(MON, 'lunch', rice, 100, 'day');
    plan.repeat(MON, [1, 3], 'keep');
    plan.stopRepeat(NEXT_WED);
    expect(names('2027-01-06')).toEqual([]);
    expect(names('2026-12-28')).toEqual([rice.name]);
    expect(names('2027-01-04')).toEqual([rice.name]);
  });

  it('modelos podem ser usados em outro dia', () => {
    plan.addItem(MON, 'lunch', rice, 100, 'day');
    plan.saveModel('Treino', MON);
    plan.setDay(WED, plan.models()[0].meals);
    expect(names(WED)).toEqual([rice.name]);
    plan.removeModel(plan.models()[0].id);
    expect(plan.models()).toEqual([]);
    expect(names(WED)).toEqual([rice.name]);
  });

  it('lê de volta do armazenamento sincronizado', async () => {
    plan.addItem(MON, 'lunch', rice, 100, 'day');
    plan.repeat(MON, [...ALL_WEEKDAYS], 'replace');
    plan.saveModel('Treino', MON);
    const stored = [...persisted].map(([id, data]) => ({ id, data }));

    TestBed.resetTestingModule();
    create();
    store.overrideSelector(selectPluginUserDataFeatureState, stored);
    store.refreshState();
    TestBed.tick();
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r));

    expect(names(NEXT_WED)).toEqual([rice.name]);
    expect(plan.models()[0].name).toBe('Treino');
  });

  it('a semana vai de domingo a sábado', () => {
    expect(weekOf(WED)[0]).toBe('2026-12-20');
    expect(weekOf(WED)[6]).toBe('2026-12-26');
  });
});
