import { syntaxTree } from '@codemirror/language';
import {
  type EditorState,
  type Extension,
  type Range,
  StateEffect,
  StateField,
} from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, WidgetType } from '@codemirror/view';
import { Lexer, type Token, type Tokens } from 'marked';
import { IS_ELECTRON } from '../../../app.constants';
import { toRenderableHref } from '../../link-href.util';
import { renderFormula } from '../../markdown-math';
import { matchInlineMath } from '../../markdown-math-syntax';

/** Whether the editor has focus: only then does the caret reveal a table's source. */
export const setTableEditorFocus = StateEffect.define<boolean>();

const FONT_OPEN_RE = /^<font color="(#[0-9a-fA-F]{6})">$/;
const BR_RE = /^<br\s*\/?>$/i;

/** Decodes `&amp;` and friends. DOMParser documents never run scripts or load. */
const decodeEntities = (text: string): string =>
  text.includes('&')
    ? (new DOMParser().parseFromString(text.replace(/</g, '&lt;'), 'text/html').body
        .textContent ?? text)
    : text;

const appendText = (parent: HTMLElement, text: string): void => {
  let rest = text;
  let plain = '';
  const flush = (): void => {
    if (plain) parent.append(decodeEntities(plain));
    plain = '';
  };
  while (rest) {
    const math = rest.startsWith('$') ? matchInlineMath(rest) : null;
    if (math) {
      flush();
      const el = parent.appendChild(document.createElement('span'));
      renderFormula(el, math[1]);
      rest = rest.slice(math[0].length);
    } else {
      plain += rest[0];
      rest = rest.slice(1);
    }
  }
  flush();
};

const openLink = (href: string): void => {
  if (IS_ELECTRON) {
    window.ea.openExternalUrl(href);
  } else {
    window.open(href, '_blank', 'noopener,noreferrer');
  }
};

const TAG_BY_TOKEN: Readonly<Record<string, string>> = {
  strong: 'strong',
  em: 'em',
  del: 'del',
};

/**
 * Builds a cell's content element by element. Note text only ever reaches the
 * DOM as text: a note may arrive by sync or import, so no `innerHTML`.
 */
const appendInline = (cell: HTMLElement, tokens: readonly Token[]): void => {
  // `<font color>` arrives as separate open/close html tokens.
  const stack: HTMLElement[] = [cell];
  for (const token of tokens) {
    const parent = stack[stack.length - 1];
    const tag = TAG_BY_TOKEN[token.type];
    if (tag) {
      const el = parent.appendChild(document.createElement(tag));
      appendInline(el, (token as Tokens.Strong).tokens);
    } else if (token.type === 'codespan') {
      parent.appendChild(document.createElement('code')).textContent = token['text'];
    } else if (token.type === 'br') {
      parent.appendChild(document.createElement('br'));
    } else if (token.type === 'link') {
      const href = toRenderableHref(token['href']);
      const el = parent.appendChild(document.createElement(href ? 'a' : 'span'));
      appendInline(el, (token as Tokens.Link).tokens);
      if (href) {
        el.setAttribute('href', href);
        el.addEventListener('click', (ev) => {
          ev.preventDefault();
          ev.stopPropagation();
          openLink(href);
        });
      }
    } else if (token.type === 'html') {
      const raw = token.raw.trim();
      const color = FONT_OPEN_RE.exec(raw)?.[1];
      if (color) {
        const el = parent.appendChild(document.createElement('span'));
        el.style.color = color;
        stack.push(el);
      } else if (raw === '</font>' && stack.length > 1) {
        stack.pop();
      } else if (BR_RE.test(raw)) {
        parent.appendChild(document.createElement('br'));
      } else {
        parent.append(token.raw);
      }
    } else {
      appendText(parent, 'text' in token ? String(token['text']) : token.raw);
    }
  }
};

/**
 * A pipe table drawn as a real table. Tapping a cell puts the caret on that
 * row's line, which swaps the table back to its markdown source for editing.
 */
class TableWidget extends WidgetType {
  constructor(readonly source: string) {
    super();
  }

  override eq(other: TableWidget): boolean {
    return other.source === this.source;
  }

  override toDOM(view: EditorView): HTMLElement {
    const wrapper = document.createElement('div');
    wrapper.className = 'cm-md-table-widget';
    const token = new Lexer()
      .lex(this.source)
      .find((t): t is Tokens.Table => t.type === 'table');
    if (!token) {
      wrapper.textContent = this.source;
      return wrapper;
    }
    const table = wrapper.appendChild(document.createElement('table'));
    const addRow = (
      section: HTMLTableSectionElement,
      cells: readonly Tokens.TableCell[],
      tag: 'th' | 'td',
      sourceLine: number,
    ): void => {
      const tr = section.appendChild(document.createElement('tr'));
      tr.dataset['line'] = String(sourceLine);
      cells.forEach((cell, i) => {
        const el = tr.appendChild(document.createElement(tag));
        const align = token.align[i];
        if (align) el.style.textAlign = align;
        appendInline(el, cell.tokens);
      });
    };
    addRow(table.createTHead(), token.header, 'th', 0);
    const body = table.createTBody();
    // +2: the header line and the `|---|` separator line.
    token.rows.forEach((row, i) => addRow(body, row, 'td', i + 2));

    // Keeps the browser from placing its own caret next to the widget.
    wrapper.addEventListener('mousedown', (ev) => ev.preventDefault());
    wrapper.addEventListener('click', (ev) => {
      const tr = (ev.target as HTMLElement).closest('tr');
      const first = view.state.doc.lineAt(view.posAtDOM(wrapper)).number;
      const line = view.state.doc.line(first + Number(tr?.dataset['line'] ?? 0));
      view.focus();
      view.dispatch({ selection: { anchor: line.to }, scrollIntoView: true });
    });
    return wrapper;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

const buildTables = (state: EditorState, hasFocus: boolean): DecorationSet => {
  const { doc, selection } = state;
  const out: Range<Decoration>[] = [];
  // Top-level tables only: one nested in a quote or list shares its lines with
  // that block's markers, so it stays as source.
  for (let node = syntaxTree(state).topNode.firstChild; node; node = node.nextSibling) {
    if (node.name !== 'Table') continue;
    const from = doc.lineAt(node.from).from;
    const to = doc.lineAt(node.to).to;
    const isEditing =
      hasFocus && selection.ranges.some((r) => r.from <= to && r.to >= from);
    if (!isEditing) {
      const widget = new TableWidget(doc.sliceString(from, to));
      out.push(Decoration.replace({ widget, block: true }).range(from, to));
    }
  }
  return Decoration.set(out);
};

interface TableState {
  readonly hasFocus: boolean;
  readonly decorations: DecorationSet;
}

// A state field, not a view plugin: CodeMirror only accepts decorations that
// replace line breaks from the state.
const tableField = StateField.define<TableState>({
  create: (state) => ({ hasFocus: false, decorations: buildTables(state, false) }),
  update: (value, tr) => {
    let { hasFocus } = value;
    for (const e of tr.effects) if (e.is(setTableEditorFocus)) hasFocus = e.value;
    const isStale =
      hasFocus !== value.hasFocus ||
      tr.docChanged ||
      !!tr.selection ||
      syntaxTree(tr.startState) !== syntaxTree(tr.state);
    return isStale ? { hasFocus, decorations: buildTables(tr.state, hasFocus) } : value;
  },
  provide: (field) => EditorView.decorations.from(field, (value) => value.decorations),
});

export const liveMarkdownTables: Extension = [
  tableField,
  EditorView.focusChangeEffect.of((_, isFocusing) => setTableEditorFocus.of(isFocusing)),
];
