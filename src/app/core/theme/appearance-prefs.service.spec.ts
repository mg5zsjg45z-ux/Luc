import { TestBed } from '@angular/core/testing';
import { AppearancePrefsService, parseAppearancePrefs } from './appearance-prefs.service';
import { LS } from '../persistence/storage-keys.const';

describe('AppearancePrefsService', () => {
  beforeEach(() => {
    localStorage.removeItem(LS.APPEARANCE_PREFS);
    document.documentElement.removeAttribute('style');
    document.documentElement.classList.remove('sp-reduce-motion');
  });

  it('defaults to the Sefira font and normal sizes', () => {
    expect(parseAppearancePrefs(null)).toEqual({
      font: 'sefira',
      textSize: 'md',
      density: 'normal',
      corners: 'normal',
      reduceMotion: false,
      premiumEffects: 'medium',
    });
  });

  it('ignores broken or unknown stored values', () => {
    expect(parseAppearancePrefs('{nope').font).toBe('sefira');
    expect(parseAppearancePrefs('{"font":"x","textSize":"lg"}')).toEqual(
      jasmine.objectContaining({ font: 'sefira', textSize: 'lg' }),
    );
  });

  it('persists and applies changes as CSS variables', () => {
    const s = TestBed.inject(AppearancePrefsService);
    s.update({ textSize: 'xl', corners: 'square', reduceMotion: true, font: 'mono' });
    const root = document.documentElement;
    expect(root.style.getPropertyValue('--font-size-md')).toBe('17.5px');
    expect(root.style.getPropertyValue('--radius-md')).toBe('0px');
    expect(root.style.getPropertyValue('--font-primary-stack')).toContain('monospace');
    expect(root.classList.contains('sp-reduce-motion')).toBe(true);
    expect(JSON.parse(localStorage.getItem(LS.APPEARANCE_PREFS) as string).font).toBe(
      'mono',
    );
  });

  it('keeps existing preferences and disables premium effects on demand', () => {
    expect(parseAppearancePrefs('{"font":"mono"}').premiumEffects).toBe('medium');
    expect(parseAppearancePrefs('{"premiumEffects":"unknown"}').premiumEffects).toBe('medium');
    const s = TestBed.inject(AppearancePrefsService);
    s.update({ premiumEffects: 'off' });
    const root = document.documentElement;
    expect(root.style.getPropertyValue('--luc-premium-intensity')).toBe('0%');
    expect(root.style.getPropertyValue('--luc-premium-opacity')).toBe('100%');
    expect(root.style.getPropertyValue('--luc-premium-blur')).toBe('0px');
  });

  it('reset removes the overrides', () => {
    const s = TestBed.inject(AppearancePrefsService);
    s.update({ textSize: 'xl', font: 'serif' });
    s.reset();
    expect(document.documentElement.style.getPropertyValue('--font-size-md')).toBe('');
    expect(document.documentElement.style.getPropertyValue('--font-primary-stack')).toBe(
      '',
    );
  });
});
