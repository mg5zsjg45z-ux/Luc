import { TestBed } from '@angular/core/testing';
import { provideMockStore } from '@ngrx/store/testing';
import { PluginUserPersistenceService } from '../../../plugins/plugin-user-persistence.service';
import { selectPluginUserDataFeatureState } from '../../../plugins/store/plugin-user-data.reducer';
import { NutritionFoodsService } from '../nutrition-foods.service';
import { NutritionPlanService, ShoppingRow } from './nutrition-plan.service';

describe('lista de compras', () => {
  // Domingo a sábado: 2027-01-03 a 2027-01-09.
  const SUN = '2027-01-03';
  const SAT = '2027-01-09';
  const NEXT_SUN = '2027-01-10';

  let plan: NutritionPlanService;
  let foods: NutritionFoodsService;
  let persisted: Map<string, string>;

  beforeEach(() => {
    persisted = new Map();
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
    plan = TestBed.inject(NutritionPlanService);
    foods = TestBed.inject(NutritionFoodsService);
  });

  const add = (date: string, foodId: string, grams: number): void =>
    plan.addItem(date, 'lunch', foods.getById(foodId)!, grams, 'day');
  const row = (name: string, date = SUN): ShoppingRow | undefined =>
    plan.shoppingList(date).find((r) => r.name === name);

  it('soma a semana inteira e ignora as outras', () => {
    add(SUN, '157', 80);
    add(SAT, '157', 130);
    add(NEXT_SUN, '157', 500);
    expect(plan.shoppingList(SUN).length).toBe(1);
    expect(row('Tomate')?.grams).toBe(250);
    expect(row('Tomate', NEXT_SUN)?.grams).toBe(500);
  });

  it('passa o peso cozido para o de compra', () => {
    add(SUN, '3', 200); // arroz cozido
    add(SUN, '410', 100); // peito grelhado
    add(SUN, '398', 100); // coxa cozida, sem osso
    add(SUN, '471', 1050); // café coado
    add(SUN, '533', 200); // cuscuz pronto
    expect(row('Arroz, tipo 1')?.grams).toBe(80);
    expect(row('Frango, peito')?.grams).toBe(150);
    expect(row('Frango, coxa')?.grams).toBe(200);
    expect(row('Café')?.grams).toBe(150);
    expect(row('Cuscuz, de milho')?.grams).toBe(80);
  });

  it('junta o mesmo alimento cru e cozido', () => {
    add(SUN, '109', 100); // cenoura cozida
    add(SUN, '110', 80); // cenoura crua
    expect(plan.shoppingList(SUN).map((r) => [r.name, r.grams])).toEqual([
      ['Cenoura', 200],
    ]);
  });

  it('conta ovos e frutas por unidade e separa por setor', () => {
    add(SUN, '488', 120);
    add(SUN, '226', 150);
    add(SUN, '377', 130);
    const list = plan.shoppingList(SUN);
    expect(list.map((r) => [r.group, r.units])).toEqual([
      ['produce', 1],
      ['dairy', 3],
      ['meat', undefined],
    ]);
  });

  it('marca, desmarca e volta para a lista quando o plano pede mais', () => {
    add(SUN, '157', 200);
    plan.setBought(SAT, row('Tomate')!, true, SUN);
    expect(row('Tomate')?.isDone).toBe(true);
    expect([...persisted.keys()]).toContain(`luc-nutrition:plan:shop:${SUN}:tomate`);

    add(SAT, '157', 200);
    expect(row('Tomate')).toEqual(
      jasmine.objectContaining({ grams: 400, bought: 200, isDone: false }),
    );

    plan.setBought(SUN, row('Tomate')!, false, SUN);
    expect(row('Tomate')?.bought).toBe(0);
  });

  it('apaga as marcas de semanas passadas', () => {
    add(SUN, '157', 200);
    add(NEXT_SUN, '157', 200);
    plan.setBought(SUN, row('Tomate')!, true, SUN);
    plan.setBought(NEXT_SUN, row('Tomate', NEXT_SUN)!, true, NEXT_SUN);
    const marks = [...persisted.keys()].filter((id) => id.includes(':shop:'));
    expect(marks).toEqual([`luc-nutrition:plan:shop:${NEXT_SUN}:tomate`]);
  });

  it('só usa letras simples nos ids, para todos os alimentos', () => {
    for (const food of foods.search('a', 1000)) add(SUN, food.id, 100);
    const keys = plan.shoppingList(SUN).map((r) => r.key);
    expect(keys.length).toBeGreaterThan(300);
    expect(keys.filter((k) => !/^[a-z0-9-]+$/.test(k))).toEqual([]);
  });
});
