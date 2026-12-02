import { shouldAutoWipe, WEB_AUTO_WIPE_IDLE_MINUTES } from './web-auto-wipe.service';

describe('shouldAutoWipe', () => {
  const MIN = 60 * 1000;

  it('does not erase before the idle time', () => {
    expect(shouldAutoWipe((WEB_AUTO_WIPE_IDLE_MINUTES - 1) * MIN, true)).toBe(false);
  });

  it('erases after the idle time when sync is on', () => {
    expect(shouldAutoWipe((WEB_AUTO_WIPE_IDLE_MINUTES + 1) * MIN, true)).toBe(true);
  });

  it('never erases when sync is off', () => {
    expect(shouldAutoWipe(60 * MIN, false)).toBe(false);
  });
});
