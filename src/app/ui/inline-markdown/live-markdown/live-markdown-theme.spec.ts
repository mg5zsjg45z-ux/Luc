import { EditorState } from '@codemirror/state';
import { EditorView, placeholder } from '@codemirror/view';
import { liveMarkdownTheme } from './live-markdown-theme';

describe('liveMarkdownTheme', () => {
  let host: HTMLElement;
  let view: EditorView;

  afterEach(() => {
    view?.destroy();
    host?.remove();
  });

  const mount = (doc: string): HTMLElement => {
    host = document.createElement('div');
    host.style.width = '400px';
    document.body.appendChild(host);
    view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc,
        extensions: [liveMarkdownTheme, placeholder('# Título\n\nEscreva aqui.')],
      }),
    });
    return view.contentDOM.querySelector('.cm-line') as HTMLElement;
  };

  it('keeps the empty line one line tall under a multi-line placeholder', () => {
    const oneLine = mount('x').getBoundingClientRect().height;
    view.destroy();
    host.remove();

    const emptyLine = mount('').getBoundingClientRect().height;

    // The caret is drawn as tall as this line: it must not span the
    // placeholder's three lines.
    expect(emptyLine).toBeLessThan(oneLine * 1.5);
  });
});
