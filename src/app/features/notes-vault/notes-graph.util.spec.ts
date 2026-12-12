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
  const hsl = (c: string | undefined): number[] =>
    (c?.match(/[\d.]+/g) || []).map(Number);

  it('gives each top folder one color, and its subfolders tones of it', () => {
    const colors = buildFolderColors(['A/02 Dois', 'A', 'A/01 Um', 'B', 'B/x']);
    const [hA, , lA] = hsl(colors.get('A'));
    const [h1, , l1] = hsl(colors.get('A/01 Um'));
    const [h2, , l2] = hsl(colors.get('A/02 Dois'));
    expect(h1).toBe(hA);
    expect(h2).toBe(hA);
    // Subfolders differ in tone, in name order (01 darker than 02).
    expect(l1).toBeLessThan(l2);
    expect(new Set([lA, l1, l2]).size).toBe(3);
    // Another top folder gets another hue, shared by its subfolder.
    const [hB] = hsl(colors.get('B'));
    expect(hB).not.toBe(hA);
    expect(hsl(colors.get('B/x'))[0]).toBe(hB);
  });

  it('colors a subfolder even when the top folder has no notes of its own', () => {
    const colors = buildFolderColors(['A/1', 'A/2']);
    expect(hsl(colors.get('A/1'))[0]).toBe(hsl(colors.get('A/2'))[0]);
  });

  it('leaves notes outside any folder neutral', () => {
    expect(buildFolderColors(['', 'A']).has('')).toBe(false);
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

  it('draws no arrow to a title shared by several notes, but follows a path', () => {
    const notes = [
      { id: 'a', content: 'pasta: X\n# Resumo' },
      { id: 'b', content: 'pasta: Y\n# Resumo' },
      { id: 'c', content: '# Origem\n[[Resumo]] [[Y/Resumo]]' },
    ];
    const g = buildNotesGraph(notes);
    expect(g.edges).toEqual([{ source: 'c', target: 'b' }]);
  });

  it('stays fast and keeps nodes finite with 2000 notes (grid repulsion)', () => {
    const notes = Array.from({ length: 2000 }, (_, i) => ({
      id: `n${i}`,
      content: `# Nota ${i}\n[[Nota ${(i + 1) % 2000}]]`,
    }));
    const g = buildNotesGraph(notes);
    const t0 = performance.now();
    for (let k = 0; k < 5; k++) stepNotesGraph(g);
    const ms = (performance.now() - t0) / 5;
    console.log(`passo do gráfico com 2000 notas: ${ms.toFixed(1)} ms`);
    expect(g.nodes.every((n) => Number.isFinite(n.x) && Number.isFinite(n.y))).toBe(true);
    expect(ms).toBeLessThan(250);
  });
});
