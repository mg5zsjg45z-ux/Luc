import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { noteColorExtension, plainTypingEffect } from './note-color.extension';

describe('noteColorExtension', () => {
  const doc = 'a<font color="#ff0000">bc</font>d';
  const endOfRun = doc.indexOf('</font>') + '</font>'.length;
  let view: EditorView;

  const type = (text: string): boolean => {
    const handler = view.state.facet(EditorView.inputHandler)[0];
    return handler(view, endOfRun, endOfRun, text, () => view.state.update({}));
  };

  beforeEach(() => {
    view = new EditorView({
      state: EditorState.create({ doc, extensions: [noteColorExtension] }),
      parent: document.body,
    });
  });
  afterEach(() => view.destroy());

  it('typing after a colored run keeps its color', () => {
    expect(type('x')).toBeTrue();
    expect(view.state.doc.toString()).toBe('a<font color="#ff0000">bcx</font>d');
  });

  it('does not touch typing that is not at the end of a run', () => {
    const handler = view.state.facet(EditorView.inputHandler)[0];
    expect(handler(view, 0, 0, 'x', () => view.state.update({}))).toBeFalse();
  });

  it('types plain after "Automático"', () => {
    view.dispatch({ effects: plainTypingEffect.of(true) });
    expect(type('x')).toBeFalse();
  });
});
