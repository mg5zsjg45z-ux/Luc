import { TestBed } from '@angular/core/testing';
import { DomSanitizer } from '@angular/platform-browser';
import { Marked } from 'marked';
import { markedOptionsFactory } from './marked-options-factory';
import { sanitizeMarkdownMath } from './markdown-math';

describe('Markdown math', () => {
  const render = (source: string): string => {
    const parser = new Marked();
    parser.setOptions(markedOptionsFactory());
    const html = parser.parse(source, { async: false });
    return sanitizeMarkdownMath(html, TestBed.inject(DomSanitizer), document);
  };

  it('renders inline equations and preserves ordinary text', () => {
    const html = render('Antes $x^2 + y_1$ depois');
    expect(html).toContain('class="katex"');
    expect(html).toContain('Antes');
    expect(html).toContain('depois');
  });

  it('renders a display fraction with its math layout', () => {
    const html = render('$$\n\\frac{a}{b}\n$$');
    expect(html).toContain('katex-display');
    expect(html).toContain('<math');
  });

  it('does not render code or common prices as formulas', () => {
    const html = render('`$x$`\n\n```txt\n$x$\n```\n\nR$ 25 e R$ 30');
    expect(html).not.toContain('class="katex"');
    expect(html).toContain('$x$');
    expect(html).toContain('R$ 25');
  });

  it('keeps normal HTML sanitization and blocks untrusted math URLs', () => {
    const html = render('<img src=x onerror="alert(1)">\n\n$\\href{javascript:alert(2)}{x}$');
    expect(html).not.toContain('onerror');
    expect(html).not.toContain('href="javascript:');
  });

  it('keeps the source of invalid expressions visible', () => {
    expect(render('$\\notARealCommand$')).toContain('$\\notARealCommand$');
  });
});
