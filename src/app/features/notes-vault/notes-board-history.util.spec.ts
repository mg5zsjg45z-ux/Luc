import { BoardHistory } from './notes-board-history.util';
import { Board } from './notes-board.util';

const b = (n: number): Board => ({
  nodes: [{ id: `n${n}`, type: 'text', x: n, y: 0, width: 1, height: 1 }],
  edges: [],
});

describe('BoardHistory', () => {
  it('goes back and forward', () => {
    const h = new BoardHistory();
    h.record(b(1)); // 1 -> 2
    h.record(b(2)); // 2 -> 3
    expect(h.undo(b(3))).toEqual(b(2));
    expect(h.undo(b(2))).toEqual(b(1));
    expect(h.undo(b(1))).toBeNull();
    expect(h.redo(b(1))).toEqual(b(2));
    expect(h.redo(b(2))).toEqual(b(3));
    expect(h.redo(b(3))).toBeNull();
  });

  it('a new change drops the redo steps', () => {
    const h = new BoardHistory();
    h.record(b(1));
    h.undo(b(2));
    expect(h.canRedo).toBe(true);
    h.record(b(1));
    expect(h.canRedo).toBe(false);
  });

  it('keeps at most 100 steps', () => {
    const h = new BoardHistory();
    for (let i = 0; i < 150; i++) h.record(b(i));
    let n = 0;
    while (h.undo(b(0))) n++;
    expect(n).toBe(100);
  });

  it('reports what can be undone or redone and can be cleared', () => {
    const h = new BoardHistory();
    expect(h.canUndo).toBe(false);
    h.record(b(1));
    expect(h.canUndo).toBe(true);
    h.undo(b(2));
    expect(h.canRedo).toBe(true);
    h.clear();
    expect(h.canUndo).toBe(false);
    expect(h.canRedo).toBe(false);
  });
});
