import {
  buildNoteRefIndex,
  getResolvedBacklinkIds,
  resolveNoteRef,
} from './notes-resolver.util';

const notes = [
  { id: 'a1', title: 'Gênesis', folder: 'Bíblia' },
  { id: 'b1', title: 'Resumo', folder: 'Matemática' },
  { id: 'b2', title: 'Resumo', folder: 'Física' },
  { id: 'c1', title: 'Solta', folder: '' },
];
const index = buildNoteRefIndex(notes);

describe('notes-resolver.util', () => {
  it('resolves a unique title, ignoring case', () => {
    expect(resolveNoteRef(index, 'gênesis')).toEqual({ kind: 'found', id: 'a1' });
  });

  it('never picks one of several notes with the same title', () => {
    const r = resolveNoteRef(index, 'Resumo');
    expect(r.kind).toBe('ambiguous');
    expect(r.kind === 'ambiguous' && r.ids.sort()).toEqual(['b1', 'b2']);
  });

  it('resolves a path (with or without .md) to the exact note', () => {
    expect(resolveNoteRef(index, 'Física/Resumo')).toEqual({ kind: 'found', id: 'b2' });
    expect(resolveNoteRef(index, 'Matemática/Resumo.md')).toEqual({
      kind: 'found',
      id: 'b1',
    });
  });

  it('resolves by id, which survives renames and moves', () => {
    expect(resolveNoteRef(index, 'b2')).toEqual({ kind: 'found', id: 'b2' });
    const renamed = buildNoteRefIndex([{ id: 'b2', title: 'Outro', folder: 'X' }]);
    expect(resolveNoteRef(renamed, 'b2')).toEqual({ kind: 'found', id: 'b2' });
  });

  it('reports a missing target', () => {
    expect(resolveNoteRef(index, 'Nada')).toEqual({ kind: 'missing' });
    expect(resolveNoteRef(index, '')).toEqual({ kind: 'missing' });
  });

  it('counts a backlink only when the link resolves to that exact note', () => {
    const all = [
      { id: 'x1', content: 'veja [[Resumo]]' },
      { id: 'x2', content: 'veja [[Física/Resumo]]' },
      { id: 'x3', content: 'veja [[Gênesis]]' },
    ];
    expect(getResolvedBacklinkIds(all, index, 'b2')).toEqual(['x2']);
    expect(getResolvedBacklinkIds(all, index, 'b1')).toEqual([]);
    expect(getResolvedBacklinkIds(all, index, 'a1')).toEqual(['x3']);
  });
});
