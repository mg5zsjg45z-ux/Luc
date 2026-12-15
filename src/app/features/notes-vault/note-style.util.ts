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

/**
 * Prepare already sanitized Markdown for the standalone print document.
 * The iframe does not load the app's KaTeX stylesheet: keep native MathML
 * rather than printing both KaTeX's visual and accessibility representations.
 */
export const prepareNotePrintBody = (html: string, doc: Document): string => {
  const template = doc.createElement('template');
  template.innerHTML = html;
  for (const formula of Array.from(template.content.querySelectorAll('.katex'))) {
    const math = formula.querySelector('.katex-mathml math');
    if (math) formula.replaceWith(math);
  }
  // Task-list boxes are Material Icons ligatures; the print page has no icon
  // font, so they would print as the words "check_box_outline_blank".
  for (const box of Array.from(
    template.content.querySelectorAll('li.checkbox-wrapper > .checkbox.material-icons'),
  )) {
    const mark = doc.createElement('span');
    mark.className = 'print-checkbox';
    mark.textContent = box.textContent?.trim() === 'check_box' ? '☑' : '☐';
    box.replaceWith(mark);
  }
  for (const image of Array.from(template.content.querySelectorAll('img'))) {
    const src = image.getAttribute('src') ?? '';
    if (/^(?:unsafe:)?indexeddb:\/\/clipboard-images\//.test(src) ||
        /^(?:unsafe:)?file:\/\/\/.*\/clipboard-images\//.test(src)) {
      const missing = doc.createElement('span');
      missing.textContent = '[' + (image.alt || 'Imagem') + ': indisponível neste dispositivo]';
      image.replaceWith(missing);
    } else {
      image.loading = 'eager';
    }
  }
  return template.innerHTML;
};

/** Standalone HTML page of a rendered note, used to print / save as PDF. */
export const buildPrintHtml = (title: string, bodyHtml: string, s: NoteStyle): string =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>
<style>
body{margin:24px;font-family:${s.fontFamily || 'system-ui, sans-serif'};font-size:${s.fontSize}px;line-height:${s.lineHeight};text-align:${s.align};color:#000;}
img{max-width:100%;height:auto;break-inside:avoid}math[display="block"]{display:block;text-align:center;margin:0.75em 0}pre,code{font-family:monospace;white-space:pre-wrap}
table{border-collapse:collapse}td,th{border:1px solid #888;padding:4px 8px}
blockquote{border-left:3px solid #888;margin-left:0;padding-left:12px}
li.checkbox-wrapper{list-style:none}li.checkbox-wrapper.done .checkbox-label{text-decoration:line-through;color:#555}.print-checkbox{margin-left:-1.2em;display:inline-block;width:1.2em}
</style></head><body>${bodyHtml}</body></html>`;

/** Names Windows refuses for a file, even with an extension ("con.md"). */
const WINDOWS_RESERVED_NAME = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

/** A safe file name from the note title (also valid on Windows). */
export const noteFileName = (title: string, ext: string): string => {
  let base = (title || 'nota')
    .replace(/[\\/:*?"<>|\p{Cc}]+/gu, ' ')
    .trim()
    .slice(0, 60)
    // Windows drops trailing dots and spaces, which can change the name.
    .replace(/[. ]+$/, '');
  if (WINDOWS_RESERVED_NAME.test(base)) base = `${base}_`;
  return `${base || 'nota'}.${ext}`;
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
// Text colour, like in Word. Stored in the note as `<font color="#rrggbb">`:
// plain HTML that Angular's sanitizer keeps, so the preview, printing and the
// editor all show it without any new syntax. Spans never nest: every change
// rebuilds the colour runs, so a recolour splits or merges them cleanly.
// ---------------------------------------------------------------------------

export const FONT_COLOR_RE = /<font color="(#[0-9a-fA-F]{6})">([\s\S]*?)<\/font>/g;
const CLOSE = '</font>';
const COLOR_VALUE_RE = /^#[0-9a-fA-F]{6}$/;
const openTag = (color: string): string => `<font color="${color}">`;

export interface TextTransformResult {
  text: string;
  selectionStart: number;
  selectionEnd: number;
}

interface ColorSpan {
  from: number;
  to: number;
  innerFrom: number;
  innerTo: number;
  color: string;
}

const findSpans = (text: string): ColorSpan[] =>
  [...text.matchAll(FONT_COLOR_RE)].map((m) => ({
    from: m.index,
    to: m.index + m[0].length,
    innerFrom: m.index + m[0].length - CLOSE.length - m[2].length,
    innerTo: m.index + m[0].length - CLOSE.length,
    color: m[1].toLowerCase(),
  }));

/** Colour of the text at the caret ('' = the theme's colour). */
export const colorAt = (text: string, pos: number): string =>
  findSpans(text).find((sp) => sp.innerFrom <= pos && pos <= sp.innerTo)?.color ?? '';

/**
 * Sets the colour of the selection ('' = automatic). With no selection the
 * colour applies to what is typed next: an empty span is opened at the caret
 * (splitting a span the caret is inside) and the caret placed in it.
 */
export const applyTextColor = (
  text: string,
  start: number,
  end: number,
  rawColor: string,
): TextTransformResult => {
  const color = rawColor.toLowerCase();
  if (color && !COLOR_VALUE_RE.test(color)) {
    return { text, selectionStart: start, selectionEnd: end };
  }
  return start === end
    ? colorAtCaret(text, start, color)
    : colorRange(text, start, end, color);
};

const caretAt = (text: string, pos: number): TextTransformResult => ({
  text,
  selectionStart: pos,
  selectionEnd: pos,
});

const colorAtCaret = (text: string, pos: number, color: string): TextTransformResult => {
  const ctx = findSpans(text).find((sp) => sp.innerFrom <= pos && pos <= sp.innerTo);
  const insertAt = (
    at: number,
    insert: string,
    caretOffset: number,
  ): TextTransformResult =>
    caretAt(text.slice(0, at) + insert + text.slice(at), at + caretOffset);
  if (!ctx) {
    return color
      ? insertAt(pos, openTag(color) + CLOSE, openTag(color).length)
      : caretAt(text, pos);
  }
  if (ctx.color === color) return caretAt(text, pos);
  if (ctx.innerFrom === ctx.innerTo) {
    // Empty span the caret sits in: change or drop its colour.
    const next = color ? openTag(color) + CLOSE : '';
    return caretAt(
      text.slice(0, ctx.from) + next + text.slice(ctx.to),
      ctx.from + (color ? openTag(color).length : 0),
    );
  }
  if (pos === ctx.innerFrom) {
    return color
      ? insertAt(ctx.from, openTag(color) + CLOSE, openTag(color).length)
      : caretAt(text, ctx.from);
  }
  if (pos === ctx.innerTo) {
    return color
      ? insertAt(ctx.to, openTag(color) + CLOSE, openTag(color).length)
      : caretAt(text, ctx.to);
  }
  // Strictly inside: close the old span, open the new one, reopen the old one.
  const reopen = openTag(ctx.color);
  const mid = color ? openTag(color) + CLOSE : '';
  return insertAt(
    pos,
    CLOSE + mid + reopen,
    CLOSE.length + (color ? openTag(color).length : 0),
  );
};

const colorRange = (
  text: string,
  start: number,
  end: number,
  color: string,
): TextTransformResult => {
  const spans = findSpans(text);
  // Plain text (tags removed) with one colour per character.
  let plain = '';
  const colors: string[] = [];
  let cursor = 0;
  const take = (to: number, c: string): void => {
    const piece = text.slice(cursor, to);
    plain += piece;
    for (let k = 0; k < piece.length; k++) colors.push(c);
  };
  for (const sp of spans) {
    take(sp.from, '');
    cursor = sp.innerFrom;
    take(sp.innerTo, sp.color);
    cursor = sp.to;
  }
  take(text.length, '');
  const toPlain = (pos: number): number => {
    let removed = 0;
    for (const sp of spans) {
      removed += Math.max(0, Math.min(pos, sp.innerFrom) - sp.from);
      removed += Math.max(0, Math.min(pos, sp.to) - sp.innerTo);
    }
    return pos - removed;
  };
  const ps = toPlain(start);
  const pe = toPlain(end);
  if (pe <= ps) return caretAt(text, start);
  for (let k = ps; k < pe; k++) colors[k] = color;

  let out = '';
  const rawIdx: number[] = [];
  for (let a = 0; a < plain.length; ) {
    let b = a;
    while (b < plain.length && colors[b] === colors[a]) b++;
    if (colors[a]) out += openTag(colors[a]);
    for (let k = a; k < b; k++) rawIdx[k] = out.length + (k - a);
    out += plain.slice(a, b);
    if (colors[a]) out += CLOSE;
    a = b;
  }
  return {
    text: out,
    selectionStart: rawIdx[ps],
    selectionEnd: rawIdx[pe - 1] + 1,
  };
};
