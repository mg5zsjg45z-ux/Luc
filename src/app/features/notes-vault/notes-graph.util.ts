import { buildNoteRefIndex, resolveUniqueNoteId } from './notes-resolver.util';
import { getNoteFolder, getNoteLinks, getNoteTitle } from './notes-vault.util';

export interface GraphNode {
  id: string;
  title: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Number of links touching this node (drives the circle size). */
  degree: number;
  /** The note's `pasta:` folder ('' when none); drives the node color. */
  folder: string;
  /** Pinned while the user drags it. */
  isFixed?: boolean;
}

export interface GraphEdge {
  source: string;
  target: string;
}

export interface NotesGraph {
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/**
 * Notes become nodes, [[links]] between existing notes become edges
 * (deduplicated, undirected, no self links). Existing positions are kept so
 * the layout doesn't jump when a note changes.
 */
export const buildNotesGraph = (
  notes: { id: string; content: string }[],
  prev: Map<string, { x: number; y: number }> = new Map(),
): NotesGraph => {
  const index = buildNoteRefIndex(
    notes.map((n) => ({
      id: n.id,
      title: getNoteTitle(n.content),
      folder: getNoteFolder(n.content),
    })),
  );

  const seen = new Set<string>();
  const edges: GraphEdge[] = [];
  notes.forEach((n) => {
    getNoteLinks(n.content).forEach((key) => {
      // Ambiguous or missing references draw no arrow: never pick a note by chance.
      const target = resolveUniqueNoteId(index, key);
      if (!target || target === n.id) return;
      const pair = n.id < target ? `${n.id}|${target}` : `${target}|${n.id}`;
      if (seen.has(pair)) return;
      seen.add(pair);
      edges.push({ source: n.id, target });
    });
  });

  const degree = new Map<string, number>();
  edges.forEach((e) => {
    degree.set(e.source, (degree.get(e.source) || 0) + 1);
    degree.set(e.target, (degree.get(e.target) || 0) + 1);
  });

  const nodes: GraphNode[] = notes.map((n, i) => {
    const p = prev.get(n.id);
    // golden-angle spiral as a deterministic starting layout
    const angle = i * 2.39996;
    const r = 30 * Math.sqrt(i + 1);
    return {
      id: n.id,
      title: getNoteTitle(n.content),
      folder: getNoteFolder(n.content),
      x: p ? p.x : Math.cos(angle) * r,
      y: p ? p.y : Math.sin(angle) * r,
      vx: 0,
      vy: 0,
      degree: degree.get(n.id) || 0,
    };
  });

  return { nodes, edges };
};

/**
 * Hues for the top folders, in turn: Luc's blue first, then hues far apart
 * from each other so two folders never look alike.
 */
const FOLDER_HUES = [222, 145, 28, 275, 350, 185, 48, 310];
const FOLDER_SATURATION = 65;
/** The top folder's own notes: the darkest tone. */
const TOP_FOLDER_LIGHTNESS = 28;
/** Subfolders spread between these tones, in name order. */
const SUBFOLDER_LIGHTNESS_MIN = 38;
const SUBFOLDER_LIGHTNESS_MAX = 72;

/**
 * Luc: one color per top folder, and tones of it for its subfolders
 * (darker to lighter in name order, so "01 …" to "12 …" reads as a
 * gradient). Many hues made the graph look like a rainbow. Notes outside
 * any folder get no entry and stay neutral.
 */
export const buildFolderColors = (folders: string[]): Map<string, string> => {
  const sorted = [...new Set(folders.filter(Boolean))].sort((a, b) =>
    a.localeCompare(b, 'pt-BR'),
  );
  const topOf = (f: string): string => f.split('/')[0];
  const tops = [...new Set(sorted.map(topOf))];
  const out = new Map<string, string>();
  tops.forEach((top, i) => {
    const hue = FOLDER_HUES[i % FOLDER_HUES.length];
    const tone = (l: number): string =>
      `hsl(${hue}, ${FOLDER_SATURATION}%, ${Math.round(l)}%)`;
    out.set(top, tone(TOP_FOLDER_LIGHTNESS));
    const subs = sorted.filter((f) => f !== top && topOf(f) === top);
    const span = SUBFOLDER_LIGHTNESS_MAX - SUBFOLDER_LIGHTNESS_MIN;
    subs.forEach((f, j) => {
      const at = subs.length > 1 ? j / (subs.length - 1) : 0.5;
      const offset = at * span;
      out.set(f, tone(SUBFOLDER_LIGHTNESS_MIN + offset));
    });
  });
  return out;
};

/** Below this many notes every node is named. */
export const GRAPH_ALL_LABELS_MAX_NODES = 60;
/** In a bigger graph, only notes with this many links are named. */
export const GRAPH_LABEL_MIN_DEGREE = 8;

/**
 * Luc: in a big graph the names pile up into a blur, so only the main notes
 * (many links) are named; the others show their name while under focus.
 */
export const isGraphLabelShown = (
  degree: number,
  nodeCount: number,
  isFocused: boolean,
): boolean =>
  isFocused ||
  nodeCount <= GRAPH_ALL_LABELS_MAX_NODES ||
  degree >= GRAPH_LABEL_MIN_DEGREE;

const REPULSION = 5000;
/** Above this many nodes repulsion is computed per grid cell. */
const GRID_FROM = 400;
const GRID_CELL = 300;
const SPRING_LEN = 80;
const SPRING_K = 0.08;
const CENTER_K = 0.012;
const DAMPING = 0.7;
const MAX_SPEED = 25;

/**
 * One step of a small force layout (repulsion between all nodes, springs on
 * edges, weak pull to the center). Mutates the nodes; returns the total
 * movement so callers can stop once the layout settles.
 */
export const stepNotesGraph = (graph: NotesGraph): number => {
  const { nodes, edges } = graph;
  const index = new Map(nodes.map((n) => [n.id, n]));

  const repel = (a: GraphNode, b: GraphNode, i: number, j: number): void => {
    let dx = a.x - b.x;
    let dy = a.y - b.y;
    let d2 = Math.hypot(dx, dy) ** 2;
    if (d2 < 0.01) {
      dx = (i - j) * 0.1;
      dy = 0.1;
      d2 = Math.hypot(dx, dy) ** 2;
    }
    const f = REPULSION / d2;
    const d = Math.sqrt(d2);
    const fx = (dx / d) * f;
    const fy = (dy / d) * f;
    a.vx += fx;
    a.vy += fy;
    b.vx -= fx;
    b.vy -= fy;
  };

  if (nodes.length <= GRID_FROM) {
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) repel(nodes[i], nodes[j], i, j);
    }
  } else {
    // Big graphs: only nodes in the same or a neighbouring cell push each
    // other (far pairs add almost nothing), so the cost grows with n, not n².
    const cells = new Map<string, number[]>();
    const keyOf = (cx: number, cy: number): string => `${cx},${cy}`;
    nodes.forEach((n, i) => {
      const key = keyOf(Math.floor(n.x / GRID_CELL), Math.floor(n.y / GRID_CELL));
      const list = cells.get(key);
      if (list) list.push(i);
      else cells.set(key, [i]);
    });
    for (let i = 0; i < nodes.length; i++) {
      const cx = Math.floor(nodes[i].x / GRID_CELL);
      const cy = Math.floor(nodes[i].y / GRID_CELL);
      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          for (const j of cells.get(keyOf(cx + ox, cy + oy)) || []) {
            if (j > i) repel(nodes[i], nodes[j], i, j);
          }
        }
      }
    }
  }

  edges.forEach((e) => {
    const a = index.get(e.source);
    const b = index.get(e.target);
    if (!a || !b) return;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const d = Math.hypot(dx, dy) || 0.01;
    const f = (d - SPRING_LEN) * SPRING_K;
    const fx = (dx / d) * f;
    const fy = (dy / d) * f;
    a.vx += fx;
    a.vy += fy;
    b.vx -= fx;
    b.vy -= fy;
  });

  let moved = 0;
  nodes.forEach((n) => {
    const pullX = n.x * CENTER_K;
    const pullY = n.y * CENTER_K;
    n.vx = (n.vx - pullX) * DAMPING;
    n.vy = (n.vy - pullY) * DAMPING;
    if (n.isFixed) {
      n.vx = 0;
      n.vy = 0;
      return;
    }
    const speed = Math.hypot(n.vx, n.vy);
    if (speed > MAX_SPEED) {
      n.vx = (n.vx / speed) * MAX_SPEED;
      n.vy = (n.vy / speed) * MAX_SPEED;
    }
    n.x += n.vx;
    n.y += n.vy;
    moved += Math.abs(n.vx) + Math.abs(n.vy);
  });
  return moved;
};

/** Ids directly linked to `id` (for highlighting on hover). */
export const getNeighborIds = (graph: NotesGraph, id: string): Set<string> => {
  const out = new Set<string>([id]);
  graph.edges.forEach((e) => {
    if (e.source === id) out.add(e.target);
    if (e.target === id) out.add(e.source);
  });
  return out;
};
