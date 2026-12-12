import {
  asCopyContent,
  clearDraft,
  judgeDraft,
  readDrafts,
  saveDraft,
} from './note-draft.util';

describe('note-draft.util', () => {
  beforeEach(() => localStorage.removeItem('luc.notes-drafts'));
  afterEach(() => localStorage.removeItem('luc.notes-drafts'));

  it('stores, reads and clears drafts by note id', () => {
    expect(saveDraft('a', { content: 'x', base: 'b', at: 1 })).toBe(true);
    saveDraft('c', { content: 'y', base: 'b', at: 2 });
    expect(Object.keys(readDrafts()).sort()).toEqual(['a', 'c']);
    clearDraft('a');
    expect(Object.keys(readDrafts())).toEqual(['c']);
    clearDraft('c');
    expect(localStorage.getItem('luc.notes-drafts')).toBeNull();
  });

  it('ignores broken storage and malformed entries', () => {
    localStorage.setItem('luc.notes-drafts', '{oops');
    expect(readDrafts()).toEqual({});
    localStorage.setItem(
      'luc.notes-drafts',
      JSON.stringify({ a: { content: 1 }, b: { content: 'x', base: '', at: 3 } }),
    );
    expect(Object.keys(readDrafts())).toEqual(['b']);
  });

  it('reports a failed write', () => {
    spyOn(Storage.prototype, 'setItem').and.throwError('full');
    expect(saveDraft('a', { content: 'x', base: '', at: 1 })).toBe(false);
  });

  it('judges a draft against the saved note', () => {
    const draft = { content: 'novo', base: 'velho', at: 1 };
    expect(judgeDraft(draft, 'novo')).toBe('obsolete');
    expect(judgeDraft(draft, 'velho')).toBe('restore');
    expect(judgeDraft(draft, 'outro aparelho')).toBe('conflict');
  });

  it('marks a copy without touching the folder line or the rest', () => {
    expect(asCopyContent('pasta: A\n\n# Título\ncorpo', ' (cópia)')).toBe(
      'pasta: A\n\n# Título (cópia)\ncorpo',
    );
    expect(asCopyContent('', ' (cópia)')).toBe('(cópia)');
  });
});
