import { T } from '../../../t.const';

export const getGreetingKey = (hour: number): string => {
  if (hour >= 5 && hour < 12) return T.WW.GREETING_MORNING;
  if (hour >= 12 && hour < 18) return T.WW.GREETING_AFTERNOON;
  return T.WW.GREETING_EVENING;
};
