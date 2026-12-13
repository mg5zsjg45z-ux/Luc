import { Injectable, signal } from '@angular/core';
import { LS } from '../persistence/storage-keys.const';

export type AppFont = 'sefira' | 'system' | 'serif' | 'mono';
export type AppTextSize = 'sm' | 'md' | 'lg' | 'xl';
export type AppDensity = 'compact' | 'normal' | 'roomy';
export type AppCorners = 'square' | 'normal' | 'round';

export type PremiumEffects = 'off' | 'soft' | 'medium' | 'high';

export interface AppearancePrefs {
  font: AppFont;
  textSize: AppTextSize;
  density: AppDensity;
  corners: AppCorners;
  reduceMotion: boolean;
  premiumEffects: PremiumEffects;
}

export const DEFAULT_APPEARANCE_PREFS: AppearancePrefs = {
  font: 'sefira',
  textSize: 'md',
  density: 'normal',
  corners: 'normal',
  reduceMotion: false,
  premiumEffects: 'medium',
};

const FONT_STACKS: Record<AppFont, string | null> = {
  // null = the default stack from _fonts.scss (Sofia Sans first)
  sefira: null,
  system:
    '-apple-system, BlinkMacSystemFont, "Segoe UI Variable Text", "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  serif: 'Georgia, "Times New Roman", Times, serif',
  mono: 'ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", "Courier New", monospace',
};

const TEXT_SCALE: Record<AppTextSize, number> = { sm: 0.9, md: 1, lg: 1.12, xl: 1.25 };
const DENSITY_SCALE: Record<AppDensity, number> = { compact: 0.8, normal: 1, roomy: 1.2 };
const CORNER_SCALE: Record<AppCorners, number> = { square: 0, normal: 1, round: 2 };

const BASE_FONT_SIZES: [string, number][] = [
  ['xs', 11],
  ['sm', 12],
  ['md', 14],
  ['lg', 16],
  ['xl', 18],
  ['2xl', 22],
  ['3xl', 28],
];
const BASE_SPACING: [string, number][] = [
  ['--s', 8],
  ['--s-half', 4],
  ['--s-quarter', 2],
  ['--s2', 16],
  ['--s3', 24],
  ['--s4', 32],
];
const BASE_RADII: [string, number][] = [
  ['--radius-xs', 4],
  ['--radius-sm', 6],
  ['--radius-md', 8],
  ['--radius-lg', 12],
  ['--radius-xl', 16],
];

const isOneOf = <T extends string>(v: unknown, allowed: readonly T[]): v is T =>
  typeof v === 'string' && (allowed as readonly string[]).includes(v);

/** Reads and validates stored prefs; unknown or broken data falls back to defaults. */
export const parseAppearancePrefs = (raw: string | null): AppearancePrefs => {
  const d = DEFAULT_APPEARANCE_PREFS;
  if (!raw) return { ...d };
  try {
    const o = JSON.parse(raw) as Partial<Record<keyof AppearancePrefs, unknown>>;
    return {
      font: isOneOf(o.font, ['sefira', 'system', 'serif', 'mono']) ? o.font : d.font,
      textSize: isOneOf(o.textSize, ['sm', 'md', 'lg', 'xl']) ? o.textSize : d.textSize,
      density: isOneOf(o.density, ['compact', 'normal', 'roomy']) ? o.density : d.density,
      corners: isOneOf(o.corners, ['square', 'normal', 'round']) ? o.corners : d.corners,
      reduceMotion: o.reduceMotion === true,
      premiumEffects: isOneOf(o.premiumEffects, ['off', 'soft', 'medium', 'high'])
        ? o.premiumEffects : d.premiumEffects,
    };
  } catch {
    return { ...d };
  }
};

/**
 * Personal look-and-feel settings (font, text size, spacing, corners, motion).
 * Device-local like the dark-mode choice: kept in localStorage and applied as
 * CSS variables on <html> at startup. Never synced.
 */
@Injectable({ providedIn: 'root' })
export class AppearancePrefsService {
  readonly prefs = signal<AppearancePrefs>(parseAppearancePrefs(this._read()));

  /** Applies the stored prefs. Called once at app start. */
  init(): void {
    this._apply(this.prefs());
  }

  update(patch: Partial<AppearancePrefs>): void {
    const next = { ...this.prefs(), ...patch };
    this.prefs.set(next);
    try {
      localStorage.setItem(LS.APPEARANCE_PREFS, JSON.stringify(next));
    } catch {
      // storage unavailable: the choice still applies for this session
    }
    this._apply(next);
  }

  reset(): void {
    this.update({ ...DEFAULT_APPEARANCE_PREFS });
  }

  private _read(): string | null {
    try {
      return localStorage.getItem(LS.APPEARANCE_PREFS);
    } catch {
      return null;
    }
  }

  private _apply(p: AppearancePrefs): void {
    const root = document.documentElement;
    const set = (k: string, v: string | null): void => {
      if (v === null) root.style.removeProperty(k);
      else root.style.setProperty(k, v);
    };

    set('--font-primary-stack', FONT_STACKS[p.font]);

    const textScale = TEXT_SCALE[p.textSize];
    for (const [k, px] of BASE_FONT_SIZES) {
      set(
        `--font-size-${k}`,
        p.textSize === 'md' ? null : `${Math.round(px * textScale * 10) / 10}px`,
      );
    }

    const densityScale = DENSITY_SCALE[p.density];
    for (const [k, px] of BASE_SPACING) {
      set(
        k,
        p.density === 'normal' ? null : `${Math.round(px * densityScale * 10) / 10}px`,
      );
    }

    const cornerScale = CORNER_SCALE[p.corners];
    for (const [k, px] of BASE_RADII) {
      set(k, p.corners === 'normal' ? null : `${px * cornerScale}px`);
    }

    const effects = {
      off: ['0%', '100%', '0px'],
      soft: ['8%', '98%', '6px'],
      medium: ['16%', '94%', '12px'],
      high: ['26%', '90%', '20px'],
    } as const;
    const [intensity, opacity, blur] = effects[p.premiumEffects] ?? effects.medium;
    set('--luc-premium-intensity', intensity);
    set('--luc-premium-opacity', opacity);
    set('--luc-premium-blur', blur);

    root.classList.toggle('sp-reduce-motion', p.reduceMotion);
  }
}
