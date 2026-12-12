import {
  buildPrintHtml,
  DEFAULT_NOTE_STYLE,
  markdownToPlainText,
  noteFileName,
  noteStyleVars,
  sanitizeNoteStyle,
  stepFontSize,
} from './note-style.util';

describe('note-style.util', () => {
  it('falls back to defaults for junk', () => {
    expect(sanitizeNoteStyle(null)).toEqual(DEFAULT_NOTE_STYLE);
    expect(
      sanitizeNoteStyle({ fontSize: 999, align: 'x', color: 'red', fontFamily: 'evil' }),
    ).toEqual(DEFAULT_NOTE_STYLE);
  });

  it('keeps valid values', () => {
    const s = sanitizeNoteStyle({
      fontSize: 20,
      lineHeight: 2,
      align: 'center',
      color: '#ff0000',
    });
    expect(s.fontSize).toBe(20);
    expect(s.align).toBe('center');
    expect(s.color).toBe('#ff0000');
  });

  it('builds css vars', () => {
    const v = noteStyleVars({ ...DEFAULT_NOTE_STYLE, align: 'right' });
    expect(v).toContain('--note-align:right');
    expect(v).toContain('--note-font-size:16px');
    expect(v).toContain('--note-color:inherit');
  });

  it('steps the font size', () => {
    expect(stepFontSize(16, 1)).toBe(18);
    expect(stepFontSize(16, -1)).toBe(14);
    expect(stepFontSize(28, 1)).toBe(28);
    expect(stepFontSize(12, -1)).toBe(12);
  });

  it('makes safe file names', () => {
    expect(noteFileName('a/b:c', 'md')).toBe('a b c.md');
    expect(noteFileName('', 'txt')).toBe('nota.txt');
  });

  it('strips markdown for plain text', () => {
    expect(markdownToPlainText('# Oi\n**negrito** e [[Nota]] [x](http://a)')).toBe(
      'Oi\nnegrito e Nota x',
    );
  });

  it('escapes the title in print html', () => {
    expect(buildPrintHtml('<b>', '<p>x</p>', DEFAULT_NOTE_STYLE)).toContain(
      '<title>&lt;b&gt;</title>',
    );
  });
});
