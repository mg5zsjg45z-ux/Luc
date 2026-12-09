export interface InsertResult {
  text: string;
  selectionStart: number;
  selectionEnd: number;
}

/**
 * Inserts dictated text at the cursor (replacing any selection). Adds a space
 * before it when the previous character is not already whitespace, and leaves
 * the cursor right after the inserted text.
 */
export const insertDictatedText = (
  text: string,
  selectionStart: number,
  selectionEnd: number,
  dictated: string,
): InsertResult => {
  const clean = dictated.replace(/\s+/g, ' ').trim();
  if (!clean) return { text, selectionStart, selectionEnd };
  const prev = selectionStart > 0 ? text[selectionStart - 1] : '';
  const needsSpace = prev !== '' && !/\s/.test(prev);
  const inserted = needsSpace ? ` ${clean}` : clean;
  const pos = selectionStart + inserted.length;
  return {
    text: text.substring(0, selectionStart) + inserted + text.substring(selectionEnd),
    selectionStart: pos,
    selectionEnd: pos,
  };
};
