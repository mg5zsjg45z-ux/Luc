/** Limit formula size before invoking the renderer. */
export const MAX_FORMULA_LENGTH = 4000;

export const matchInlineMath = (source: string): RegExpExecArray | null => {
  const match = /^\$(?![\s$])((?:\\[^\n]|[^\\$\n])+?)\$(?![\d$])/.exec(
    source.slice(0, MAX_FORMULA_LENGTH + 3),
  );
  return match && !/\s$/.test(match[1]) && match[1].length <= MAX_FORMULA_LENGTH
    ? match
    : null;
};
