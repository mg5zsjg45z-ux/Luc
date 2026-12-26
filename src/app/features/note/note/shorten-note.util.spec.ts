import { shortenNote } from './shorten-note.util';

describe('shortenNote', () => {
  const table = 'Intro\n\n| A | B |\n|---|---|\n| one | two |\n| three | four |\n\nFim';

  it('cuts ordinary text at the length', () => {
    expect(shortenNote('abcdefgh', 3)).toBe('abc');
  });

  it('keeps the header and separator together', () => {
    expect(shortenNote(table, 10)).toBe('Intro\n\n| A | B |\n|---|---|');
  });

  it('ends a cut table on a whole row', () => {
    expect(shortenNote(table, 30)).toBe('Intro\n\n| A | B |\n|---|---|\n| one | two |');
  });

  it('cuts normally after the table', () => {
    expect(shortenNote(table, table.length - 1)).toBe(table.slice(0, -1));
  });
});
