import { bundleNotes, newContents, parseBundle } from './notes-bundle.util';

describe('notes-bundle.util', () => {
  it('round-trips notes with folders, blank lines and the marker text', () => {
    const notes = [
      'pasta: A/B\n# Um\n\ncorpo',
      '# Dois\n<!--luc-nota-->\n\\<!--luc-nota-->\nfim',
      '# Três',
      'termina com quebra\n',
    ];
    expect(parseBundle(bundleNotes(notes))).toEqual(notes);
  });

  it('treats a plain file as one note and an empty one as none', () => {
    expect(parseBundle('# Só um\r\ntexto')).toEqual(['# Só um\r\ntexto']);
    expect(parseBundle('  \n')).toEqual([]);
  });

  it('imports only what is new, so repeating an import adds nothing', () => {
    const incoming = ['a', 'b', 'a'];
    expect(newContents(incoming, ['b'])).toEqual(['a']);
    expect(newContents(incoming, ['a', 'b'])).toEqual([]);
  });
});
