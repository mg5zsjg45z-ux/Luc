/**
 * Luc "Notas": callouts written as a quote whose first line is `[!tipo]`:
 *
 *   > [!dica] Título opcional
 *   > texto
 *
 * In the preview the quote becomes a coloured box. The note text is not
 * changed; other markdown apps just show a normal quote.
 */
export const CALLOUT_TYPES = ['nota', 'dica', 'aviso', 'perigo', 'exemplo'] as const;
export type CalloutType = (typeof CALLOUT_TYPES)[number];

const ALIASES: Record<string, CalloutType> = {
  note: 'nota',
  nota: 'nota',
  tip: 'dica',
  dica: 'dica',
  warning: 'aviso',
  aviso: 'aviso',
  danger: 'perigo',
  perigo: 'perigo',
  example: 'exemplo',
  exemplo: 'exemplo',
};

const MARKER_RE = /^\s*\[!([\p{L}]+)\]\s*/u;

/** The callout type a quote's first text starts with, and the text without the marker. */
export const parseCallout = (
  text: string,
): { type: CalloutType; rest: string } | null => {
  const m = text.match(MARKER_RE);
  if (!m) return null;
  const type = ALIASES[m[1].toLocaleLowerCase('pt-BR')];
  return type ? { type, rest: text.slice(m[0].length) } : null;
};
