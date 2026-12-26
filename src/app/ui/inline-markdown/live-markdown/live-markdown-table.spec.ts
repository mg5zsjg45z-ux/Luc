import { EditorState } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import { liveMarkdown } from './live-markdown-extension';
import { setTableEditorFocus } from './live-markdown-table';

describe('liveMarkdown tables', () => {
  let host: HTMLElement;
  let view: EditorView;

  const TABLE = [
    '| Classe | Significado |',
    '|---|---|',
    '| **1** | <font color="#ff0000">forte</font> |',
    '| 2a | `a\\|b` <img src=x onerror=alert(1)> |',
  ].join('\n');
  const DOC = 'Antes\n\n' + TABLE + '\n\nDepois';

  const mount = (doc: string): void => {
    host = document.createElement('div');
    document.body.appendChild(host);
    view = new EditorView({
      parent: host,
      state: EditorState.create({ doc, extensions: [liveMarkdown()] }),
    });
  };
  const table = (): HTMLTableElement | null => view.contentDOM.querySelector('table');

  afterEach(() => {
    view?.destroy();
    host?.remove();
  });

  it('renders a real table without pipes and keeps the text unchanged', () => {
    mount(DOC);
    const rows = table()!.querySelectorAll('tr');
    expect(rows.length).toBe(3);
    expect(table()!.querySelector('th')!.textContent).toBe('Classe');
    expect(rows[1].querySelector('strong')!.textContent).toBe('1');
    expect(view.contentDOM.textContent).not.toContain('|---');
    expect(view.state.doc.toString()).toBe(DOC);
  });

  it('keeps text colour and never turns note HTML into elements', () => {
    mount(DOC);
    const cells = table()!.querySelectorAll('td');
    expect((cells[1].querySelector('span') as HTMLElement).style.color).toBe(
      'rgb(255, 0, 0)',
    );
    expect(table()!.querySelector('img')).toBeNull();
    expect(cells[3].querySelector('code')!.textContent).toBe('a|b');
  });

  it('shows the source of the tapped row and renders again on blur', () => {
    mount(DOC);
    table()!.querySelectorAll('td')[2].click();
    const line = view.state.doc.lineAt(view.state.selection.main.head);
    expect(line.text.startsWith('| 2a')).toBeTrue();
    view.dispatch({ effects: setTableEditorFocus.of(true) });
    expect(table()).toBeNull();
    view.dispatch({ effects: setTableEditorFocus.of(false) });
    expect(table()).not.toBeNull();
  });
});
