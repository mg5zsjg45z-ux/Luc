import { NUTRITION_MEAL_TYPES, NutritionMealType } from '../nutrition.model';

export interface ImportedItem {
  foodId: string;
  /** Nome no arquivo, só para avisar quando o alimento não existe no app. */
  name: string;
  grams: number;
}

export type ImportedDay = Record<NutritionMealType, ImportedItem[]>;

const MAX_DAYS = 62;
const MAX_GRAMS = 5000;

const asRecord = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : {};

/**
 * Lê um plano em JSON, com os dias em sequência:
 *   {dias: [{refeicoes: [{tipo: 'lunch', itens: [{foodId, nome, gramas}]}]}]}
 * Devolve null se qualquer parte for inválida: um plano pela metade enganaria.
 * As calorias do arquivo são ignoradas; valem as da tabela do app.
 */
export const parsePlanFile = (text: string): ImportedDay[] | null => {
  let root: unknown;
  try {
    root = JSON.parse(text);
  } catch {
    return null;
  }
  const source = asRecord(root).dias;
  if (!Array.isArray(source) || !source.length || source.length > MAX_DAYS) return null;

  const days: ImportedDay[] = [];
  for (const rawDay of source) {
    const { refeicoes } = asRecord(rawDay);
    if (!Array.isArray(refeicoes)) return null;
    const meals: ImportedDay = {
      breakfast: [],
      lunch: [],
      snack: [],
      dinner: [],
      supper: [],
    };
    for (const rawMeal of refeicoes) {
      const { tipo, itens } = asRecord(rawMeal);
      const meal = NUTRITION_MEAL_TYPES.find((m) => m === tipo);
      if (!meal || !Array.isArray(itens)) return null;
      for (const rawItem of itens) {
        const { foodId, nome, gramas } = asRecord(rawItem);
        if (typeof foodId !== 'string' || typeof gramas !== 'number') return null;
        if (!(gramas >= 1 && gramas <= MAX_GRAMS)) return null;
        meals[meal].push({
          foodId,
          name: typeof nome === 'string' ? nome : foodId,
          grams: gramas,
        });
      }
    }
    if (!Object.values(meals).some((items) => items.length)) return null;
    days.push(meals);
  }
  return days;
};
