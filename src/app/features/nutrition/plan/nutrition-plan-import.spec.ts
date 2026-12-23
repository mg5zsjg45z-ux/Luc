import { TestBed } from '@angular/core/testing';
import { provideMockStore } from '@ngrx/store/testing';
import { PluginUserPersistenceService } from '../../../plugins/plugin-user-persistence.service';
import { selectPluginUserDataFeatureState } from '../../../plugins/store/plugin-user-data.reducer';
import { NutritionFoodsService } from '../nutrition-foods.service';
import { NutritionService } from '../nutrition.service';
import { parsePlanFile } from './nutrition-plan-import.util';
import { NutritionPlanService } from './nutrition-plan.service';
import { PlanMeals } from './nutrition-plan.util';

const item = (foodId: string, gramas: unknown): object => ({
  foodId,
  nome: `Alimento ${foodId}`,
  gramas,
});
const day = (...itens: object[]): object => ({ refeicoes: [{ tipo: 'lunch', itens }] });
const file = (...dias: object[]): string => JSON.stringify({ dias });

describe('parsePlanFile', () => {
  it('lê os dias em sequência', () => {
    const days = parsePlanFile(file(day(item('3', 50)), day(item('488', 100))));
    expect(days?.map((d) => d.lunch[0].foodId)).toEqual(['3', '488']);
    expect(days?.[0].lunch).toEqual([{ foodId: '3', name: 'Alimento 3', grams: 50 }]);
    expect(days?.[0].dinner).toEqual([]);
  });

  it('recusa o arquivo inteiro se algo for inválido', () => {
    const ok = day(item('3', 50));
    const invalid = [
      'não é json',
      'null',
      '{}',
      file(),
      file(...Array.from({ length: 63 }, () => ok)),
      file(ok, {}),
      file(ok, day()),
      file(ok, day(item('3', 0))),
      file(ok, day(item('3', '50'))),
      file(ok, { refeicoes: [{ tipo: 'ceia', itens: [item('3', 50)] }] }),
    ];
    for (const text of invalid) expect(parsePlanFile(text)).withContext(text).toBeNull();
  });
});

describe('NutritionPlanService: importar dias', () => {
  const WED = '2026-12-23';
  const THU = '2026-12-24';
  const NEXT_THU = '2026-12-31';

  let plan: NutritionPlanService;
  let nutrition: NutritionService;
  let foods: NutritionFoodsService;
  let removed: string[];
  let days: PlanMeals[];

  beforeEach(() => {
    removed = [];
    TestBed.configureTestingModule({
      providers: [
        provideMockStore({
          selectors: [{ selector: selectPluginUserDataFeatureState, value: [] }],
        }),
        {
          provide: PluginUserPersistenceService,
          useValue: {
            hasPendingWrite: () => false,
            persistPluginUserData: () => Promise.resolve(),
            removePluginUserData: (id: string) => {
              removed.push(id);
              return Promise.resolve();
            },
          },
        },
      ],
    });
    plan = TestBed.inject(NutritionPlanService);
    nutrition = TestBed.inject(NutritionService);
    foods = TestBed.inject(NutritionFoodsService);
    days = plan.resolveDays(
      parsePlanFile(file(day(item('3', 50)), day(item('488', 100))))!,
    ).days;
  });

  const lunch = (date: string): string[] =>
    plan.day(date).meals.lunch.map((e) => e.foodId);
  const snapshot = (): string => JSON.stringify([...nutrition.planRecords()].sort());

  it('usa os valores da tabela e avisa o que não existe', () => {
    const result = plan.resolveDays(
      parsePlanFile(file(day(item('3', 50), item('nope', 10))))!,
    );
    expect(result.missing).toEqual(['Alimento nope']);
    expect(result.days[0].lunch.length).toBe(1);
    expect(result.days[0].lunch[0].kcal).toBeCloseTo(foods.getById('3')!.kcal / 2, 0);
  });

  it('põe um dia depois do outro a partir do início, sem apagar à toa', () => {
    plan.setDays(WED, days, 'replace');
    expect(lunch(WED)).toEqual(['3']);
    expect(lunch(THU)).toEqual(['488']);
    expect(lunch('2026-12-22')).toEqual([]);
    expect(lunch('2026-12-25')).toEqual([]);
    expect(removed).toEqual([]);
  });

  describe('com dias já planejados', () => {
    beforeEach(() => {
      plan.addItem(WED, 'dinner', foods.getById('410')!, 100, 'day');
      plan.addItem(THU, 'lunch', foods.getById('377')!, 100, 'day');
      plan.addItem(THU, 'supper', foods.getById('377')!, 100, 'day');
      plan.repeat(THU, [4], 'replace');
    });

    it('mantém os dias que já têm plano', () => {
      expect(plan.plannedDates(WED, 3)).toEqual([WED, THU]);
      const before = snapshot();
      plan.setDays(WED, days, 'keep');
      expect(snapshot()).toBe(before);
    });

    it('substitui só os dias do arquivo e desfaz tudo', () => {
      const before = snapshot();
      const undo = plan.setDays(WED, days, 'replace');
      expect(lunch(WED)).toEqual(['3']);
      expect(plan.day(WED).meals.dinner).toEqual([]);
      expect(lunch(THU)).toEqual(['488']);
      expect(plan.day(THU).meals.supper).toEqual([]);
      expect(lunch(NEXT_THU)).toEqual(['377']);

      undo();
      expect(snapshot()).toBe(before);
    });
  });

  it('não muda o que foi registrado como comido', () => {
    nutrition.addEntry(WED, 'lunch', foods.getById('3')!, 80);
    const before = JSON.stringify(nutrition.logs());
    plan.setDays(WED, days, 'replace');
    expect(JSON.stringify(nutrition.logs())).toBe(before);
  });
});
