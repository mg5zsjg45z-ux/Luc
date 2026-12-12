import type { Extension, Range } from '@codemirror/state';
import {
  Decoration,
  type DecorationSet,
  EditorView,
  ViewPlugin,
  type ViewUpdate,
} from '@codemirror/view';
import { FONT_COLOR_RE } from './note-style.util';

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

/** Shows `<font color>` text in its colour inside the Caderno editor. */
export const noteColorExtension: Extension = ViewPlugin.fromClass(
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
