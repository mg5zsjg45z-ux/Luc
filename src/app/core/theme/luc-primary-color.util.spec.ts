import { LUC_PRIMARY_COLOR, resolveLucPrimaryColor } from './luc-primary-color.util';

describe('resolveLucPrimaryColor', () => {
  it('shows the old default Today blue as the new Luc blue', () => {
    expect(resolveLucPrimaryColor('#6495ED')).toBe(LUC_PRIMARY_COLOR);
    expect(resolveLucPrimaryColor('#6495ed')).toBe(LUC_PRIMARY_COLOR);
  });

  it('shows the old green Inbox colour as the Luc blue', () => {
    expect(resolveLucPrimaryColor('rgb(144, 187, 165)')).toBe(LUC_PRIMARY_COLOR);
  });

  it('keeps any colour the user picked', () => {
    expect(resolveLucPrimaryColor('#29a1aa')).toBe('#29a1aa');
  });

  it('keeps an empty colour empty', () => {
    expect(resolveLucPrimaryColor(undefined)).toBeUndefined();
  });

  it('is the cyberpunk blue', () => {
    expect(LUC_PRIMARY_COLOR).toBe('#3061f2');
  });
});
