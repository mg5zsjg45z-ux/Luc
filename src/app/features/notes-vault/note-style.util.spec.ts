import { SecurityContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DomSanitizer } from '@angular/platform-browser';
import {
  applyTextColor,
  clearTextColor,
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
    expect(sanitizeNoteStyle({ fontSize: 999, align: 'x', fontFamily: 'evil' })).toEqual(
      DEFAULT_NOTE_STYLE,
    );
  });

  it('keeps valid values', () => {
    const s = sanitizeNoteStyle({
      fontSize: 20,
      lineHeight: 2,
      align: 'center',
    });
    expect(s.fontSize).toBe(20);
    expect(s.align).toBe('center');
  });

  it('builds css vars', () => {
    const v = noteStyleVars({ ...DEFAULT_NOTE_STYLE, align: 'right' });
    expect(v).toContain('--note-align:right');
    expect(v).toContain('--note-font-size:16px');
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

  describe('text color', () => {
    it('colors only the selection', () => {
      const r = applyTextColor('um dois três', 3, 7, '#FF0000');
      expect(r.text).toBe('um <font color="#ff0000">dois</font> três');
      expect(r.text.slice(r.selectionStart, r.selectionEnd)).toBe('dois');
    });

    it('does nothing without a selection or with a bad color', () => {
      expect(applyTextColor('abc', 1, 1, '#ff0000').text).toBe('abc');
      expect(applyTextColor('abc', 0, 2, 'red').text).toBe('abc');
    });

    it('swaps the color of an already colored selection', () => {
      const once = applyTextColor('um dois', 3, 7, '#ff0000');
      const twice = applyTextColor(
        once.text,
        once.selectionStart,
        once.selectionEnd,
        '#00ff00',
      );
      expect(twice.text).toBe('um <font color="#00ff00">dois</font>');
    });

    it('clears colors touching the selection', () => {
      const once = applyTextColor('um dois', 3, 7, '#ff0000');
      const r = clearTextColor(once.text, once.selectionStart, once.selectionEnd);
      expect(r.text).toBe('um dois');
      expect(r.text.slice(r.selectionStart, r.selectionEnd)).toBe('dois');
    });

    it('survives the markdown sanitizer', () => {
      const html = TestBed.inject(DomSanitizer).sanitize(
        SecurityContext.HTML,
        '<font color="#ff0000">x</font>',
      );
      expect(html).toContain('color="#ff0000"');
    });
  });
});
