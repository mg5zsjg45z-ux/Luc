import { T } from '../../t.const';

/** Intensidades (MET) do Compêndio de Atividades Físicas, valores típicos. */
export const NUTRITION_EXERCISE_TYPES = [
  { id: 'WALK', met: 3.5, label: T.NUTRITION.EXERCISE_TYPE.WALK },
  { id: 'RUN', met: 9.8, label: T.NUTRITION.EXERCISE_TYPE.RUN },
  { id: 'BIKE', met: 7.5, label: T.NUTRITION.EXERCISE_TYPE.BIKE },
  { id: 'WEIGHTS', met: 5, label: T.NUTRITION.EXERCISE_TYPE.WEIGHTS },
  { id: 'SWIM', met: 7, label: T.NUTRITION.EXERCISE_TYPE.SWIM },
  { id: 'HIIT', met: 8, label: T.NUTRITION.EXERCISE_TYPE.HIIT },
  { id: 'SPORT', met: 6.5, label: T.NUTRITION.EXERCISE_TYPE.SPORT },
] as const;
