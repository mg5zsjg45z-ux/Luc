import { type Extension, type Range, StateEffect, StateField } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import { colorAt, FONT_COLOR_RE } from './note-style.util';

const HIDE = Decoration.replace({});

const build = (view: EditorView): DecorationSet => {
  const text = view.state.doc.toString();
  const out: Range<Decoration>[] = [];
  for (const m of text.matchAll(FONT_COLOR_RE)) {
    const from = m.index;
    const to = from + m[0].length;
    const innerFrom = to - '</font>'.length - m[2].length;
    const innerTo = to - '</font>'.length;
    // Like Word, the tags are never shown; the caret skips over them.
    if (innerFrom > from) out.push(HIDE.range(from, innerFrom));
    if (to > innerTo) out.push(HIDE.range(innerTo, to));
    if (m[2]) {
      out.push(
        Decoration.mark({ attributes: { style: `color:${m[1]}` } }).range(
          innerFrom,
          innerTo,
        ),
      );
    }
  }
  return Decoration.set(out, true);
};

/** Set by "Automático": the caret at the end of a colored run types plain text. */
export const plainTypingEffect = StateEffect.define<boolean>();

const plainTyping = StateField.define<boolean>({
  create: () => false,
  update: (value, tr) => {
    for (const e of tr.effects) if (e.is(plainTypingEffect)) return e.value;
    return tr.docChanged || tr.selection ? false : value;
  },
});

/**
 * Like Word: typing at the end of a colored run continues its color, whether
 * the caret got there by arrow key or by click. The caret rests after the
 * hidden closing tag, so the text is slipped in just before it.
 */
const continueColor = EditorView.inputHandler.of((view, from, to, text) => {
  if (from !== to || !text || view.state.field(plainTyping)) return false;
  const doc = view.state.doc.toString();
  if (!doc.startsWith('</font>', from - 7) || colorAt(doc, from - 7) === '') return false;
  const at = from - '</font>'.length;
  view.dispatch({
    changes: { from: at, insert: text },
    selection: { anchor: at + text.length },
    userEvent: 'input.type',
  });
  return true;
});

/** Shows `<font color>` text in its colour inside the Caderno editor. */
const colorView = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(u: ViewUpdate): void {
      if (u.docChanged) {
        this.decorations = build(u.view);
      }
    }
  },
  {
    decorations: (p) => p.decorations,
    provide: (plugin) =>
      EditorView.atomicRanges.of(
        (view) => view.plugin(plugin)?.decorations ?? Decoration.none,
      ),
  },
);

export const noteColorExtension: Extension = [plainTyping, continueColor, colorView];
