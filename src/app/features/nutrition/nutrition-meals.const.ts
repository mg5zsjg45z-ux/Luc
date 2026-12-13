import { T } from '../../t.const';
import { NutritionMealType } from './nutrition.model';

export const MEAL_LABELS: Record<NutritionMealType, string> = {
  breakfast: T.NUTRITION.MEAL.BREAKFAST,
  lunch: T.NUTRITION.MEAL.LUNCH,
  snack: T.NUTRITION.MEAL.SNACK,
  dinner: T.NUTRITION.MEAL.DINNER,
  supper: T.NUTRITION.MEAL.SUPPER,
};
