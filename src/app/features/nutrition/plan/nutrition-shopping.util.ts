import { T } from '../../../t.const';
import { TACO_ROWS } from '../nutrition-foods.data';
import { normalizeFoodSearch } from '../nutrition-foods.service';
import { NutritionFood, NutritionMealEntry } from '../nutrition.model';

/**
 * Lista de compras: soma os alimentos planejados e passa o peso do prato
 * (cozido, sem osso) para o peso aproximado de compra (cru).
 */
export const SHOPPING_GROUPS = ['produce', 'meat', 'dairy', 'grocery', 'pantry'] as const;
export type ShoppingGroup = (typeof SHOPPING_GROUPS)[number];

export interface ShoppingItem {
  /** Só letras sem acento, números e hífen: vai no id do registro. */
  key: string;
  name: string;
  group: ShoppingGroup;
  /** Gramas a comprar, já arredondadas para cima. */
  grams: number;
  /** Frutas e ovos se compram por unidade: gramas de cada uma. */
  unitGrams?: number;
}

export const SHOPPING_GROUP_LABELS: Record<ShoppingGroup, string> = {
  produce: T.NUTRITION.PLAN.SHOP_PRODUCE,
  meat: T.NUTRITION.PLAN.SHOP_MEAT,
  dairy: T.NUTRITION.PLAN.SHOP_DAIRY,
  grocery: T.NUTRITION.PLAN.SHOP_GROCERY,
  pantry: T.NUTRITION.PLAN.SHOP_PANTRY,
};

/** Categoria gravada no alimento próprio quando a pessoa escolhe o setor. */
export const CATEGORY_BY_GROUP: Record<ShoppingGroup, number> = {
  produce: 2,
  meat: 6,
  dairy: 7,
  grocery: 12,
  pantry: 11,
};

/** Categorias da TACO; o que não está aqui é mercearia. */
const GROUP_BY_CATEGORY = new Map<number, ShoppingGroup>([
  [2, 'produce'],
  [3, 'produce'],
  [4, 'pantry'],
  [5, 'meat'],
  [6, 'meat'],
  [7, 'dairy'],
  [8, 'pantry'],
  [9, 'dairy'],
  [10, 'pantry'],
  [11, 'pantry'],
  [15, 'pantry'],
]);
const CEREALS = 1;
const VEGETABLES = 2;
const FRUITS = 3;
const FISH = 5;
const MEAT = 6;
const EGGS = 9;
const PULSES = 14;
/** Cuscuz de milho pronto: compra-se o flocão. */
const COUSCOUS_ID = '533';

const COOKED_RE = /\b(cozid|assad|grelhad|frit|refogad|saute)/;
/** Já se compra pronto. */
const READY_RE =
  /\b(industrializad|milanesa|pre cozid)|^(pao|pastel|empada|coxinha|croquete)\b/;
const MEAT_CUT_RE = /^(file|peito|posta|coxa|sobrecoxa|asa|bife|lombo|costela|carne)s?\b/;
const WITH_BONE_RE = /\b(coxa|sobrecoxa|asa|sardinha)\b/;
const INFUSION_RE = /infusao (\d+)%/;
/** Partes do nome que falam do preparo, não do que se compra. */
const NOT_BOUGHT_RE =
  /^(cozid|assad|grelhad|frit|refogad|saute|cru$|crua$|cruas$|inteir|bovina$|infusao|(sem|com) (gordura|pele|casca|semente)$)/;

/** Primeira palavra dos nomes da TACO → categoria mais comum entre eles. */
const CATEGORY_BY_WORD = ((): Map<string, number> => {
  const counts = new Map<string, Map<number, number>>();
  for (const [, category, name] of TACO_ROWS) {
    const word = normalizeFoodSearch(name).split(' ')[0];
    const byCategory = counts.get(word) ?? new Map<number, number>();
    byCategory.set(category, (byCategory.get(category) ?? 0) + 1);
    counts.set(word, byCategory);
  }
  return new Map(
    [...counts].map(([word, c]) => [word, [...c].sort((a, b) => b[1] - a[1])[0][0]]),
  );
})();

/** Alimento próprio sem setor escolhido: deduz pelo começo do nome. */
const guessCategory = (foodName: string): number | undefined => {
  const name = normalizeFoodSearch(foodName);
  if (MEAT_CUT_RE.test(name)) return MEAT;
  const word = name.split(' ')[0];
  return CATEGORY_BY_WORD.get(word) ?? CATEGORY_BY_WORD.get(word.replace(/s$/, ''));
};

/** Quanto comprar para cada grama no prato (estimativa). */
const buyFactor = (food: Pick<NutritionFood, 'id' | 'name' | 'categoryId'>): number => {
  const name = normalizeFoodSearch(food.name);
  const infusion = INFUSION_RE.exec(name);
  if (infusion) return Number(infusion[1]) / 100;
  if (food.id === COUSCOUS_ID) return 0.4;
  if (!COOKED_RE.test(name) || READY_RE.test(name)) return 1;
  switch (food.categoryId) {
    case CEREALS:
    case PULSES:
      return 0.4;
    case VEGETABLES:
      return 1.2;
    case FISH:
    case MEAT:
      return WITH_BONE_RE.test(name) ? 1.9 : 1.4;
    default:
      return 1;
  }
};

const shoppingName = (foodName: string): string => {
  const parts = foodName
    .split(',')
    .map((p) => p.trim())
    .filter((p, i) => !i || !NOT_BOUGHT_RE.test(normalizeFoodSearch(p)));
  // "Carne, seca" sem o começo viraria só "Seca".
  if (parts[0] === 'Carne' && parts.length > 1 && parts[1] !== 'seca') parts.shift();
  const name = parts.join(', ');
  return name.charAt(0).toUpperCase() + name.slice(1);
};

/** Gramas de uma unidade, para o que se compra contando. */
const unitGrams = (food: NutritionFood): number | undefined => {
  if (food.categoryId !== FRUITS && food.categoryId !== EGGS) return undefined;
  for (const [label, grams] of food.measures) {
    const size = label.startsWith('unidade') ? grams : label === '½ unidade' && grams * 2;
    // Morango e afins têm unidade, mas ninguém compra contando.
    if (size && size >= 30) return size;
  }
  return undefined;
};

/** A folga evita que 300,00000000000006 vire 350. */
const ceil = (n: number): number => Math.ceil(n - 1e-6);

const roundUp = (grams: number): number => {
  const step = grams < 100 ? 10 : 50;
  return ceil(grams / step) * step;
};

export const buildShoppingList = (
  entries: readonly NutritionMealEntry[],
  foodById: (id: string) => NutritionFood | undefined,
): ShoppingItem[] => {
  const sums = new Map<string, ShoppingItem>();
  for (const entry of entries) {
    // Alimento próprio apagado: segue na lista com o que o plano guardou.
    const food = foodById(entry.foodId);
    const isTaco = !!food && !food.isCustom;
    const fullName = food?.name ?? entry.name;
    const name = isTaco ? shoppingName(fullName) : fullName.trim();
    const categoryId = food?.categoryId ?? guessCategory(fullName);
    const key = normalizeFoodSearch(name).replace(/[^a-z0-9]+/g, '-') || entry.foodId;
    const grams =
      entry.grams * buyFactor({ id: entry.foodId, name: fullName, categoryId });
    const known = sums.get(key);
    if (known) {
      known.grams += grams;
      continue;
    }
    sums.set(key, {
      key,
      name,
      group: GROUP_BY_CATEGORY.get(categoryId ?? 0) ?? 'grocery',
      grams,
      unitGrams: food && unitGrams(food),
    });
  }
  return [...sums.values()]
    .map((item) => {
      const { grams, unitGrams: unit } = item;
      return { ...item, grams: unit ? ceil(grams / unit) * unit : roundUp(grams) };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
};
