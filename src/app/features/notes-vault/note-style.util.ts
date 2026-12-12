/**
 * Caderno: how note text looks (font, size, spacing, alignment, colour).
 * Kept per device in localStorage so the markdown content and the synced
 * Note model stay unchanged.
 */

export type NoteAlign = 'left' | 'center' | 'right';

export interface NoteStyle {
  fontFamily: string;
  fontSize: number;
  lineHeight: number;
  align: NoteAlign;
}

export const NOTE_STYLE_KEY = 'caderno.estilo';

export const NOTE_FONTS: { label: string; value: string }[] = [
  { label: 'Padrão', value: '' },
  { label: 'Serifa', value: 'Georgia, "Times New Roman", serif' },
  { label: 'Sem serifa', value: 'Arial, Helvetica, sans-serif' },
  { label: 'Monoespaçada', value: '"Courier New", Consolas, monospace' },
  { label: 'Manuscrita', value: '"Segoe Print", "Bradley Hand", cursive' },
];
export const NOTE_FONT_SIZES = [12, 14, 16, 18, 20, 24, 28];
export const NOTE_LINE_HEIGHTS = [1, 1.25, 1.5, 1.75, 2, 2.5];
export const NOTE_ALIGNS: NoteAlign[] = ['left', 'center', 'right'];

export const DEFAULT_NOTE_STYLE: NoteStyle = {
  fontFamily: '',
  fontSize: 16,
  lineHeight: 1.5,
  align: 'left',
};

/** Accepts anything stored on disk; invalid parts fall back to the defaults. */
export const sanitizeNoteStyle = (raw: unknown): NoteStyle => {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const num = (v: unknown, min: number, max: number, d: number): number =>
    typeof v === 'number' && v >= min && v <= max ? v : d;
  return {
    fontFamily: NOTE_FONTS.some((f) => f.value === r['fontFamily'])
      ? (r['fontFamily'] as string)
      : DEFAULT_NOTE_STYLE.fontFamily,
    fontSize: num(r['fontSize'], 8, 48, DEFAULT_NOTE_STYLE.fontSize),
    lineHeight: num(r['lineHeight'], 1, 3, DEFAULT_NOTE_STYLE.lineHeight),
    align: NOTE_ALIGNS.includes(r['align'] as NoteAlign)
      ? (r['align'] as NoteAlign)
      : DEFAULT_NOTE_STYLE.align,
  };
};

export const readNoteStyle = (): NoteStyle => {
  try {
    return sanitizeNoteStyle(JSON.parse(localStorage.getItem(NOTE_STYLE_KEY) ?? '{}'));
  } catch {
    return { ...DEFAULT_NOTE_STYLE };
  }
};

export const writeNoteStyle = (style: NoteStyle): void => {
  try {
    localStorage.setItem(NOTE_STYLE_KEY, JSON.stringify(style));
  } catch {
    // Keep the style for this session when storage is unavailable.
  }
};

/** Inline CSS (custom properties) for a wrapper; empty values keep the theme's look. */
export const noteStyleVars = (s: NoteStyle): string =>
  [
    `--note-font-family:${s.fontFamily || 'inherit'}`,
    `--note-font-size:${s.fontSize}px`,
    `--note-line-height:${s.lineHeight}`,
    `--note-align:${s.align}`,
  ].join(';');

/** Next size in NOTE_FONT_SIZES (or clamped step when not on the list). */
export const stepFontSize = (current: number, dir: 1 | -1): number => {
  const sizes = NOTE_FONT_SIZES;
  if (dir === 1) return sizes.find((s) => s > current) ?? sizes[sizes.length - 1];
  return [...sizes].reverse().find((s) => s < current) ?? sizes[0];
};

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Standalone HTML page of a rendered note, used to print / save as PDF. */
export const buildPrintHtml = (title: string, bodyHtml: string, s: NoteStyle): string =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
body{margin:24px;font-family:${s.fontFamily || 'system-ui, sans-serif'};font-size:${s.fontSize}px;line-height:${s.lineHeight};text-align:${s.align};color:#000;}
img{max-width:100%}pre,code{font-family:monospace;white-space:pre-wrap}
table{border-collapse:collapse}td,th{border:1px solid #888;padding:4px 8px}
blockquote{border-left:3px solid #888;margin-left:0;padding-left:12px}
</style></head><body>${bodyHtml}</body></html>`;

/** A safe file name from the note title. */
export const noteFileName = (title: string, ext: string): string => {
  const base =
    (title || 'nota')
      .replace(/[\\/:*?"<>|\n\r]+/g, ' ')
      .trim()
      .slice(0, 60) || 'nota';
  return `${base}.${ext}`;
};

/** Markdown as plain text: syntax characters removed, links keep their label. */
export const markdownToPlainText = (md: string): string =>
  md
    .replace(/```[^\n]*\n?/g, '')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/^\s{0,3}#{1,6}\s+/gm, '')
    .replace(/^\s{0,3}>\s?/gm, '')
    .replace(/(\*\*|__|~~)(.+?)\1/g, '$2')
    .replace(/(\*|_)(.+?)\1/g, '$2')
    .replace(/`([^`\n]+)`/g, '$1');

// ---------------------------------------------------------------------------
// Text colour of a selection. Stored in the note as `<font color="#rrggbb">`:
// plain HTML that Angular's sanitizer keeps, so the preview, printing and the
// editor all show it without any new syntax.
// ---------------------------------------------------------------------------

export const FONT_COLOR_RE = /<font color="(#[0-9a-fA-F]{6})">([\s\S]*?)<\/font>/g;
const OPEN_RE = /<font color="#[0-9a-fA-F]{6}">$/;
const CLOSE = '</font>';
const COLOR_VALUE_RE = /^#[0-9a-fA-F]{6}$/;

interface TextTransformResult {
  text: string;
  selectionStart: number;
  selectionEnd: number;
}

/**
 * Colours the selected text. A selection that already sits inside a colour
 * tag only swaps the colour; no selection changes nothing.
 */
export const applyTextColor = (
  text: string,
  start: number,
  end: number,
  color: string,
): TextTransformResult => {
  const unchanged = { text, selectionStart: start, selectionEnd: end };
  if (!COLOR_VALUE_RE.test(color) || start === end) return unchanged;
  const open = `<font color="${color.toLowerCase()}">`;
  const before = text.slice(0, start);
  const m = before.match(OPEN_RE);
  if (m && text.slice(end, end + CLOSE.length) === CLOSE) {
    const from = start - m[0].length;
    return {
      text: text.slice(0, from) + open + text.slice(start),
      selectionStart: from + open.length,
      selectionEnd: from + open.length + (end - start),
    };
  }
  return {
    text: before + open + text.slice(start, end) + CLOSE + text.slice(end),
    selectionStart: start + open.length,
    selectionEnd: end + open.length,
  };
};

/** Removes colour tags that touch the selection (all of them when none). */
export const clearTextColor = (
  text: string,
  start: number,
  end: number,
): TextTransformResult => {
  let out = '';
  let last = 0;
  let selStart = start;
  let selEnd = end;
  for (const m of text.matchAll(FONT_COLOR_RE)) {
    const from = m.index;
    const to = from + m[0].length;
    if (to < start || from > end) continue;
    const openLen = m[0].length - m[2].length - CLOSE.length;
    out += text.slice(last, from) + m[2];
    last = to;
    if (start > from) selStart -= Math.min(start, from + openLen) - from;
    if (end > from) selEnd -= Math.min(end, from + openLen) - from;
    if (start >= to) selStart -= CLOSE.length;
    if (end >= to) selEnd -= CLOSE.length;
  }
  out += text.slice(last);
  return { text: out, selectionStart: selStart, selectionEnd: selEnd };
};
