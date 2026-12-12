import {
  autoLayoutFolder,
  BOARD_FOLDER,
  BoardNode,
  edgePath,
  emptyBoard,
  freeSpot,
  isWebUrl,
  alignNodes,
  buildMinimap,
  moveGroup,
  removeNodes,
  isBoardNote,
  newBoardContent,
  nodeTitle,
  parseBoard,
  parseBoardResult,
  recoverInvalidBoard,
  pickSides,
  serializeBoard,
  setBoardTitle,
} from './notes-board.util';
import { getNoteFolder, getNoteTitle } from './notes-vault.util';

describe('notes-board.util (Luc quadros)', () => {
  it('creates a board note in the Quadros folder with a title', () => {
    const content = newBoardContent('História');
    expect(getNoteFolder(content)).toBe(BOARD_FOLDER);
    expect(getNoteTitle(content)).toBe('História');
    expect(isBoardNote(content)).toBeTrue();
    expect(parseBoard(content)).toEqual(emptyBoard());
  });

  it('tells a board note from a normal note', () => {
    expect(isBoardNote('# Nota\n\ntexto')).toBeFalse();
    expect(isBoardNote('# Nota\n\n```json\n{}\n```')).toBeFalse();
  });

  it('keeps folder and title when saving the board', () => {
    const content = newBoardContent('Quadro');
    const board = {
      nodes: [
        {
          id: 'a',
          type: 'file' as const,
          file: 'X/Nota A.md',
          x: 0,
          y: 0,
          width: 200,
          height: 60,
        },
        {
          id: 'b',
          type: 'text' as const,
          text: 'oi',
          x: 300,
          y: 0,
          width: 200,
          height: 60,
        },
      ],
      edges: [{ id: 'e', fromNode: 'a', toNode: 'b', label: 'leva a' }],
    };
    const saved = serializeBoard(content, board);
    expect(getNoteFolder(saved)).toBe(BOARD_FOLDER);
    expect(getNoteTitle(saved)).toBe('Quadro');
    expect(parseBoard(saved)).toEqual(board);
  });

  it('renames a board without touching the cards', () => {
    const content = serializeBoard(newBoardContent('Velho'), {
      nodes: [
        {
          id: 'a',
          type: 'text',
          text: '# não é título',
          x: 0,
          y: 0,
          width: 1,
          height: 1,
        },
      ],
      edges: [],
    });
    const renamed = setBoardTitle(content, 'Novo');
    expect(getNoteTitle(renamed)).toBe('Novo');
    expect(parseBoard(renamed).nodes[0].text).toBe('# não é título');
  });

  it('reads a broken board as empty instead of failing', () => {
    expect(parseBoard('# Q\n\n```json-canvas\n{oops\n```')).toEqual(emptyBoard());
    expect(parseBoard('# Q\n\n```json-canvas\n{"nodes":5}\n```')).toEqual(emptyBoard());
  });

  it('drops edges whose cards are gone', () => {
    const content = serializeBoard(newBoardContent('Q'), {
      nodes: [{ id: 'a', type: 'text', text: '', x: 0, y: 0, width: 1, height: 1 }],
      edges: [{ id: 'e', fromNode: 'a', toNode: 'zz' }],
    });
    expect(parseBoard(content).edges).toEqual([]);
  });

  it('gets the note title from a file card', () => {
    expect(
      nodeTitle({
        id: 'a',
        type: 'file',
        file: 'A/B/Nota X.md',
        x: 0,
        y: 0,
        width: 1,
        height: 1,
      }),
    ).toBe('Nota X');
  });

  describe('autoLayoutFolder', () => {
    const notes = [
      { title: 'História', folder: 'Bíblia' },
      { title: 'Patriarcas', folder: 'Bíblia/02 Patriarcas' },
      { title: 'Leitura 005', folder: 'Bíblia/02 Patriarcas' },
      { title: 'Criação', folder: 'Bíblia/01 Criação' },
      { title: 'Leitura 002', folder: 'Bíblia/01 Criação' },
      { title: 'Leitura 001', folder: 'Bíblia/01 Criação' },
      { title: 'Fora', folder: 'Outra' },
    ];
    const board = autoLayoutFolder(notes, 'Bíblia');
    const byTitle = new Map(board.nodes.map((n) => [nodeTitle(n), n]));

    it('puts only the notes of that folder on the board', () => {
      expect(board.nodes.length).toBe(6);
      expect(byTitle.has('Fora')).toBeFalse();
    });

    it('makes one column per subfolder in order, head note on top', () => {
      const criacao = byTitle.get('Criação')!;
      const patri = byTitle.get('Patriarcas')!;
      expect(criacao.x).toBeLessThan(patri.x);
      expect(criacao.y).toBe(patri.y);
      // Readings below their head, in name order.
      const l1 = byTitle.get('Leitura 001')!;
      const l2 = byTitle.get('Leitura 002')!;
      expect(l1.x).toBe(criacao.x);
      expect(l1.y).toBeGreaterThan(criacao.y);
      expect(l2.y).toBeGreaterThan(l1.y);
      // Notes right in the folder go to a first column.
      expect(byTitle.get('História')!.x).toBeLessThan(criacao.x);
    });

    it('links the start note and the column heads in a line', () => {
      const id = (t: string): string => byTitle.get(t)!.id;
      expect(board.edges.map((e) => [e.fromNode, e.toNode])).toEqual([
        [id('História'), id('Criação')],
        [id('Criação'), id('Patriarcas')],
      ]);
    });
  });

  describe('edges', () => {
    const a = { x: 0, y: 0, width: 100, height: 50 };
    const b = { x: 300, y: 0, width: 100, height: 50 };

    it('connects facing sides', () => {
      expect(pickSides(a, b)).toEqual({ fromSide: 'right', toSide: 'left' });
      expect(pickSides(b, a)).toEqual({ fromSide: 'left', toSide: 'right' });
      const below = { x: 0, y: 300, width: 100, height: 50 };
      expect(pickSides(a, below)).toEqual({ fromSide: 'bottom', toSide: 'top' });
    });

    it('draws a curve from side to side', () => {
      expect(edgePath(a, b, 'right', 'left')).toMatch(/^M 100 25 C .+ 300 25$/);
    });
  });

  describe('freeSpot', () => {
    const node = (x: number, y: number): BoardNode => ({
      id: `${x}-${y}`,
      type: 'text',
      x,
      y,
      width: 10,
      height: 10,
    });

    it('mantém o lugar quando está livre', () => {
      expect(freeSpot([node(0, 0)], 50, 50)).toEqual({ x: 50, y: 50 });
    });

    it('desloca o cartão novo para não cair em cima de outro', () => {
      expect(freeSpot([node(0, 0), node(32, 32)], 0, 0, 32)).toEqual({ x: 64, y: 64 });
    });
  });

  describe('unreadable and unknown data (P0.4)', () => {
    const wrap = (json: string): string => `# Q\n\n\`\`\`json-canvas\n${json}\n\`\`\`\n`;

    it('tells an empty valid board from broken JSON', () => {
      expect(parseBoardResult(wrap('{"nodes":[],"edges":[]}')).status).toBe('ok');
      expect(parseBoardResult('# Só texto').status).toBe('none');
      const bad = parseBoardResult(wrap('{"nodes":[{"id":'));
      expect(bad.status).toBe('invalid');
      expect(bad.raw).toBe('{"nodes":[{"id":');
    });

    it('treats JSON with the wrong shape as invalid', () => {
      expect(parseBoardResult(wrap('[1,2]')).status).toBe('invalid');
      expect(parseBoardResult(wrap('{"nodes":"x"}')).status).toBe('invalid');
    });

    it('keeps unknown fields, unreadable entries and dangling arrows when saving', () => {
      const json = JSON.stringify({
        version: 2,
        nodes: [
          {
            id: 'a',
            type: 'text',
            text: 'oi',
            x: 0,
            y: 0,
            width: 10,
            height: 10,
            color: '3',
          },
          { id: 'g', type: 'group', label: 'Grupo', x: 0, y: 0, width: 5, height: 5 },
        ],
        edges: [
          { id: 'e1', fromNode: 'a', toNode: 'g', color: '1' },
          { id: 'e2', fromNode: 'a', toNode: 'a', label: 'x' },
        ],
      });
      const content = wrap(json);
      const parsed = parseBoardResult(content);
      expect(parsed.status).toBe('ok');
      const saved = parseBoardResult(serializeBoard(content, parsed.board)).board;
      expect(saved.extra).toEqual({ version: 2 });
      expect(saved.nodes[0]['color']).toBe('3');
      expect(saved.skippedNodes?.length).toBe(1);
      expect(saved.skippedEdges?.length).toBe(1);
      expect(saved.edges.map((e) => e.id)).toEqual(['e2']);
    });

    it('starts a new board and keeps the unreadable text as a copy', () => {
      const content = wrap('{"nodes":[{"id":');
      const fixed = recoverInvalidBoard(content);
      expect(parseBoardResult(fixed).status).toBe('ok');
      expect(fixed).toContain('json-canvas-invalido');
      expect(fixed).toContain('{"nodes":[{"id":');
    });
  });

  describe('several cards at once', () => {
    const card = (id: string, x: number): BoardNode => ({
      id,
      type: 'text',
      text: id,
      x,
      y: 0,
      width: 10,
      height: 10,
    });
    const board = {
      nodes: [card('a', 0), card('b', 100), card('c', 200)],
      edges: [
        { id: 'e1', fromNode: 'a', toNode: 'b' },
        { id: 'e2', fromNode: 'b', toNode: 'c' },
      ],
    };

    it('moves only the picked cards, together', () => {
      const out = moveGroup(
        board.nodes,
        [
          { id: 'a', nx: 0, ny: 0 },
          { id: 'b', nx: 100, ny: 0 },
        ],
        5,
        7,
      );
      expect(out.map((n) => [n.x, n.y])).toEqual([
        [5, 7],
        [105, 7],
        [200, 0],
      ]);
    });

    it('removes picked cards and the arrows touching them', () => {
      const out = removeNodes(board, new Set(['a', 'c']));
      expect(out.nodes.map((n) => n.id)).toEqual(['b']);
      expect(out.edges).toEqual([]);
    });
  });

  describe('align and minimap', () => {
    const card = (id: string, x: number, y: number, w = 10, h = 10): BoardNode => ({
      id,
      type: 'text',
      text: id,
      x,
      y,
      width: w,
      height: h,
    });

    it('aligns picked cards by the left or top edge, others stay', () => {
      const nodes = [card('a', 40, 5), card('b', 10, 50), card('c', 99, 99)];
      const ids = new Set(['a', 'b']);
      expect(alignNodes(nodes, ids, 'left').map((n) => n.x)).toEqual([10, 10, 99]);
      expect(alignNodes(nodes, ids, 'top').map((n) => n.y)).toEqual([5, 5, 99]);
      expect(alignNodes(nodes, new Set(['a']), 'left')).toEqual(nodes);
    });

    it('fits every card in the box and maps clicks back to the board', () => {
      const nodes = [card('a', 0, 0, 100, 50), card('b', 900, 450, 100, 50)];
      const m = buildMinimap(nodes, 160, 110, 6);
      for (const r of m.rects) {
        expect(r.x).toBeGreaterThanOrEqual(0);
        expect(r.y).toBeGreaterThanOrEqual(0);
        expect(r.x + r.w).toBeLessThanOrEqual(160);
        expect(r.y + r.h).toBeLessThanOrEqual(110);
      }
      const back = m.toBoard(m.rects[1].x, m.rects[1].y);
      expect(Math.round(back.x)).toBe(900);
      expect(Math.round(back.y)).toBe(450);
      expect(buildMinimap([], 160, 110).rects).toEqual([]);
    });
  });

  describe('image cards (links)', () => {
    const wrap = (json: string): string => `# Q\n\n\`\`\`json-canvas\n${json}\n\`\`\`\n`;

    it('accepts only http(s) addresses', () => {
      expect(isWebUrl('https://exemplo.com/a.png')).toBe(true);
      expect(isWebUrl('http://exemplo.com/a.png')).toBe(true);
      expect(isWebUrl('javascript:alert(1)')).toBe(false);
      expect(isWebUrl('data:image/png;base64,AAAA')).toBe(false);
      expect(isWebUrl('não é endereço')).toBe(false);
    });

    it('reads link cards, keeps unsafe ones untouched but unread, and writes them back', () => {
      const json = JSON.stringify({
        nodes: [
          {
            id: 'i',
            type: 'link',
            url: 'https://exemplo.com/a.png',
            x: 0,
            y: 0,
            width: 5,
            height: 5,
          },
          {
            id: 'x',
            type: 'link',
            url: 'javascript:alert(1)',
            x: 0,
            y: 0,
            width: 5,
            height: 5,
          },
        ],
        edges: [],
      });
      const content = wrap(json);
      const parsed = parseBoardResult(content);
      expect(parsed.board.nodes.map((n) => n.id)).toEqual(['i']);
      expect(parsed.board.nodes[0].url).toBe('https://exemplo.com/a.png');
      expect(parsed.board.skippedNodes?.length).toBe(1);
      const again = parseBoardResult(serializeBoard(content, parsed.board));
      expect(again.board.nodes.length).toBe(1);
      expect(again.board.skippedNodes?.length).toBe(1);
    });
  });
});
