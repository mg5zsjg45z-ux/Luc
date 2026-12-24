import { rewriteMovedNoteRefs } from './notes-move.util';
import { newBoardContent, parseBoardResult, serializeBoard } from './notes-board.util';
import { buildNoteRefIndex } from './notes-resolver.util';

describe('rewriteMovedNoteRefs', () => {
  const index = buildNoteRefIndex([
    { id: 'pcr', title: 'PCR', folder: 'Medicina' },
    { id: 'pcr2', title: 'PCR', folder: 'Outra' },
    { id: 'solo', title: 'Solo', folder: 'Medicina' },
  ]);
  const moved = new Map([
    ['pcr', 'Saúde'],
    ['solo', ''],
  ]);

  it('atualiza links com o caminho da pasta e mantém o rótulo', () => {
    expect(rewriteMovedNoteRefs('a [[Medicina/PCR|ver]] b', index, moved)).toBe(
      'a [[Saúde/PCR|ver]] b',
    );
    expect(rewriteMovedNoteRefs('[[Medicina/Solo]]', index, moved)).toBe('[[Solo]]');
  });

  it('não mexe em links só com o título, de outra pasta ou dentro de código', () => {
    const text = '[[Solo]] [[Outra/PCR]] `[[Medicina/PCR]]`';
    expect(rewriteMovedNoteRefs(text, index, moved)).toBe(text);
  });

  it('atualiza os cartões de um quadro', () => {
    const board = serializeBoard(newBoardContent('Q'), {
      nodes: [
        {
          id: 'a',
          type: 'file',
          file: 'Medicina/PCR.md',
          x: 0,
          y: 0,
          width: 9,
          height: 9,
        },
      ],
      edges: [],
    });
    const out = parseBoardResult(rewriteMovedNoteRefs(board, index, moved));
    expect(out.board.nodes[0].file).toBe('Saúde/PCR.md');
  });
});
