import {
  addToTrash,
  getTrash,
  getVersions,
  MAX_TRASH,
  MAX_VERSIONS_PER_NOTE,
  MIN_VERSION_GAP_MS,
  recordVersion,
  removeFromTrash,
} from './note-history.util';

describe('note-history.util', () => {
  beforeEach(() => {
    localStorage.removeItem('luc.notes-versions');
    localStorage.removeItem('luc.notes-trash');
  });
  afterEach(() => {
    localStorage.removeItem('luc.notes-versions');
    localStorage.removeItem('luc.notes-trash');
  });

  it('keeps a replaced text, newest first, at most one every two minutes', () => {
    const t = 1_000_000;
    recordVersion('a', 'um', t);
    recordVersion('a', 'dois', t + 1000); // too soon: skipped
    recordVersion('a', 'três', t + MIN_VERSION_GAP_MS + 1);
    recordVersion('a', 'quatro', t + MIN_VERSION_GAP_MS + 2, true); // forced
    expect(getVersions('a').map((v) => v.content)).toEqual(['quatro', 'três', 'um']);
  });

  it('never stores the same text twice, empty text, or more than the limit', () => {
    recordVersion('a', '   ', 1);
    recordVersion('a', 'x', 1);
    recordVersion('a', 'x', MIN_VERSION_GAP_MS * 10);
    expect(getVersions('a').length).toBe(1);
    for (let i = 0; i < MAX_VERSIONS_PER_NOTE + 5; i++) {
      recordVersion('b', `v${i}`, MIN_VERSION_GAP_MS * 2 * (i + 1));
    }
    expect(getVersions('b').length).toBe(MAX_VERSIONS_PER_NOTE);
    expect(getVersions('b')[0].content).toBe(`v${MAX_VERSIONS_PER_NOTE + 4}`);
  });

  it('keeps deleted notes in the trash, newest first, and restores by removing', () => {
    addToTrash({ id: 'a', content: 'A' }, 1);
    addToTrash({ id: 'b', content: 'B' }, 2);
    addToTrash({ id: 'c', content: '  ' }, 3);
    expect(getTrash().map((t) => t.id)).toEqual(['b', 'a']);
    removeFromTrash('b');
    expect(getTrash().map((t) => t.id)).toEqual(['a']);
    for (let i = 0; i < MAX_TRASH + 5; i++)
      addToTrash({ id: `n${i}`, content: 'x' }, i + 10);
    expect(getTrash().length).toBe(MAX_TRASH);
  });

  it('survives broken storage', () => {
    localStorage.setItem('luc.notes-versions', '{oops');
    localStorage.setItem('luc.notes-trash', '[1,');
    expect(getVersions('a')).toEqual([]);
    expect(getTrash()).toEqual([]);
  });
});
