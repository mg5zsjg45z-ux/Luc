import { NoteSearchIndex } from './notes-search.util';

describe('NoteSearchIndex', () => {
  const notes = [
    { id: 'a', title: 'Receita', content: '# Receita\nbolo de cenoura' },
    { id: 'b', title: 'Mercado', content: '# Mercado\ncomprar cenoura e receita' },
    { id: 'c', title: 'Água', content: '# Água\nbeber agua' },
  ];

  it('finds notes without caring about case or accents, all words required', () => {
    const idx = new NoteSearchIndex();
    idx.update(notes);
    expect(idx.search('AGUA')).toEqual(['c']);
    expect(idx.search('cenoura receita').sort()).toEqual(['a', 'b']);
    expect(idx.search('cenoura mercado')).toEqual(['b']);
  });

  it('puts title matches before body matches', () => {
    const idx = new NoteSearchIndex();
    idx.update(notes);
    expect(idx.search('receita')).toEqual(['a', 'b']);
  });

  it('refolds only changed notes and drops removed ones', () => {
    const idx = new NoteSearchIndex();
    idx.update(notes);
    idx.update([{ ...notes[0], content: '# Receita\npão' }, notes[1]]);
    expect(idx.search('bolo')).toEqual([]);
    expect(idx.search('pao')).toEqual(['a']);
    expect(idx.search('agua')).toEqual([]);
  });

  it('gives a snippet around the match', () => {
    const idx = new NoteSearchIndex();
    idx.update([{ id: 'x', title: 't', content: `${'a '.repeat(60)}Cenoura fim` }]);
    const s = idx.snippet('x', 'cenoura');
    expect(s.startsWith('…')).toBe(true);
    expect(s).toContain('Cenoura fim');
  });

  it('searches 5000 notes quickly after the first fold', () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({
      id: `n${i}`,
      title: `Nota ${i}`,
      content: `# Nota ${i}\n${'lorem ipsum dolor sit amet '.repeat(40)} chave${i % 50}`,
    }));
    const idx = new NoteSearchIndex();
    idx.update(many);
    const t0 = performance.now();
    const hits = idx.search('chave7');
    const ms = performance.now() - t0;
    expect(hits.length).toBe(100);
    // Generous bound (the goal is < 150 ms); the measured value is logged.
    console.log(`busca em 5000 notas: ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(500);
  });
});
