import { computed, inject, Injectable } from '@angular/core';
import { NutritionFoodsService } from '../nutrition-foods.service';
import { NutritionService } from '../nutrition.service';
import {
  addDays,
  calcEntryValues,
  resizeEntry,
  sumEntries,
} from '../nutrition-calc.util';
import {
  NUTRITION_MEAL_TYPES,
  NutritionFood,
  NutritionMealEntry,
  NutritionMealType,
  NutritionTotals,
} from '../nutrition.model';
import { ImportedDay } from './nutrition-plan-import.util';
import { buildShoppingList, ShoppingItem } from './nutrition-shopping.util';
import {
  boughtWrites,
  decodePlan,
  emptyMeals,
  loggedPlanId,
  modelWrite,
  PlanDay,
  planFor,
  PlanMeals,
  PlanScope,
  PlanWrite,
  repeatConflicts,
  PlanConflicts,
  repeatWrites,
  setDaysWrites,
  setDayWrites,
  setMealWrites,
  stopRepeatWrites,
  weekOf,
} from './nutrition-plan.util';

const newId = (): string => crypto.randomUUID();

const toItem = (food: NutritionFood, grams: number): NutritionMealEntry => ({
  id: newId(),
  foodId: food.id,
  name: food.name,
  grams: Math.round(grams * 10) / 10,
  ...calcEntryValues(food, grams),
});

/** Um alimento planejado confirmado, com a quantidade que foi comida. */
export interface PlanConfirmation {
  meal: NutritionMealType;
  item: NutritionMealEntry;
  grams: number;
}

export interface ShoppingRow extends ShoppingItem {
  /** Gramas marcadas como compradas (0: nada). */
  bought: number;
  isDone: boolean;
}

@Injectable({ providedIn: 'root' })
export class NutritionPlanService {
  private _nutrition = inject(NutritionService);
  private _foods = inject(NutritionFoodsService);

  private _state = computed(() => decodePlan(this._nutrition.planRecords()));
  readonly models = computed(() => this._state().models);

  day(date: string): PlanDay {
    return planFor(this._state(), date);
  }

  totals(date: string): NutritionTotals {
    return sumEntries(Object.values(this.day(date).meals).flat());
  }

  /** Itens da refeição que ainda não foram para o registro. */
  pending(date: string, meal: NutritionMealType): NutritionMealEntry[] {
    const logged = new Set(
      Object.values(this._nutrition.getDay(date)?.meals ?? {})
        .flat()
        .map((e) => e.id),
    );
    return this.day(date).meals[meal].filter(
      (item) => !logged.has(loggedPlanId(date, meal, item.id)),
    );
  }

  addItem(
    date: string,
    meal: NutritionMealType,
    food: NutritionFood,
    grams: number,
    scope: PlanScope,
  ): void {
    if (!Number.isFinite(grams) || grams < 1) return;
    const item = toItem(food, grams);
    this.setMeal(date, meal, [...this.day(date).meals[meal], item], scope);
  }

  setGrams(
    date: string,
    meal: NutritionMealType,
    itemId: string,
    grams: number,
    scope: PlanScope,
  ): void {
    if (!Number.isFinite(grams) || grams < 1) return;
    const next = this.day(date).meals[meal].map((e) =>
      e.id === itemId ? this.resize(e, grams) : e,
    );
    this.setMeal(date, meal, next, scope);
  }

  removeItem(
    date: string,
    meal: NutritionMealType,
    itemId: string,
    scope: PlanScope,
  ): void {
    const next = this.day(date).meals[meal].filter((e) => e.id !== itemId);
    this.setMeal(date, meal, next, scope);
  }

  setMeal(
    date: string,
    meal: NutritionMealType,
    items: NutritionMealEntry[],
    scope: PlanScope,
  ): void {
    this._write(setMealWrites(this._state(), date, meal, items, scope, newId));
  }

  setDay(date: string, meals: PlanMeals): void {
    this._write(setDayWrites(this._state(), date, meals));
  }

  conflicts(date: string, weekdays: number[]): PlanConflicts {
    return repeatConflicts(this._state(), date, weekdays);
  }

  repeat(date: string, weekdays: number[], mode: 'replace' | 'keep'): void {
    this._write(repeatWrites(this._state(), date, weekdays, mode, newId, Date.now()));
  }

  stopRepeat(date: string): void {
    this._write(stopRepeatWrites(this._state(), date, newId));
  }

  /** Datas com plano entre os `count` dias a partir de `start`. */
  plannedDates(start: string, count: number): string[] {
    return Array.from({ length: count }, (_, i) => addDays(start, i)).filter(
      (date) => this.day(date).hasPlan,
    );
  }

  /** Grava dias seguidos de uma vez e devolve como desfazer. */
  setDays(start: string, days: PlanMeals[], mode: 'replace' | 'keep'): () => void {
    const before = this._nutrition.planRecords();
    // Apagar o que não existe seria uma gravação à toa por refeição vazia.
    const writes = setDaysWrites(this._state(), start, days, mode).filter(
      ({ id, value }) => value || before.has(id),
    );
    const undo = writes.map(({ id }) => ({
      id,
      value: (before.get(id) as object | undefined) ?? null,
    }));
    this._write(writes);
    return () => this._write(undo);
  }

  /** Troca os alimentos do arquivo pelos da tabela do app; lista os que faltam. */
  resolveDays(imported: ImportedDay[]): { days: PlanMeals[]; missing: string[] } {
    const missing = new Set<string>();
    const days = imported.map((source) => {
      const meals = emptyMeals();
      for (const meal of NUTRITION_MEAL_TYPES) {
        for (const { foodId, name, grams } of source[meal]) {
          const food = this._foods.getById(foodId);
          if (food) meals[meal].push(toItem(food, grams));
          else missing.add(name);
        }
      }
      return meals;
    });
    return { days, missing: [...missing] };
  }

  /** O que comprar para a semana (domingo a sábado) da data. */
  shoppingList(date: string): ShoppingRow[] {
    const week = weekOf(date);
    const entries = week.flatMap((d) => Object.values(this.day(d).meals).flat());
    return buildShoppingList(entries, (id) => this._foods.getById(id)).map((item) => {
      const bought = this._state().bought.get(`${week[0]}:${item.key}`) ?? 0;
      // O plano mudou e agora pede mais: o item volta para a lista.
      return { ...item, bought, isDone: bought >= item.grams };
    });
  }

  setBought(date: string, item: ShoppingItem, isBought: boolean, today: string): void {
    const grams = isBought ? item.grams : null;
    const [week, currentWeek] = [weekOf(date)[0], weekOf(today)[0]];
    this._write(boughtWrites(this._state(), week, item.key, grams, currentWeek));
  }

  resize(item: NutritionMealEntry, grams: number): NutritionMealEntry {
    return resizeEntry(item, grams, this._foods.getById(item.foodId));
  }

  saveModel(name: string, date: string): void {
    const id = newId();
    this._write([modelWrite(id, { id, name, meals: this.day(date).meals })]);
  }

  removeModel(id: string): void {
    this._write([modelWrite(id, null)]);
  }

  /** Acrescenta ao registro; o que já está lá não é tocado. */
  confirm(date: string, confirmations: PlanConfirmation[]): void {
    for (const meal of NUTRITION_MEAL_TYPES) {
      const entries = confirmations
        .filter((c) => c.meal === meal && Number.isFinite(c.grams) && c.grams >= 1)
        .map(({ item, grams }) => ({
          ...this.resize(item, grams),
          id: loggedPlanId(date, meal, item.id),
        }));
      if (entries.length) this._nutrition.appendEntries(date, meal, entries);
    }
  }

  private _write(writes: PlanWrite[]): void {
    for (const { id, value } of writes) this._nutrition.writePlanRecord(id, value);
  }
}
