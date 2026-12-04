import { DOCUMENT } from '@angular/common';
import { effect, inject, Injectable, signal } from '@angular/core';
import { CustomThemeService } from '../../core/theme/custom-theme.service';
import { TaskWidgetConfig } from './global-config.model';
import { IS_ELECTRON } from '../../app.constants';
import { Log } from '../../core/log';
import { IPC } from '../../../../electron/shared-with-frontend/ipc-events.const';

/** Only the settings the widget's own buttons may change. */
const sanitizeWidgetPatch = (patch: unknown): Partial<TaskWidgetConfig> | null => {
  if (!patch || typeof patch !== 'object') return null;
  const p = patch as Record<string, unknown>;
  const result: { isCollapsed?: boolean; isEnabled?: boolean } = {};
  if (typeof p['isCollapsed'] === 'boolean') result.isCollapsed = p['isCollapsed'];
  if (typeof p['isEnabled'] === 'boolean') result.isEnabled = p['isEnabled'];
  return Object.keys(result).length ? result : null;
};

const STORAGE_KEY = 'sp_task_widget_settings';

// Luc: the widget is the "mini assistente" and is on by default.
const DEFAULT_TASK_WIDGET_CONFIG: Required<TaskWidgetConfig> = {
  isEnabled: true,
  isAlwaysShow: false,
  opacity: 95,
  isAlwaysOnTop: true,
  isShowAssistant: true,
  isShowNext: true,
  isCollapsed: false,
  size: 'normal',
};

/**
 * The task widget settings live in localStorage rather than the synced global
 * config because OS behavior (window dragging/resizing, transparency support)
 * differs enough between platforms that one shared value across machines makes
 * little sense.
 */
@Injectable({ providedIn: 'root' })
export class TaskWidgetSettingsService {
  private readonly _settings = signal<Required<TaskWidgetConfig>>(
    this._loadFromStorage(),
  );
  readonly settings = this._settings.asReadonly();
  private _document = inject(DOCUMENT);
  private _customThemeService = inject(CustomThemeService);

  constructor() {
    if (IS_ELECTRON) {
      this._notifyElectron(this._settings());
      // The widget follows the chosen theme: re-read colors whenever a theme is applied.
      effect(() => {
        this._customThemeService.appliedThemeVersion();
        this._sendThemeColors();
      });
      // Buttons on the widget itself (minimize, hide) ask us to change a setting.
      window.ea?.on(IPC.TASK_WIDGET_PATCH_SETTINGS, (patch: unknown) => {
        const safe = sanitizeWidgetPatch(patch);
        if (safe) {
          this.update(safe);
        }
      });
    }
  }

  update(partial: Partial<TaskWidgetConfig>): void {
    const next: Required<TaskWidgetConfig> = { ...this._settings(), ...partial };
    this._settings.set(next);
    this._persistToStorage(next);
    if (IS_ELECTRON) {
      this._notifyElectron(next);
    }
  }

  private _loadFromStorage(): Required<TaskWidgetConfig> {
    if (typeof localStorage === 'undefined') {
      return { ...DEFAULT_TASK_WIDGET_CONFIG };
    }
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_TASK_WIDGET_CONFIG };
      const parsed = JSON.parse(raw) as Partial<TaskWidgetConfig>;
      return { ...DEFAULT_TASK_WIDGET_CONFIG, ...parsed };
    } catch (e) {
      Log.err('Failed to read task widget settings from localStorage', e);
      return { ...DEFAULT_TASK_WIDGET_CONFIG };
    }
  }

  private _sendThemeColors(): void {
    const cs = getComputedStyle(this._document.body);
    const read = (name: string, fallback: string): string =>
      cs.getPropertyValue(name).trim() || fallback;
    window.ea?.updateTaskWidgetTheme({
      primary: read('--palette-primary-500', ''),
      contrast: read('--palette-primary-contrast-500', ''),
      accent: read('--palette-accent-500', ''),
      accentContrast: read('--palette-accent-contrast-500', ''),
    });
  }

  private _persistToStorage(value: Required<TaskWidgetConfig>): void {
    if (typeof localStorage === 'undefined') return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
    } catch (e) {
      Log.err('Failed to persist task widget settings to localStorage', e);
    }
  }

  private _notifyElectron(value: Required<TaskWidgetConfig>): void {
    if (typeof window === 'undefined' || !window.ea) return;
    window.ea.updateTaskWidgetSettings(value);
  }
}
