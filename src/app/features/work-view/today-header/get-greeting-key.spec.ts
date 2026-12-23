import { T } from '../../../t.const';
import { getGreetingKey } from './get-greeting-key';

describe('getGreetingKey', () => {
  it('greets according to the hour', () => {
    expect(getGreetingKey(5)).toBe(T.WW.GREETING_MORNING);
    expect(getGreetingKey(11)).toBe(T.WW.GREETING_MORNING);
    expect(getGreetingKey(12)).toBe(T.WW.GREETING_AFTERNOON);
    expect(getGreetingKey(17)).toBe(T.WW.GREETING_AFTERNOON);
    expect(getGreetingKey(18)).toBe(T.WW.GREETING_EVENING);
    expect(getGreetingKey(4)).toBe(T.WW.GREETING_EVENING);
  });
});
