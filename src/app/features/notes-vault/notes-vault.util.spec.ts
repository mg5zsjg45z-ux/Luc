import {
  getBacklinkIds,
  getNoteLinks,
  getNoteLinkTitles,
  getNoteTags,
  getNoteTitle,
  matchesQuery,
  renderWikiLinks,
  titleFromLinkHref,
} from './notes-vault.util';

describe('notes-vault.util', () => {
  it('derives the title from the first non-empty line', () => {
    expect(getNoteTitle('\n\n# Cardiologia \ntexto')).toBe('Cardiologia');
    expect(getNoteTitle('- [ ] item')).toBe('item');
    expect(getNoteTitle('')).toBe('');
  });

  it('finds wiki links, ignoring code', () => {
    expect(
      getNoteLinks('ver [[Insuficiência Cardíaca]] e [[ICC|aqui]] `[[nao]]`'),
    ).toEqual(['insuficiência cardíaca', 'icc']);
  });

  it('keeps the original spelling of linked titles', () => {
    expect(getNoteLinkTitles('[[Eco]] [[eco]] [[B|x]]')).toEqual(['Eco', 'B']);
  });

  it('finds tags but not headings', () => {
    expect(getNoteTags('# Título\n#estudo e #Revisão/2 a#b')).toEqual([
      'estudo',
      'revisão/2',
    ]);
  });

  it('renders wiki links as note hrefs and decodes them back', () => {
    const md = renderWikiLinks('[[Nota A|veja]] [[B]]');
    expect(md).toBe('[veja](#nota:Nota%20A) [B](#nota:B)');
    expect(titleFromLinkHref('http://x/#nota:Nota%20A')).toBe('Nota A');
    expect(titleFromLinkHref('https://google.com')).toBeNull();
  });

  it('computes backlinks', () => {
    const notes = [
      { id: 'a', content: '# A\n[[B]]' },
      { id: 'b', content: '# B' },
      { id: 'c', content: 'cita [[b]]' },
    ];
    expect(getBacklinkIds(notes, 'B', 'b')).toEqual(['a', 'c']);
  });

  it('matches queries ignoring accents and case', () => {
    expect(matchesQuery('Insuficiência Cardíaca', 'cardiaca insuf')).toBe(true);
    expect(matchesQuery('abc', 'abd')).toBe(false);
  });
});
