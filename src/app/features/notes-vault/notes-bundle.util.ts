/**
 * Luc "Notas": export and import of many notes as one Markdown text file.
 * Every note keeps its `pasta:` line, so folders survive the round trip. Import
 * only adds notes: it never overwrites or deletes anything.
 */
const MARK = '<!--luc-nota-->';
const HEAD = '<!--luc-caderno 1-->';
const ESCAPED_MARK_RE = /^\\+<!--luc-nota-->$/;

const escapeLine = (line: string): string =>
  ESCAPED_MARK_RE.test(line) || line === MARK ? `\\${line}` : line;
const unescapeLine = (line: string): string =>
  ESCAPED_MARK_RE.test(line) ? line.slice(1) : line;

export const bundleNotes = (contents: readonly string[]): string =>
  [
    HEAD,
    ...contents.map((c) => `${MARK}\n${c.split('\n').map(escapeLine).join('\n')}`),
  ].join('\n');

/** Notes in a bundle; a file that is not a bundle is one note as it is. */
export const parseBundle = (text: string): string[] => {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  if (lines[0] !== HEAD) return text.trim() ? [text] : [];
  const out: string[] = [];
  let cur: string[] | null = null;
  const push = (): void => {
    if (cur) out.push(cur.map(unescapeLine).join('\n'));
  };
  for (const line of lines.slice(1)) {
    if (line === MARK) {
      push();
      cur = [];
    } else if (cur) {
      cur.push(line);
    }
  }
  push();
  return out.filter((c) => c.trim());
};

/** Contents not already present (same text), for a safe, repeatable import. */
export const newContents = (
  incoming: readonly string[],
  existing: readonly string[],
): string[] => {
  const have = new Set(existing);
  const out: string[] = [];
  for (const c of incoming) {
    if (have.has(c)) continue;
    have.add(c);
    out.push(c);
  }
  return out;
};
