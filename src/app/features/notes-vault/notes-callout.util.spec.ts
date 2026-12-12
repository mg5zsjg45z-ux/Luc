import { parseCallout } from './notes-callout.util';

describe('notes-callout.util', () => {
  it('reads Portuguese and English types and strips the marker', () => {
    expect(parseCallout('[!dica] Beba água')).toEqual({
      type: 'dica',
      rest: 'Beba água',
    });
    expect(parseCallout('[!WARNING]\ncuidado')).toEqual({
      type: 'aviso',
      rest: 'cuidado',
    });
  });

  it('ignores normal quotes and unknown types', () => {
    expect(parseCallout('só uma citação')).toBeNull();
    expect(parseCallout('[!xyz] ?')).toBeNull();
    expect(parseCallout('texto [!dica] no meio')).toBeNull();
  });
});
