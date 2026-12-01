/* eslint-disable no-mixed-operators -- fórmulas numéricas; o Prettier remove parênteses redundantes */
import { computed, inject, Injectable } from '@angular/core';
import { TACO_CATEGORIES, TACO_ROWS } from './nutrition-foods.data';
import { NutritionFood, NutritionFoodRow } from './nutrition.model';
import { NutritionService } from './nutrition.service';

export const normalizeFoodSearch = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9% ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export const rowToFood = (r: NutritionFoodRow): NutritionFood => ({
  id: r[0],
  categoryId: r[1],
  name: r[2],
  kcal: r[3],
  protein: r[4],
  fat: r[5],
  carbs: r[6],
  fiber: r[7],
  measures: r[8],
});

const TACO_FOODS: readonly NutritionFood[] = TACO_ROWS.map(rowToFood);
const TACO_BY_ID = new Map(TACO_FOODS.map((f) => [f.id, f]));
const TACO_SEARCH_INDEX = TACO_FOODS.map((f) => ({
  food: f,
  key: normalizeFoodSearch(f.name),
}));

/**
 * Pontua o alimento para a consulta: menor é melhor; `null` = não casa.
 * Todas as palavras precisam aparecer; começo do nome e palavras inteiras pesam mais.
 */
export const scoreFood = (key: string, tokens: readonly string[]): number | null => {
  let score = 0;
  for (const t of tokens) {
    const idx = key.indexOf(t);
    if (idx === -1) return null;
    const isWordStart = idx === 0 || key[idx - 1] === ' ';
    score += isWordStart ? idx : 50 + idx;
  }
  return score + key.length / 100;
};

@Injectable({ providedIn: 'root' })
export class NutritionFoodsService {
  private _nutrition = inject(NutritionService);

  readonly categories = TACO_CATEGORIES;

  private _customIndex = computed(() =>
    this._nutrition
      .customFoods()
      .map((f) => ({ food: f, key: normalizeFoodSearch(f.name) })),
  );

  getById(id: string): NutritionFood | undefined {
    return TACO_BY_ID.get(id) ?? this._nutrition.customFoods().find((f) => f.id === id);
  }

  /** Busca por nome sem acentos; alimentos próprios entram primeiro em empates. */
  search(query: string, limit = 40): NutritionFood[] {
    const tokens = normalizeFoodSearch(query).split(' ').filter(Boolean);
    if (!tokens.length) return [];
    const scored: Array<{ food: NutritionFood; score: number }> = [];
    for (const { food, key } of [...this._customIndex(), ...TACO_SEARCH_INDEX]) {
      const score = scoreFood(key, tokens);
      if (score !== null)
        scored.push({ food, score: food.isCustom ? score - 0.5 : score });
    }
    return scored
      .sort((a, b) => a.score - b.score)
      .slice(0, limit)
      .map((s) => s.food);
  }
}
