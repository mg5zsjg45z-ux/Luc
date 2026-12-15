import { SecurityContext } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { DomSanitizer } from '@angular/platform-browser';
import {
  applyTextColor,
  colorAt,
  buildPrintHtml,
  prepareNotePrintBody,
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

  it('makes file names Windows accepts', () => {
    expect(noteFileName('CON', 'md')).toBe('CON_.md');
    expect(noteFileName('com1', 'txt')).toBe('com1_.txt');
    expect(noteFileName('Ideias...', 'md')).toBe('Ideias.md');
    expect(noteFileName('a\tb', 'md')).toBe('a b.md');
    expect(noteFileName('...', 'md')).toBe('nota.md');
    expect(noteFileName('Console', 'md')).toBe('Console.md');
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

  it('prints only native MathML rather than both KaTeX representations', () => {
    const html = prepareNotePrintBody(
      '<span class="katex"><span class="katex-mathml"><math><mi>x</mi></math></span><span class="katex-html">duplicate</span></span>',
      document,
    );
    expect(html).toContain('<math');
    expect(html).toContain('<mi>x</mi>');
    expect(html).not.toContain('duplicate');
  });

  it('prints task-list boxes as characters instead of icon names', () => {
    const html = prepareNotePrintBody(
      '<ul><li class="checkbox-wrapper undone"><span class="checkbox material-icons">check_box_outline_blank</span> <span class="checkbox-label">Comprar pão</span></li>' +
        '<li class="checkbox-wrapper done"><span class="checkbox material-icons">check_box</span> <span class="checkbox-label">Pagar luz</span></li></ul>',
      document,
    );
    expect(html).not.toContain('check_box');
    expect(html).toContain('☐');
    expect(html).toContain('☑');
    expect(html).toContain('Comprar pão');
  });

  it('loads available images eagerly and labels missing local images', () => {
    const html = prepareNotePrintBody(
      '<img src="blob:local" loading="lazy"><img alt="Exame" src="unsafe:indexeddb://clipboard-images/missing">',
      document,
    );
    expect(html).toContain('loading="eager"');
    expect(html).toContain('Exame: indisponível neste dispositivo');
    expect(html).not.toContain('indexeddb://');
  });

  describe('text color', () => {
    const red = '#ff0000';
    const green = '#00ff00';
    const sel = (r: {
      text: string;
      selectionStart: number;
      selectionEnd: number;
    }): string => r.text.slice(r.selectionStart, r.selectionEnd);

    it('colors only the selection', () => {
      const r = applyTextColor('um dois três', 3, 7, '#FF0000');
      expect(r.text).toBe('um <font color="#ff0000">dois</font> três');
      expect(sel(r)).toBe('dois');
    });

    it('rejects a bad color', () => {
      expect(applyTextColor('abc', 0, 2, 'red').text).toBe('abc');
    });

    it('recolors part of a span, splitting it', () => {
      const once = applyTextColor('abcdef', 0, 6, red);
      const r = applyTextColor(once.text, 22 + 2, 22 + 4, green);
      expect(r.text).toBe(
        '<font color="#ff0000">ab</font><font color="#00ff00">cd</font><font color="#ff0000">ef</font>',
      );
      expect(sel(r)).toBe('cd');
    });

    it('merges neighbours of the same color', () => {
      const a = applyTextColor('abcd', 0, 2, red);
      const b = applyTextColor(a.text, a.text.length - 2, a.text.length, red);
      expect(b.text).toBe('<font color="#ff0000">abcd</font>');
    });

    it('automatic color removes it from the selection only', () => {
      const once = applyTextColor('abcd', 0, 4, red);
      const r = applyTextColor(once.text, 22 + 1, 22 + 3, '');
      expect(r.text).toBe(
        '<font color="#ff0000">a</font>bc<font color="#ff0000">d</font>',
      );
      expect(sel(r)).toBe('bc');
    });

    it('with no selection opens a span for what is typed next', () => {
      const r = applyTextColor('ab', 1, 1, red);
      expect(r.text).toBe('a<font color="#ff0000"></font>b');
      expect(r.selectionStart).toBe(r.selectionEnd);
      expect(r.text.slice(0, r.selectionStart)).toBe('a<font color="#ff0000">');
    });

    it('with the caret inside a span, splits it', () => {
      const once = applyTextColor('abcd', 0, 4, red);
      const caret = 22 + 2;
      const r = applyTextColor(once.text, caret, caret, green);
      expect(r.text).toBe(
        '<font color="#ff0000">ab</font><font color="#00ff00"></font><font color="#ff0000">cd</font>',
      );
      expect(
        r.text.slice(0, r.selectionStart).endsWith('<font color="#00ff00">'),
      ).toBeTrue();
    });

    it('reports the color at the caret', () => {
      const once = applyTextColor('ab cd', 0, 2, red);
      expect(colorAt(once.text, 22 + 1)).toBe(red);
      expect(colorAt(once.text, once.text.length)).toBe('');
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
