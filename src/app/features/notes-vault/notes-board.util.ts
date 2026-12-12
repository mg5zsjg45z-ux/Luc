/**
 * Luc: "Quadros" do Caderno — boards where note cards are placed by hand and
 * joined by arrows, like a node editor (ComfyUI) or Obsidian's Canvas.
 *
 * A board is a normal note (so it syncs like any other): a `pasta:` line, a
 * `# Title` and one ```json-canvas fenced block holding JSON Canvas 1.0
 * (https://jsoncanvas.org/spec/1.0/). Note cards use `type: 'file'` with a
 * `Pasta/Título.md` path, the way Obsidian names a note, and are resolved by
 * title.
 */
import { getNoteBody, setNoteFolder } from './notes-vault.util';

export const BOARD_FOLDER = 'Quadros';
const FENCE_OPEN = '```json-canvas';
const FENCE_RE = /```json-canvas\n([\s\S]*?)\n```/;

export type BoardSide = 'top' | 'right' | 'bottom' | 'left';

export interface BoardNode {
  id: string;
  type: 'file' | 'text' | 'link';
  x: number;
  y: number;
  width: number;
  height: number;
  /** For `file`: `Pasta/Título.md`. */
  file?: string;
  /** For `text`: the card's text. */
  text?: string;
  /** For `link`: an http(s) address, shown as an image. */
  url?: string;
  /** Other JSON Canvas fields (colour, …), kept as they are. */
  [key: string]: unknown;
}

export interface BoardEdge {
  id: string;
  fromNode: string;
  toNode: string;
  fromSide?: BoardSide;
  toSide?: BoardSide;
  label?: string;
  [key: string]: unknown;
}

export interface Board {
  nodes: BoardNode[];
  edges: BoardEdge[];
  /** Top-level JSON Canvas fields this app does not know; written back as they were. */
  extra?: Record<string, unknown>;
  /** Entries that could not be read as cards/arrows; written back untouched. */
  skippedNodes?: unknown[];
  skippedEdges?: unknown[];
}

export interface BoardRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const NOTE_CARD_WIDTH = 240;
export const NOTE_CARD_HEIGHT = 56;
export const TEXT_CARD_WIDTH = 240;
export const TEXT_CARD_HEIGHT = 100;

/** Small helpers so no line mixes operators (lint and prettier disagree on parens). */
export const half = (v: number): number => v / 2;
export const times = (a: number, b: number): number => a * b;

/** Moves a new card down-right until it no longer sits exactly on another one. */
export const freeSpot = (
  nodes: readonly BoardNode[],
  x: number,
  y: number,
  step = 72,
): { x: number; y: number } => {
  let spot = { x, y };
  while (nodes.some((n) => n.x === spot.x && n.y === spot.y)) {
    spot = { x: spot.x + step, y: spot.y + step };
  }
  return spot;
};

export const emptyBoard = (): Board => ({ nodes: [], edges: [] });

export const isBoardNote = (content: string): boolean =>
  FENCE_RE.test(getNoteBody(content || ''));

const toJson = (board: Board): string =>
  JSON.stringify(
    {
      ...board.extra,
      nodes: [...board.nodes, ...(board.skippedNodes || [])],
      edges: [...board.edges, ...(board.skippedEdges || [])],
    },
    null,
    1,
  );

export const newBoardContent = (title: string): string =>
  setNoteFolder(
    `# ${title}\n\n${FENCE_OPEN}\n${toJson(emptyBoard())}\n\`\`\`\n`,
    BOARD_FOLDER,
  );

const isNum = (v: unknown): v is number => typeof v === 'number' && isFinite(v);
const SIDES: readonly string[] = ['top', 'right', 'bottom', 'left'];

/** Fields this app does not know are kept as they are and written back. */
const KNOWN_NODE = ['id', 'type', 'x', 'y', 'width', 'height', 'file', 'text', 'url'];
const KNOWN_EDGE = ['id', 'fromNode', 'toNode', 'fromSide', 'toSide', 'label'];

const unknownFields = (
  raw: Record<string, unknown>,
  known: readonly string[],
): Record<string, unknown> =>
  Object.fromEntries(Object.entries(raw).filter(([k]) => !known.includes(k)));

/** True for http(s) addresses (no javascript:, data: or file: pictures). */
export const isWebUrl = (url: string): boolean => {
  try {
    const u = new URL(url.trim());
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
};

export const IMAGE_CARD_WIDTH = 240;
export const IMAGE_CARD_HEIGHT = 180;

const cleanNode = (raw: unknown): BoardNode | null => {
  if (!raw || typeof raw !== 'object') return null;
  const n = raw as Record<string, unknown>;
  if (
    typeof n.id !== 'string' ||
    (n.type !== 'file' && n.type !== 'text' && n.type !== 'link')
  ) {
    return null;
  }
  if (![n.x, n.y, n.width, n.height].every(isNum)) return null;
  const node: BoardNode = {
    ...unknownFields(n, KNOWN_NODE),
    id: n.id,
    type: n.type,
    x: n.x as number,
    y: n.y as number,
    width: n.width as number,
    height: n.height as number,
  };
  if (n.type === 'file') {
    if (typeof n.file !== 'string') return null;
    node.file = n.file;
  } else if (n.type === 'link') {
    // Only web addresses become cards; anything else is kept untouched, unread.
    if (typeof n.url !== 'string' || !isWebUrl(n.url)) return null;
    node.url = n.url;
  } else {
    node.text = typeof n.text === 'string' ? n.text : '';
  }
  return node;
};

const cleanEdge = (raw: unknown, ids: Set<string>): BoardEdge | null => {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Record<string, unknown>;
  if (typeof e.id !== 'string' || typeof e.fromNode !== 'string') return null;
  if (typeof e.toNode !== 'string') return null;
  if (!ids.has(e.fromNode) || !ids.has(e.toNode)) return null;
  const edge: BoardEdge = {
    ...unknownFields(e, KNOWN_EDGE),
    id: e.id,
    fromNode: e.fromNode,
    toNode: e.toNode,
  };
  if (typeof e.fromSide === 'string' && SIDES.includes(e.fromSide)) {
    edge.fromSide = e.fromSide as BoardSide;
  }
  if (typeof e.toSide === 'string' && SIDES.includes(e.toSide)) {
    edge.toSide = e.toSide as BoardSide;
  }
  if (typeof e.label === 'string' && e.label) edge.label = e.label;
  return edge;
};

export type BoardParseStatus =
  /** No board block in the note (a new, empty board). */
  | 'none'
  /** A readable board (it may still be empty). */
  | 'ok'
  /** A board block that cannot be read: it must not be overwritten. */
  | 'invalid';

export interface BoardParseResult {
  board: Board;
  status: BoardParseStatus;
  /** The text between the fences, for recovery when `status` is 'invalid'. */
  raw: string;
}

/**
 * Reads the board in a note and says whether it could be read. Unreadable JSON
 * is reported as 'invalid' (never silently turned into an empty board), and
 * entries or fields this app does not understand are kept for writing back.
 */
export const parseBoardResult = (content: string): BoardParseResult => {
  const m = getNoteBody(content || '').match(FENCE_RE);
  if (!m) return { board: emptyBoard(), status: 'none', raw: '' };
  const invalid = (): BoardParseResult => ({
    board: emptyBoard(),
    status: 'invalid',
    raw: m[1],
  });
  let data: unknown;
  try {
    data = JSON.parse(m[1]);
  } catch {
    return invalid();
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return invalid();
  const d = data as Record<string, unknown>;
  const rawNodes = d.nodes === undefined ? [] : d.nodes;
  const rawEdges = d.edges === undefined ? [] : d.edges;
  if (!Array.isArray(rawNodes) || !Array.isArray(rawEdges)) return invalid();
  const nodes: BoardNode[] = [];
  const keptNodes: unknown[] = [];
  for (const r of rawNodes) {
    const node = cleanNode(r);
    if (node) nodes.push(node);
    else keptNodes.push(r);
  }
  const ids = new Set(nodes.map((n) => n.id));
  const edges: BoardEdge[] = [];
  const keptEdges: unknown[] = [];
  for (const r of rawEdges) {
    const edge = cleanEdge(r, ids);
    if (edge) edges.push(edge);
    else keptEdges.push(r);
  }
  const board: Board = { nodes, edges };
  const extra = unknownFields(d, ['nodes', 'edges']);
  if (Object.keys(extra).length) board.extra = extra;
  if (keptNodes.length) board.skippedNodes = keptNodes;
  if (keptEdges.length) board.skippedEdges = keptEdges;
  return { board, status: 'ok', raw: m[1] };
};

/** The board in a note; anything unreadable becomes an empty board. */
export const parseBoard = (content: string): Board => parseBoardResult(content).board;

/**
 * For a board block that cannot be read: puts a fresh empty board in its place
 * and keeps the old text in the note as a `json-canvas-invalido` block, so
 * nothing is lost.
 */
export const recoverInvalidBoard = (content: string): string => {
  const m = content.match(FENCE_RE);
  if (!m) return content;
  const block = `${FENCE_OPEN}\n${toJson(emptyBoard())}\n\`\`\``;
  const copy = `\`\`\`json-canvas-invalido\n${m[1]}\n\`\`\``;
  return content.replace(FENCE_RE, () => `${block}\n\n${copy}`);
};

/** Renames a board: replaces its `# Title` line. */
export const setBoardTitle = (content: string, title: string): string =>
  /^# .*$/m.test(content)
    ? content.replace(/^# .*$/m, () => `# ${title.trim()}`)
    : content;

/** Writes the board into the note, keeping its folder and title. */
export const serializeBoard = (content: string, board: Board): string => {
  const block = `${FENCE_OPEN}\n${toJson(board)}\n\`\`\``;
  return FENCE_RE.test(content)
    ? content.replace(FENCE_RE, () => block)
    : `${content.replace(/\s*$/, '')}\n\n${block}\n`;
};

export const noteFilePath = (folder: string, title: string): string =>
  `${folder ? `${folder}/` : ''}${title}.md`;

/** The note title a card points at ('' for text cards). */
export const nodeTitle = (node: BoardNode): string =>
  node.type === 'file' && node.file
    ? (node.file.split('/').pop() || '').replace(/\.md$/i, '')
    : '';

const byName = (a: string, b: string): number =>
  a.localeCompare(b, 'pt-BR', { numeric: true, sensitivity: 'base' });

const COLUMN_GAP = 80;
const HEAD_GAP = 60;
const ROW_GAP = 16;

/**
 * "Montar automaticamente": one column per subfolder of `folder` (in name
 * order, so "01 …" to "12 …" runs left to right), its main note on top and
 * the rest below; notes right in `folder` start the line in a first column.
 * Arrows join the start note and the column heads, like a timeline.
 */
export const autoLayoutFolder = (
  notes: { title: string; folder: string }[],
  folder: string,
): Board => {
  const inside = notes.filter(
    (n) => n.title && (n.folder === folder || n.folder.startsWith(`${folder}/`)),
  );
  const root = inside.filter((n) => n.folder === folder);
  const groups = new Map<string, { title: string; folder: string }[]>();
  for (const n of inside) {
    if (n.folder === folder) continue;
    const sub = n.folder.slice(folder.length + 1).split('/')[0];
    groups.set(sub, [...(groups.get(sub) || []), n]);
  }
  const columns: { title: string; folder: string }[][] = [];
  if (root.length) columns.push([...root].sort((a, b) => byName(a.title, b.title)));
  for (const sub of [...groups.keys()].sort(byName)) {
    const plain = sub.replace(/^\d+\s+/, '').toLocaleLowerCase('pt-BR');
    const list = [...groups.get(sub)!].sort((a, b) => byName(a.title, b.title));
    const head = list.findIndex((n) => n.title.toLocaleLowerCase('pt-BR') === plain);
    if (head > 0) list.unshift(...list.splice(head, 1));
    columns.push(list);
  }

  const nodes: BoardNode[] = [];
  const heads: string[] = [];
  columns.forEach((col, c) => {
    const x = c * (NOTE_CARD_WIDTH + COLUMN_GAP);
    col.forEach((n, r) => {
      const id = `n${nodes.length + 1}`;
      if (r === 0) heads.push(id);
      nodes.push({
        id,
        type: 'file',
        file: noteFilePath(n.folder, n.title),
        x,
        y:
          r === 0
            ? 0
            : NOTE_CARD_HEIGHT + HEAD_GAP + times(r - 1, NOTE_CARD_HEIGHT + ROW_GAP),
        width: NOTE_CARD_WIDTH,
        height: NOTE_CARD_HEIGHT,
      });
    });
  });
  const edges: BoardEdge[] = heads.slice(1).map((to, i) => ({
    id: `e${i + 1}`,
    fromNode: heads[i],
    toNode: to,
    fromSide: 'right',
    toSide: 'left',
  }));
  return { nodes, edges };
};

/** The sides two cards face each other with. */
export const pickSides = (
  a: BoardRect,
  b: BoardRect,
): { fromSide: BoardSide; toSide: BoardSide } => {
  const dx = b.x + half(b.width) - (a.x + half(a.width));
  const dy = b.y + half(b.height) - (a.y + half(a.height));
  if (Math.abs(dx) >= Math.abs(dy)) {
    return dx >= 0
      ? { fromSide: 'right', toSide: 'left' }
      : { fromSide: 'left', toSide: 'right' };
  }
  return dy >= 0
    ? { fromSide: 'bottom', toSide: 'top' }
    : { fromSide: 'top', toSide: 'bottom' };
};

export const sidePoint = (r: BoardRect, side: BoardSide): { x: number; y: number } => {
  switch (side) {
    case 'top':
      return { x: r.x + half(r.width), y: r.y };
    case 'bottom':
      return { x: r.x + half(r.width), y: r.y + r.height };
    case 'left':
      return { x: r.x, y: r.y + half(r.height) };
    default:
      return { x: r.x + r.width, y: r.y + half(r.height) };
  }
};

const SIDE_DIR: Record<BoardSide, { x: number; y: number }> = {
  top: { x: 0, y: -1 },
  bottom: { x: 0, y: 1 },
  left: { x: -1, y: 0 },
  right: { x: 1, y: 0 },
};

/** A smooth curve leaving and entering the cards at a right angle. */
export const curveBetween = (
  p: { x: number; y: number },
  pSide: BoardSide,
  q: { x: number; y: number },
  qSide: BoardSide | null,
): string => {
  const pull = Math.max(40, Math.hypot(q.x - p.x, q.y - p.y) / 2.5);
  const c1 = {
    x: p.x + times(SIDE_DIR[pSide].x, pull),
    y: p.y + times(SIDE_DIR[pSide].y, pull),
  };
  const c2 = qSide
    ? { x: q.x + times(SIDE_DIR[qSide].x, pull), y: q.y + times(SIDE_DIR[qSide].y, pull) }
    : q;
  const r = (v: number): number => Math.round(v);
  return `M ${r(p.x)} ${r(p.y)} C ${r(c1.x)} ${r(c1.y)}, ${r(c2.x)} ${r(c2.y)}, ${r(q.x)} ${r(q.y)}`;
};

export const edgePath = (
  a: BoardRect,
  b: BoardRect,
  fromSide: BoardSide,
  toSide: BoardSide,
): string => curveBetween(sidePoint(a, fromSide), fromSide, sidePoint(b, toSide), toSide);

/** Moves the cards of `group` to their starting spot plus (dx, dy); other cards stay. */
export const moveGroup = (
  nodes: readonly BoardNode[],
  group: readonly { id: string; nx: number; ny: number }[],
  dx: number,
  dy: number,
): BoardNode[] => {
  const start = new Map(group.map((g) => [g.id, g]));
  return nodes.map((n) => {
    const g = start.get(n.id);
    return g ? { ...n, x: g.nx + dx, y: g.ny + dy } : n;
  });
};

/** Removes cards and every arrow that touches them. */
export const removeNodes = (board: Board, ids: ReadonlySet<string>): Board => ({
  ...board,
  nodes: board.nodes.filter((n) => !ids.has(n.id)),
  edges: board.edges.filter((e) => !ids.has(e.fromNode) && !ids.has(e.toNode)),
});

/** Lines up the picked cards by their left edge or their top edge. */
export const alignNodes = (
  nodes: readonly BoardNode[],
  ids: ReadonlySet<string>,
  edge: 'left' | 'top',
): BoardNode[] => {
  const picked = nodes.filter((n) => ids.has(n.id));
  if (picked.length < 2) return [...nodes];
  const target = Math.min(...picked.map((n) => (edge === 'left' ? n.x : n.y)));
  return nodes.map((n) =>
    ids.has(n.id) ? (edge === 'left' ? { ...n, x: target } : { ...n, y: target }) : n,
  );
};

export interface Minimap {
  rects: { id: string; x: number; y: number; w: number; h: number }[];
  /** Board point under a minimap point (for click to go there). */
  toBoard: (px: number, py: number) => { x: number; y: number };
}

/** Small overview of every card inside a `width` x `height` box. */
export const buildMinimap = (
  nodes: readonly BoardNode[],
  width: number,
  height: number,
  pad = 6,
): Minimap => {
  if (!nodes.length) {
    return { rects: [], toBoard: () => ({ x: 0, y: 0 }) };
  }
  const minX = Math.min(...nodes.map((n) => n.x));
  const minY = Math.min(...nodes.map((n) => n.y));
  const maxX = Math.max(...nodes.map((n) => n.x + n.width));
  const maxY = Math.max(...nodes.map((n) => n.y + n.height));
  const room = (size: number): number => size - times(pad, 2);
  const scale = Math.min(
    room(width) / Math.max(1, maxX - minX),
    room(height) / Math.max(1, maxY - minY),
  );
  const ox = pad - times(minX, scale);
  const oy = pad - times(minY, scale);
  return {
    rects: nodes.map((n) => ({
      id: n.id,
      x: times(n.x, scale) + ox,
      y: times(n.y, scale) + oy,
      w: Math.max(2, times(n.width, scale)),
      h: Math.max(2, times(n.height, scale)),
    })),
    toBoard: (px, py) => ({ x: (px - ox) / scale, y: (py - oy) / scale }),
  };
};
