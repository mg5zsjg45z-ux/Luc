import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { NoopAnimationsModule } from '@angular/platform-browser/animations';
import { provideTranslateService } from '@ngx-translate/core';
import { NotesBoardComponent } from './notes-board.component';
import { boardPinch, pinchView } from './notes-board-pinch.util';
import { newBoardContent, serializeBoard } from './notes-board.util';

describe('NotesBoardComponent (gesto de pinça)', () => {
  let fixture: ComponentFixture<NotesBoardComponent>;
  let component: NotesBoardComponent;
  let changed: jasmine.Spy;
  let viewport: HTMLElement;

  const touch = (
    type: string,
    id: number,
    x: number,
    y: number,
    target: EventTarget = viewport,
  ): void => {
    target.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        pointerType: 'touch',
        pointerId: id,
        isPrimary: id === 1,
        button: type === 'pointermove' ? -1 : 0,
        clientX: x,
        clientY: y,
      }),
    );
  };

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [NotesBoardComponent, NoopAnimationsModule],
      providers: [provideTranslateService(), { provide: MatDialog, useValue: {} }],
    }).compileComponents();
    fixture = TestBed.createComponent(NotesBoardComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput(
      'content',
      serializeBoard(newBoardContent('Quadro'), {
        nodes: [
          { id: 'a', type: 'text', text: 'A', x: 0, y: 0, width: 240, height: 100 },
        ],
        edges: [],
      }),
    );
    changed = jasmine.createSpy('changed');
    component.changed.subscribe(changed);
    fixture.detectChanges();
    viewport = (fixture.nativeElement as HTMLElement).querySelector('.viewport')!;
    spyOn(viewport, 'getBoundingClientRect').and.returnValue(new DOMRect(0, 0, 400, 400));
  });

  it('mostra o quadro que mudou fora daqui e não deixa desfazer por cima dele', () => {
    const node = {
      id: 'b',
      type: 'text' as const,
      text: 'B',
      x: 5,
      y: 5,
      width: 240,
      height: 100,
    };
    const remote = serializeBoard(newBoardContent('Quadro'), {
      nodes: [node],
      edges: [],
    });
    fixture.componentRef.setInput('content', remote);
    fixture.detectChanges();
    expect(component.board().nodes.map((n) => n.id)).toEqual(['b']);
    expect(component.canUndo()).toBeFalse();
    expect(changed).not.toHaveBeenCalled();
  });

  it('amplia e reduz sem emitir alterações na nota', () => {
    touch('pointerdown', 1, 100, 100);
    touch('pointerdown', 2, 200, 100);
    touch('pointermove', 2, 300, 100);
    expect(component.zoom()).toBe(2);
    expect(component.pan()).toEqual({ x: -20, y: -20 });
    touch('pointermove', 2, 150, 100);
    expect(component.zoom()).toBe(0.5);
    touch('pointerup', 2, 150, 100);
    touch('pointerup', 1, 100, 100);
    expect(changed).not.toHaveBeenCalled();
  });

  it('cancela o arraste de cartão antes de ampliar', () => {
    const card = viewport.querySelector('.card')!;
    touch('pointerdown', 1, 100, 100, card);
    touch('pointermove', 1, 130, 100);
    expect(component.board().nodes[0].x).toBe(30);
    touch('pointerdown', 2, 200, 100);
    expect(component.board().nodes[0].x).toBe(0);
    touch('pointermove', 2, 240, 100);
    touch('pointerup', 2, 240, 100);
    touch('pointermove', 1, 150, 100);
    touch('pointerup', 1, 150, 100);
    expect(component.board().nodes[0].x).toBe(0);
    expect(changed).not.toHaveBeenCalled();
    expect(component.canUndo()).toBeFalse();
  });

  it('permite arrastar normalmente depois de cancelar a pinça', () => {
    touch('pointerdown', 1, 100, 100);
    touch('pointerdown', 2, 200, 100);
    touch('pointercancel', 2, 200, 100);
    touch('pointercancel', 1, 100, 100);
    touch('pointerdown', 1, 100, 100);
    touch('pointermove', 1, 130, 100);
    touch('pointerup', 1, 130, 100);
    expect(component.pan()).toEqual({ x: 70, y: 40 });
    expect(changed).not.toHaveBeenCalled();
  });
});

describe('pinchView', () => {
  const start = boardPinch({ x: 100, y: 100 }, { x: 200, y: 100 });

  it('preserva o ponto do quadro sob o centro dos dedos', () => {
    const next = boardPinch({ x: 80, y: 120 }, { x: 280, y: 120 });
    expect(pinchView(start, next, 1, { x: 40, y: 40 })).toEqual({
      zoom: 2,
      pan: { x: -40, y: 0 },
    });
  });

  it('limita o zoom e evita divisão por zero', () => {
    const coincident = boardPinch({ x: 0, y: 0 }, { x: 0, y: 0 });
    expect(coincident.distance).toBe(1);
    expect(pinchView(start, coincident, 1, { x: 0, y: 0 }).zoom).toBe(0.15);
    expect(pinchView(coincident, start, 1, { x: 0, y: 0 }).zoom).toBe(2.5);
  });
});
