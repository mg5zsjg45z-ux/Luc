export type NutritionSex = 'M' | 'F';
export type NutritionGoal = 'lose' | 'maintain' | 'gain';
export type NutritionActivityLevel =
  | 'sedentary'
  | 'light'
  | 'moderate'
  | 'high'
  | 'extreme';
export type NutritionMealType = 'breakfast' | 'lunch' | 'snack' | 'dinner' | 'supper';

export const NUTRITION_MEAL_TYPES: readonly NutritionMealType[] = [
  'breakfast',
  'lunch',
  'snack',
  'dinner',
  'supper',
];

/** Medida caseira: nome + gramas (ou ml ≈ g). */
export type NutritionMeasure = readonly [label: string, grams: number];

/** Linha compacta da TACO: id, categoria, nome, kcal, P, G, C, fibra, medidas (por 100 g). */
export type NutritionFoodRow = readonly [
  id: string,
  categoryId: number,
  name: string,
  kcal: number,
  protein: number,
  fat: number,
  carbs: number,
  fiber: number,
  measures: readonly NutritionMeasure[],
];

/** Valores nutricionais por 100 g. */
export interface NutritionFood {
  id: string;
  name: string;
  categoryId?: number;
  isCustom?: boolean;
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  fiber: number;
  measures: readonly NutritionMeasure[];
}

export interface NutritionProfile {
  sex: NutritionSex;
  /** AAAA-MM-DD */
  birthDate: string;
  heightCm: number;
  activityLevel: NutritionActivityLevel;
  goal: NutritionGoal;
  proteinGPerKg: number;
  fatGPerKg: number;
  waterMlPerKg: number;
  /** Peso desejado, opcional: usado na previsão das Estatísticas. */
  goalWeightKg?: number;
}

/** Alimento lançado numa refeição; guarda os valores já calculados (histórico estável). */
export interface NutritionMealEntry {
  id: string;
  foodId: string;
  name: string;
  grams: number;
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  fiber?: number;
}

export interface NutritionDayLog {
  /** AAAA-MM-DD */
  date: string;
  weightKg?: number;
  waterMl?: number;
  exerciseKcal?: number;
  meals?: Partial<Record<NutritionMealType, NutritionMealEntry[]>>;
}

export interface NutritionTotals {
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  fiber: number;
}

export interface NutritionTargets {
  bmr: number;
  tdee: number;
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
  waterMl: number;
  isFloorApplied: boolean;
}

export const DEFAULT_NUTRITION_PROFILE: NutritionProfile = {
  sex: 'M',
  birthDate: '',
  heightCm: 0,
  activityLevel: 'light',
  goal: 'maintain',
  proteinGPerKg: 1.6,
  fatGPerKg: 0.8,
  waterMlPerKg: 35,
};
