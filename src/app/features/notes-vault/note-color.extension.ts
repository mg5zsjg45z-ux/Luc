import type { Extension, Range } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  type EditorView,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import { FONT_COLOR_RE } from './note-style.util';

const HIDE = Decoration.replace({});

const build = (view: EditorView): DecorationSet => {
  const text = view.state.doc.toString();
  const sel = view.state.selection.main;
  const out: Range<Decoration>[] = [];
  for (const m of text.matchAll(FONT_COLOR_RE)) {
    const from = m.index;
    const to = from + m[0].length;
    const innerFrom = to - '</font>'.length - m[2].length;
    const innerTo = to - '</font>'.length;
    // The tags show up only while the caret or selection touches the text.
    const isTouched = sel.from <= to && sel.to >= from && view.hasFocus;
    if (!isTouched) {
      out.push(HIDE.range(from, innerFrom), HIDE.range(innerTo, to));
    }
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

/** Shows `<font color>` text in its colour inside the Caderno editor. */
export const noteColorExtension: Extension = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = build(view);
    }
    update(u: ViewUpdate): void {
      if (u.docChanged || u.selectionSet || u.focusChanged) {
        this.decorations = build(u.view);
      }
    }
  },
  { decorations: (p) => p.decorations },
);
