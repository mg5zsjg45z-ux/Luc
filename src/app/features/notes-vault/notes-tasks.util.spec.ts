import { findConvertibleItems, markConverted } from './notes-tasks.util';

describe('notes-tasks.util', () => {
  const note = [
    '# Estudo',
    '- [ ] Ler capítulo 3',
    '- [x] Feito',
    '  * [ ] Resolver exercícios',
    '```',
    '- [ ] dentro de código',
    '```',
    '- [ ] Já virou <!-- tarefa:abc -->',
    'texto - [ ] não é item',
  ].join('\n');

  it('finds only open, unconverted items outside code', () => {
    expect(findConvertibleItems(note)).toEqual([
      { line: 1, text: 'Ler capítulo 3' },
      { line: 3, text: 'Resolver exercícios' },
    ]);
  });

  it('is idempotent: converted lines are not found again', () => {
    const items = findConvertibleItems(note);
    const done = markConverted(note, items, ['t1', 't2']);
    expect(done).toContain('- [ ] Ler capítulo 3 <!-- tarefa:t1 -->');
    expect(done).toContain('* [ ] Resolver exercícios <!-- tarefa:t2 -->');
    expect(findConvertibleItems(done)).toEqual([]);
  });

  it('keeps CRLF line endings', () => {
    const crlf = '- [ ] a\r\n- [ ] b';
    const out = markConverted(crlf, findConvertibleItems(crlf), ['1', '2']);
    expect(out).toBe('- [ ] a <!-- tarefa:1 -->\r\n- [ ] b <!-- tarefa:2 -->');
  });
});
