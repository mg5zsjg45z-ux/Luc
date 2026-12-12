import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NotesGraphComponent } from './notes-graph.component';

describe('NotesGraphComponent (teclado)', () => {
  let fixture: ComponentFixture<NotesGraphComponent>;
  let opened: string[];

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NotesGraphComponent],
    }).compileComponents();
    fixture = TestBed.createComponent(NotesGraphComponent);
    fixture.componentRef.setInput('notes', [
      { id: 'a', content: '# Primeira\n[[Segunda]]' },
      { id: 'b', content: '# Segunda' },
    ]);
    opened = [];
    fixture.componentInstance.openNote.subscribe((id) => opened.push(id));
    fixture.detectChanges();
  });

  it('cada nota do grafo é focável e tem nome', () => {
    const nodes = fixture.nativeElement.querySelectorAll('g.node') as NodeListOf<Element>;
    expect(nodes.length).toBe(2);
    nodes.forEach((n) => {
      expect(n.getAttribute('tabindex')).toBe('0');
      expect(n.getAttribute('role')).toBe('button');
      expect(n.getAttribute('aria-label')).toBeTruthy();
    });
  });

  it('Enter abre a nota focada', () => {
    const node = fixture.nativeElement.querySelector('g.node') as Element;
    node.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(opened.length).toBe(1);
  });

  it('Espaço abre a nota focada', () => {
    const node = fixture.nativeElement.querySelector('g.node') as Element;
    node.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(opened.length).toBe(1);
  });
});
