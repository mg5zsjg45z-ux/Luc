import { LS } from '../../core/persistence/storage-keys.const';
import { loadFromRealLs, saveToRealLs } from '../../core/persistence/local-storage';
import { isPrintTemplate, PrintOptions, PrintTemplate } from './print-document';

type Preset = Omit<PrintOptions, 'date' | 'projectId' | 'firstDayOfWeek'>;
type Presets = Partial<Record<PrintTemplate, Preset>>;

export const defaultPrintOptions = (template: PrintTemplate, date: string): PrintOptions => ({
  template, date, mode: template === 'notes' ? 'blank' : 'hybrid', paper: 'A4',
  orientation: ['weekly', 'monthly', 'habits', 'annual'].includes(template) ? 'landscape' : 'portrait',
  style: 'minimal', includeCompleted: template === 'review', includeCalendar: true,
  firstDayOfWeek: 1, marginMm: 12, includeOverdue: true, includeSubtasks: true,
  includeNotes: true, notebookDays: 30, notebookLayout: 'weekly', notePages: 1,
  cover: true, binding: false,
});

const oneOf = <T extends string | number>(value: unknown, allowed: readonly T[], fallback: T): T =>
  allowed.includes(value as T) ? value as T : fallback;

export const sanitizePreset = (value: unknown, template: PrintTemplate): Preset | undefined => {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Partial<PrintOptions>;
  if (!isPrintTemplate(raw.template) || raw.template !== template) return undefined;
  return {
    template,
    mode: oneOf(raw.mode, ['blank', 'filled', 'hybrid'], 'hybrid'),
    paper: oneOf(raw.paper, ['A4', 'A5', 'Letter'], 'A4'),
    orientation: oneOf(raw.orientation, ['portrait', 'landscape'], 'portrait'),
    style: oneOf(raw.style, ['minimal', 'editorial', 'classic', 'modern'], 'minimal'),
    includeCompleted: raw.includeCompleted === true,
    includeCalendar: raw.includeCalendar !== false,
    includeOverdue: raw.includeOverdue !== false,
    includeSubtasks: raw.includeSubtasks !== false,
    includeNotes: raw.includeNotes !== false,
    marginMm: oneOf(raw.marginMm, [8, 12, 16] as const, 12),
    notebookDays: oneOf(raw.notebookDays, [7, 30, 90, 365] as const, 30),
    notebookLayout: oneOf<'weekly' | 'daily'>(raw.notebookLayout, ['weekly', 'daily'], 'weekly'),
    notePages: oneOf(raw.notePages, [1, 5, 10] as const, 1),
    cover: raw.cover !== false,
    binding: raw.binding === true,
  };
};

const readPresets = (): Presets => {
  try {
    const raw = loadFromRealLs(LS.PRINT_STUDIO_PRESETS);
    if (!raw || typeof raw !== 'object') return {};
    const result: Presets = {};
    for (const [key, value] of Object.entries(raw)) {
      if (isPrintTemplate(key)) {
        const preset = sanitizePreset(value, key);
        if (preset) result[key] = preset;
      }
    }
    return result;
  } catch { return {}; }
};

export const loadPrintPreset = (template: PrintTemplate): Preset | undefined => readPresets()[template];

export const savePrintPreset = (options: PrintOptions): void => {
  const preset = sanitizePreset(options, options.template);
  if (!preset) return;
  saveToRealLs(LS.PRINT_STUDIO_PRESETS, { ...readPresets(), [options.template]: preset });
};
