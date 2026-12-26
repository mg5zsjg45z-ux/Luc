const TABLE_SEPARATOR_RE = /^\s*\|?(\s*:?-+:?\s*\|)+(\s*:?-+:?\s*)?$/;

/**
 * The first `length` characters of a note for its card preview. A cut that would
 * land inside a table moves to the end of that row (and past the `|---|` line),
 * otherwise the card shows the raw pipes instead of a table.
 */
export const shortenNote = (content: string, length: number): string => {
  const lines = content.split('\n');
  let start = 0;
  let tableStart = -1;
  for (let i = 0; i < lines.length; i++) {
    const end = start + lines[i].length;
    if (tableStart < 0 && TABLE_SEPARATOR_RE.test(lines[i + 1] ?? '')) {
      tableStart = i;
    } else if (tableStart >= 0 && !lines[i].includes('|')) {
      tableStart = -1;
    }
    if (end >= length) {
      if (tableStart < 0) break;
      return lines.slice(0, Math.max(i, tableStart + 1) + 1).join('\n');
    }
    start = end + 1;
  }
  return content.slice(0, length);
};
