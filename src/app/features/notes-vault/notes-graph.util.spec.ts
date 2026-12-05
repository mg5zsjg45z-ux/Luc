import {
  buildNotesGraph,
  getNeighborIds,
  stepNotesGraph,
  buildFolderColors,
  isGraphLabelShown,
} from './notes-graph.util';

describe('notes-graph.util', () => {
  const notes = [
    { id: 'a', content: '# A\n[[B]] [[b]] [[Nada]] [[A]]' },
    { id: 'b', content: '# B\n[[A]] [[C]]' },
    { id: 'c', content: '# C' },
    { id: 'd', content: '# D' },
  ];

  it('builds deduplicated undirected edges between existing notes only', () => {
    const g = buildNotesGraph(notes);
    expect(g.nodes.length).toBe(4);
    expect(g.edges).toEqual([
      { source: 'a', target: 'b' },
      { source: 'b', target: 'c' },
    ]);
    expect(g.nodes.find((n) => n.id === 'b')?.degree).toBe(2);
    expect(g.nodes.find((n) => n.id === 'd')?.degree).toBe(0);
  });

  it('keeps previous positions', () => {
    const g = buildNotesGraph(notes, new Map([['c', { x: 5, y: 7 }]]));
    const c = g.nodes.find((n) => n.id === 'c');
    expect([c?.x, c?.y]).toEqual([5, 7]);
  });

  it('settles with linked notes at a readable distance', () => {
    const g = buildNotesGraph(notes);
    let moved = Infinity;
    for (let i = 0; i < 600 && moved > 0.01; i++) moved = stepNotesGraph(g);
    const pos = new Map(g.nodes.map((n) => [n.id, n]));
    const dist = (p: string, q: string): number =>
      Math.hypot(pos.get(p)!.x - pos.get(q)!.x, pos.get(p)!.y - pos.get(q)!.y);
    expect(moved).toBeLessThan(1);
    expect(dist('a', 'b')).toBeGreaterThan(30);
    expect(dist('a', 'b')).toBeLessThan(110);
    expect(dist('a', 'c')).toBeGreaterThan(dist('a', 'b'));
  });

  it('does not move fixed nodes', () => {
    const g = buildNotesGraph(notes);
    const a = g.nodes[0];
    a.isFixed = true;
    const before = [a.x, a.y];
    stepNotesGraph(g);
    expect([a.x, a.y]).toEqual(before);
  });

  it('finds neighbors', () => {
    const g = buildNotesGraph(notes);
    expect([...getNeighborIds(g, 'b')].sort()).toEqual(['a', 'b', 'c']);
  });
});

describe('folder colors (Luc)', () => {
  it('gives each folder its own color, the same for every note in it', () => {
    const colors = buildFolderColors(['B/2', 'A', 'B/2', 'B/1', '']);
    expect(colors.get('A')).toBeDefined();
    expect(new Set([colors.get('A'), colors.get('B/1'), colors.get('B/2')]).size).toBe(3);
    // Notes outside any folder keep the neutral color.
    expect(colors.has('')).toBe(false);
  });

  it('keeps the folder on each node', () => {
    const g = buildNotesGraph([{ id: 'a', content: 'pasta: Bíblia/01 Criação\n# A' }]);
    expect(g.nodes[0].folder).toBe('Bíblia/01 Criação');
  });
});

describe('isGraphLabelShown (Luc)', () => {
  it('shows every name in a small graph', () => {
    expect(isGraphLabelShown(1, 40, false)).toBeTrue();
  });

  it('in a big graph shows only the main notes, or the one under focus', () => {
    expect(isGraphLabelShown(2, 378, false)).toBeFalse();
    expect(isGraphLabelShown(30, 378, false)).toBeTrue();
    expect(isGraphLabelShown(2, 378, true)).toBeTrue();
  });
});
