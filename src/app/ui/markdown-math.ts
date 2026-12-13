import { DOCUMENT } from '@angular/common';
import { inject, SecurityContext } from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import katex from 'luc-katex';
import type { RendererExtensionFunction, TokenizerExtensionFunction } from 'marked';
import { escapeHtml } from '../util/escape-html';

import { matchInlineMath, MAX_FORMULA_LENGTH } from './markdown-math-syntax';

const MAX_FORMULAS = 200;

// Tokens are plain escaped text until the whole Markdown output is sanitized.
export const tokenizeInlineMath: TokenizerExtensionFunction = (src) => {
  const match = matchInlineMath(src);
  if (!match) return undefined;
  return { type: 'lucMathInline', raw: match[0], text: match[1] };
};

export const tokenizeBlockMath: TokenizerExtensionFunction = (src) => {
  const match = /^\$\$[ \t]*\n([\s\S]+?)\n\$\$[ \t]*(?:\n|$)/.exec(src);
  if (!match || match[1].length > MAX_FORMULA_LENGTH) return undefined;
  return { type: 'lucMathBlock', raw: match[0], text: match[1] };
};

export const renderMathToken: RendererExtensionFunction = (token) => {
  const display = token.type === 'lucMathBlock';
  const tag = display ? 'div' : 'span';
  const cls = display ? 'luc-math-block' : 'luc-math-inline';
  return '<' + tag + ' class="' + cls + '">' + escapeHtml(String(token['text'])) + '</' + tag + '>';
};

/** Render only formula text, never note HTML, with the same limits in every editor. */
export const renderFormula = (
  el: HTMLElement,
  formula: string,
  displayMode = false,
): void => {
  const fallback = displayMode ? '$$\n' + formula + '\n$$' : '$' + formula + '$';
  if (formula.length > MAX_FORMULA_LENGTH) {
    el.textContent = fallback;
    return;
  }
  try {
    katex.render(formula, el, {
      displayMode,
      trust: false,
      throwOnError: true,
      maxExpand: 100,
      maxSize: 10,
    });
  } catch {
    el.textContent = fallback;
  }
};

/**
 * Sanitize every ordinary Markdown element first. Only then typeset escaped
 * formula text in a detached template, with untrusted commands disabled.
 * Never pass unsanitized note HTML to the live document.
 */
export const sanitizeMarkdownMath = (
  html: string,
  sanitizer: DomSanitizer,
  document: Document,
): string => {
  const clean = sanitizer.sanitize(SecurityContext.HTML, html) ?? '';
  if (!clean.includes('luc-math-')) return clean;
  const template = document.createElement('template');
  template.innerHTML = clean;
  const formulas = template.content.querySelectorAll<HTMLElement>(
    '.luc-math-inline, .luc-math-block',
  );
  for (const [index, el] of Array.from(formulas).entries()) {
    const formula = el.textContent ?? '';
    const displayMode = el.classList.contains('luc-math-block');
    const fallback = displayMode ? '$$\n' + formula + '\n$$' : '$' + formula + '$';
    if (index >= MAX_FORMULAS || formula.length > MAX_FORMULA_LENGTH) {
      el.textContent = fallback;
      continue;
    }
    renderFormula(el, formula, displayMode);
  }
  return template.innerHTML;
};

export const markdownMathSanitizerFactory = (): ((html: string) => string) => {
  const sanitizer = inject(DomSanitizer);
  const document = inject(DOCUMENT);
  return (html) => sanitizeMarkdownMath(html, sanitizer, document);
};
