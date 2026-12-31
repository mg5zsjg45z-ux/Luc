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
  /** Frutas e ovos se compram por unidade. */
  units?: number;
}

/** Categorias da TACO; o que não está aqui (e alimento próprio) é mercearia. */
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
const PROCESSED_RE = /\b(industrializad|empanad|milanesa)/;
const WITH_BONE_RE = /\b(coxa|sobrecoxa|asa|sardinha)\b/;
const INFUSION_RE = /infusao (\d+)%/;
/** Partes do nome que falam do preparo, não do que se compra. */
const NOT_BOUGHT_RE =
  /^(cozid|assad|grelhad|frit|refogad|saute|cru$|crua$|cruas$|inteir|bovina$|infusao|(sem|com) (gordura|pele|casca|semente)$)/;

/** Quanto comprar para cada grama no prato (estimativa). */
const buyFactor = (food: NutritionFood): number => {
  const name = normalizeFoodSearch(food.name);
  const infusion = INFUSION_RE.exec(name);
  if (infusion) return Number(infusion[1]) / 100;
  if (food.id === COUSCOUS_ID) return 0.4;
  if (!COOKED_RE.test(name) || PROCESSED_RE.test(name)) return 1;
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
  if (parts[0] === 'Carne' && parts.length > 1) parts.shift();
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
  const sums = new Map<string, ShoppingItem & { unit?: number }>();
  for (const entry of entries) {
    // Alimento próprio apagado: segue na lista com o que o plano guardou.
    const food = foodById(entry.foodId);
    const name = shoppingName(food?.name ?? entry.name);
    const key = normalizeFoodSearch(name).replace(/[^a-z0-9]+/g, '-') || entry.foodId;
    const grams = entry.grams * (food ? buyFactor(food) : 1);
    const known = sums.get(key);
    if (known) {
      known.grams += grams;
      continue;
    }
    sums.set(key, {
      key,
      name,
      group: GROUP_BY_CATEGORY.get(food?.categoryId ?? 0) ?? 'grocery',
      grams,
      unit: food && unitGrams(food),
    });
  }
  return [...sums.values()]
    .map(({ unit, grams, ...item }) => ({
      ...item,
      grams: roundUp(grams),
      ...(unit ? { units: ceil(grams / unit) } : {}),
    }))
    .sort((a, b) => a.name.localeCompare(b.name));
};
