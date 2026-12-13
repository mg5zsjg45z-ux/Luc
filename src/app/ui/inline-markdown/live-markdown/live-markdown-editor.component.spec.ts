import { TestBed } from '@angular/core/testing';
import { EditorView } from '@codemirror/view';
import { DateService } from '../../../core/date/date.service';
import { LiveMarkdownEditorComponent } from './live-markdown-editor.component';

describe('LiveMarkdownEditorComponent alignment', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [LiveMarkdownEditorComponent],
      providers: [{ provide: DateService, useValue: {} }],
    });
  });

  for (const align of ['left', 'center', 'right']) {
    it('keeps the hint outside the editable line at full width: ' + align, () => {
      const fixture = TestBed.createComponent(LiveMarkdownEditorComponent);
      const host = fixture.nativeElement as HTMLElement;
      host.style.width = '400px';
      host.style.setProperty('--note-align', align);
      host.style.setProperty('--s', '8px');
      host.style.setProperty('--s2', '16px');
      fixture.componentRef.setInput('placeholderTxt', '# Título da nota\nEscreva em Markdown.');
      fixture.detectChanges();
      const hint = host.querySelector<HTMLElement>('.editor-hint')!;
      const surface = host.querySelector<HTMLElement>('.editor-surface')!;
      const editable = host.querySelector<HTMLElement>('.cm-content')!;
      expect(hint).not.toBeNull();
      expect(editable.contains(hint)).toBeFalse();
      expect(getComputedStyle(hint).textAlign).toBe(align);
      expect(hint.getBoundingClientRect().width).toBeCloseTo(
        surface.getBoundingClientRect().width - 32, 0,
      );
      const view = EditorView.findFromDOM(editable)!;
      expect(view.state.doc.length).toBe(0);
      view.dispatch({ changes: { from: 0, insert: 'Uma nota real' } });
      fixture.detectChanges();
      expect(host.querySelector('.editor-hint')).toBeNull();
      expect(view.state.doc.toString()).toBe('Uma nota real');
      fixture.destroy();
    });
  }
});
