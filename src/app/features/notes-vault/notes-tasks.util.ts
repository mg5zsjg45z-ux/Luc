/**
 * Luc "Notas": turning unchecked checklist lines (`- [ ] text`) into tasks. A
 * converted line gets a hidden marker with the task id, so converting again
 * never makes a second task for the same line.
 */
const OPEN_ITEM_RE = /^(\s*[-*+]\s+\[ \]\s+)(.*\S)\s*$/;
const MARKER_RE = /<!--\s*tarefa:([\w-]+)\s*-->/;

export interface ChecklistItem {
  /** Zero-based line in the text. */
  line: number;
  text: string;
}

/** Unchecked items not converted yet. Code fences are skipped. */
export const findConvertibleItems = (content: string): ChecklistItem[] => {
  const out: ChecklistItem[] = [];
  let inFence = false;
  (content || '').split('\n').forEach((raw, line) => {
    const l = raw.replace(/\r$/, '');
    if (/^\s*```/.test(l)) {
      inFence = !inFence;
      return;
    }
    if (inFence || MARKER_RE.test(l)) return;
    const m = l.match(OPEN_ITEM_RE);
    if (m) out.push({ line, text: m[2].trim() });
  });
  return out;
};

/** Writes each task id after its line (`ids[i]` belongs to `items[i]`). */
export const markConverted = (
  content: string,
  items: readonly ChecklistItem[],
  ids: readonly string[],
): string => {
  const lines = content.split('\n');
  items.forEach((item, i) => {
    const raw = lines[item.line];
    const cr = raw.endsWith('\r') ? '\r' : '';
    lines[item.line] = `${raw.replace(/\r$/, '')} <!-- tarefa:${ids[i]} -->${cr}`;
  });
  return lines.join('\n');
};
