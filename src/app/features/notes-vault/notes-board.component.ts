import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  HostListener,
  inject,
  input,
  OnInit,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatTooltipModule } from '@angular/material/tooltip';
import { TranslatePipe } from '@ngx-translate/core';
import { nanoid } from 'nanoid';
import { T } from '../../t.const';
import { MatDialog } from '@angular/material/dialog';
import { DialogConfirmComponent } from '../../ui/dialog-confirm/dialog-confirm.component';
import { buildFolderColors } from './notes-graph.util';
import {
  autoLayoutFolder,
  emptyBoard,
  alignNodes,
  IMAGE_CARD_HEIGHT,
  IMAGE_CARD_WIDTH,
  isWebUrl,
  buildMinimap,
  moveGroup,
  removeNodes,
  Board,
  BoardNode,
  BoardSide,
  curveBetween,
  edgePath,
  freeSpot,
  half,
  NOTE_CARD_HEIGHT,
  NOTE_CARD_WIDTH,
  noteFilePath,
  nodeTitle,
  parseBoardResult,
  recoverInvalidBoard,
  pickSides,
  serializeBoard,
  setBoardTitle,
  sidePoint,
  TEXT_CARD_HEIGHT,
  TEXT_CARD_WIDTH,
  times,
} from './notes-board.util';
import { BoardHistory } from './notes-board-history.util';
import { boardPinch, BoardPinch, BoardPoint, pinchView } from './notes-board-pinch.util';
import { buildNoteRefIndex, resolveUniqueNoteId } from './notes-resolver.util';
import { getNoteTitle, normalizeTitle } from './notes-vault.util';

export interface BoardNoteRef {
  id: string;
  title: string;
  folder: string;
}

/** The overview shows up from this many cards. */
const MINIMAP_FROM = 8;

type Selection = { kind: 'node' | 'edge'; id: string } | null;

type Drag =
  | { kind: 'pan'; sx: number; sy: number; px: number; py: number }
  | {
      kind: 'node';
      id: string;
      sx: number;
      sy: number;
      nx: number;
      ny: number;
      /** Every selected card with its starting spot; they move together. */
      group: { id: string; nx: number; ny: number }[];
      moved: boolean;
    }
  | { kind: 'connect'; from: string; side: BoardSide; x: number; y: number };

const SIDES: BoardSide[] = ['top', 'right', 'bottom', 'left'];
const VIEW_MARGIN = 40;

/**
 * Luc: a "Quadro" — note cards placed by hand and joined by curved arrows,
 * like a node editor. The board lives in the note's content (JSON Canvas),
 * read once when the board opens; every change is sent back through
 * `changed` so the page saves it like typed text.
 */
@Component({
  selector: 'notes-board',
  templateUrl: './notes-board.component.html',
  styleUrl: './notes-board.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule, MatButtonModule, MatTooltipModule, TranslatePipe],
})
export class NotesBoardComponent implements OnInit {
  private _matDialog = inject(MatDialog);
  readonly T = T;
  readonly SIDES = SIDES;

  content = input.required<string>();
  notes = input<BoardNoteRef[]>([]);
  folders = input<string[]>([]);
  changed = output<string>();
  openNote = output<string>();
  remove = output<void>();

  private _viewport = viewChild.required<ElementRef<HTMLElement>>('viewport');
  private _textArea = viewChild<ElementRef<HTMLTextAreaElement>>('textArea');
  private _edgeInput = viewChild<ElementRef<HTMLInputElement>>('edgeInput');

  readonly board = signal<Board>({ nodes: [], edges: [] });
  readonly title = signal('');
  readonly zoom = signal(1);
  readonly pan = signal({ x: VIEW_MARGIN, y: VIEW_MARGIN });
  readonly selection = signal<Selection>(null);
  /** Cards picked together with Shift (or Ctrl/Cmd) + click; empty with a single pick. */
  readonly multi = signal<string[]>([]);
  readonly editingText = signal<string | null>(null);
  readonly editingEdge = signal<string | null>(null);
  readonly drag = signal<Drag | null>(null);
  private _content = '';
  private readonly _touchPoints = new Map<number, BoardPoint>();
  private _pinching = false;
  private _pinchStart: { gesture: BoardPinch; zoom: number; pan: BoardPoint } | null =
    null;
  /** The note holds a board block that cannot be read: nothing may overwrite it. */
  readonly invalid = signal(false);
  readonly invalidRaw = signal('');

  /** Names offered when adding a card: the title, or the folder path when titles repeat. */
  readonly noteTitles = computed(() => {
    const count = new Map<string, number>();
    for (const n of this.notes()) {
      const key = normalizeTitle(n.title);
      count.set(key, (count.get(key) || 0) + 1);
    }
    return this.notes()
      .filter((n) => n.title)
      .map((n) =>
        (count.get(normalizeTitle(n.title)) || 0) > 1
          ? noteFilePath(n.folder, n.title).replace(/\.md$/, '')
          : n.title,
      )
      .sort((x, y) => x.localeCompare(y, 'pt-BR', { numeric: true }));
  });

  private readonly _refIndex = computed(() => buildNoteRefIndex(this.notes()));
  private readonly _notesById = computed(
    () => new Map(this.notes().map((n) => [n.id, n])),
  );

  /** The note a card or a typed name points at; null when missing or ambiguous. */
  private _resolve(ref: string): BoardNoteRef | null {
    const id = resolveUniqueNoteId(this._refIndex(), ref);
    return id ? (this._notesById().get(id) ?? null) : null;
  }

  private readonly _colors = computed(() =>
    buildFolderColors(this.notes().map((n) => n.folder)),
  );

  readonly stageTransform = computed(() => {
    const p = this.pan();
    return `translate(${p.x}px, ${p.y}px) scale(${this.zoom()})`;
  });

  readonly drawNodes = computed(() => {
    const sel = this.selection();
    return this.board().nodes.map((n) => {
      const title = nodeTitle(n);
      const ref = n.type === 'file' ? this._resolve(n.file || title) : null;
      return {
        ...n,
        title,
        folder: ref?.folder ?? '',
        color: ref ? (this._colors().get(ref.folder) ?? null) : null,
        isMissing: n.type === 'file' && !ref,
        isSelected:
          (sel?.kind === 'node' && sel.id === n.id) || this.multi().includes(n.id),
      };
    });
  });

  readonly drawEdges = computed(() => {
    const nodes = new Map(this.board().nodes.map((n) => [n.id, n]));
    const sel = this.selection();
    return this.board().edges.flatMap((e) => {
      const a = nodes.get(e.fromNode);
      const b = nodes.get(e.toNode);
      if (!a || !b) return [];
      const auto = pickSides(a, b);
      const fromSide = e.fromSide ?? auto.fromSide;
      const toSide = e.toSide ?? auto.toSide;
      const p = sidePoint(a, fromSide);
      const q = sidePoint(b, toSide);
      return [
        {
          id: e.id,
          d: edgePath(a, b, fromSide, toSide),
          label: e.label ?? '',
          mx: (p.x + q.x) / 2,
          my: (p.y + q.y) / 2,
          isSelected: sel?.kind === 'edge' && sel.id === e.id,
        },
      ];
    });
  });

  readonly tempPath = computed(() => {
    const d = this.drag();
    if (d?.kind !== 'connect') return '';
    const from = this.board().nodes.find((n) => n.id === d.from);
    return from ? curveBetween(sidePoint(from, d.side), d.side, d, null) : '';
  });

  constructor() {
    // Put the cursor in a text card or arrow label as soon as it opens.
    effect(() => this._textArea()?.nativeElement.focus());
    effect(() => this._edgeInput()?.nativeElement.focus());
    // The note changed outside this board (another device, a moved folder).
    effect(() => {
      const content = this.content();
      untracked(() => {
        if (this._isReady && content !== this._content) this._load(content);
      });
    });
  }

  ngOnInit(): void {
    this._load(this.content());
    this._isReady = true;
    this._fitTopLeft();
  }

  private _isReady = false;

  private _load(content: string): void {
    this._content = content;
    this.title.set(getNoteTitle(content));
    const parsed = parseBoardResult(content);
    this.invalid.set(parsed.status === 'invalid');
    this.invalidRaw.set(parsed.status === 'invalid' ? parsed.raw : '');
    // Only the title or folder changed: keep the undo steps and what is selected.
    if (JSON.stringify(parsed.board) === JSON.stringify(this._committed)) return;
    // Undoing past this point would erase what came from outside.
    this._history.clear();
    this._syncHistory();
    this.drag.set(null);
    this.selection.set(null);
    this.multi.set([]);
    this._committed = parsed.board;
    this.board.set(parsed.board);
  }

  // --- Changes -------------------------------------------------------------

  private readonly _history = new BoardHistory();
  /** The board as last saved: the "before" of the next change. */
  private _committed: Board = emptyBoard();
  readonly canUndo = signal(false);
  readonly canRedo = signal(false);

  private _syncHistory(): void {
    this.canUndo.set(this._history.canUndo);
    this.canRedo.set(this._history.canRedo);
  }

  undo(): void {
    this._step(this._history.undo(this._committed));
  }

  redo(): void {
    this._step(this._history.redo(this._committed));
  }

  private _step(board: Board | null): void {
    if (!board || this.invalid()) return;
    this.selection.set(null);
    this.multi.set([]);
    this._committed = board;
    this.board.set(board);
    this._content = serializeBoard(this._content, board);
    this.changed.emit(this._content);
    this._syncHistory();
  }

  private _commit(board: Board): void {
    if (this.invalid()) return;
    if (board !== this._committed) {
      this._history.record(this._committed);
      this._committed = board;
      this._syncHistory();
    }
    this.board.set(board);
    this._content = serializeBoard(this._content, board);
    this.changed.emit(this._content);
  }

  /** Starts an empty board; the unreadable text stays in the note as a copy. */
  startNewKeepingCopy(): void {
    this._content = recoverInvalidBoard(this._content);
    this.invalid.set(false);
    this.invalidRaw.set('');
    this.board.set(parseBoardResult(this._content).board);
    this.changed.emit(this._content);
  }

  rename(title: string): void {
    const t = title.trim();
    if (!t || t === this.title()) return;
    this.title.set(t);
    this._content = setBoardTitle(this._content, t);
    this.changed.emit(this._content);
  }

  addNote(title: string): boolean {
    const ref = this._resolve(title);
    if (!ref) return false;
    const c = this._viewCenter();
    const spot = freeSpot(
      this.board().nodes,
      Math.round(c.x - half(NOTE_CARD_WIDTH)),
      Math.round(c.y - half(NOTE_CARD_HEIGHT)),
    );
    this._addNode({
      id: nanoid(10),
      type: 'file',
      file: noteFilePath(ref.folder, ref.title),
      x: spot.x,
      y: spot.y,
      width: NOTE_CARD_WIDTH,
      height: NOTE_CARD_HEIGHT,
    });
    return true;
  }

  addText(at?: { x: number; y: number }): void {
    const c = at ?? this._viewCenter();
    const id = nanoid(10);
    const spot = freeSpot(
      this.board().nodes,
      Math.round(c.x - half(TEXT_CARD_WIDTH)),
      Math.round(c.y - half(TEXT_CARD_HEIGHT)),
    );
    this._addNode({
      id,
      type: 'text',
      text: '',
      x: spot.x,
      y: spot.y,
      width: TEXT_CARD_WIDTH,
      height: TEXT_CARD_HEIGHT,
    });
    this.editingText.set(id);
  }

  /** Adds a card that shows the image at a web address; false when it is not one. */
  addImage(url: string): boolean {
    const clean = url.trim();
    if (!isWebUrl(clean)) return false;
    const c = this._viewCenter();
    const spot = freeSpot(
      this.board().nodes,
      Math.round(c.x - half(IMAGE_CARD_WIDTH)),
      Math.round(c.y - half(IMAGE_CARD_HEIGHT)),
    );
    this._addNode({
      id: nanoid(10),
      type: 'link',
      url: clean,
      x: spot.x,
      y: spot.y,
      width: IMAGE_CARD_WIDTH,
      height: IMAGE_CARD_HEIGHT,
    });
    return true;
  }

  private _addNode(node: BoardNode): void {
    const b = this.board();
    this._commit({ ...b, nodes: [...b.nodes, node] });
    this.selection.set({ kind: 'node', id: node.id });
  }

  setText(id: string, text: string): void {
    this.editingText.set(null);
    const b = this.board();
    const node = b.nodes.find((n) => n.id === id);
    if (!node || node.text === text) return;
    this._commit({ ...b, nodes: b.nodes.map((n) => (n.id === id ? { ...n, text } : n)) });
  }

  setEdgeLabel(id: string, label: string): void {
    this.editingEdge.set(null);
    const b = this.board();
    const clean = label.trim();
    this._commit({
      ...b,
      edges: b.edges.map((e) => {
        if (e.id !== id) return e;
        const next = { ...e };
        delete next.label;
        if (clean) next.label = clean;
        return next;
      }),
    });
  }

  deleteSelection(): void {
    const picked = this.multi();
    if (picked.length > 1) {
      const b = this.board();
      const gone = new Set(picked);
      this.selection.set(null);
      this.multi.set([]);
      this._commit(removeNodes(b, gone));
      return;
    }
    const sel = this.selection();
    if (!sel) return;
    const b = this.board();
    this.selection.set(null);
    this.multi.set([]);
    if (sel.kind === 'edge') {
      this._commit({ ...b, edges: b.edges.filter((e) => e.id !== sel.id) });
    } else {
      this._commit({
        ...b,
        nodes: b.nodes.filter((n) => n.id !== sel.id),
        edges: b.edges.filter((e) => e.fromNode !== sel.id && e.toNode !== sel.id),
      });
    }
  }

  autoLayout(folder: string): void {
    if (!folder) return;
    if (!this.board().nodes.length) {
      this._doAutoLayout(folder);
      return;
    }
    this._matDialog
      .open(DialogConfirmComponent, {
        restoreFocus: true,
        data: { message: T.NOTES_VAULT.BOARD_CONFIRM_AUTO },
      })
      .afterClosed()
      .subscribe((ok: boolean) => {
        if (ok) this._doAutoLayout(folder);
      });
  }

  private _doAutoLayout(folder: string): void {
    this.selection.set(null);
    this._commit({ ...this.board(), ...autoLayoutFolder(this.notes(), folder) });
    this._fitTopLeft();
  }

  // --- View ----------------------------------------------------------------

  private _fitTopLeft(): void {
    const nodes = this.board().nodes;
    this.zoom.set(1);
    if (!nodes.length) {
      this.pan.set({ x: VIEW_MARGIN, y: VIEW_MARGIN });
      return;
    }
    const minX = Math.min(...nodes.map((n) => n.x));
    const minY = Math.min(...nodes.map((n) => n.y));
    this.pan.set({ x: VIEW_MARGIN - minX, y: VIEW_MARGIN - minY });
  }

  /** Lines up the picked cards (left edges or top edges). */
  align(edge: 'left' | 'top'): void {
    const picked = new Set(this.multi());
    if (picked.size < 2) return;
    const b = this.board();
    this._commit({ ...b, nodes: alignNodes(b.nodes, picked, edge) });
  }

  /** A small overview, only for boards with many cards. */
  readonly minimap = computed(() =>
    this.board().nodes.length >= MINIMAP_FROM
      ? buildMinimap(this.board().nodes, 160, 110)
      : null,
  );

  /** Click on the overview: bring that spot of the board to the middle of the view. */
  goToMinimap(ev: MouseEvent): void {
    const m = this.minimap();
    if (!m) return;
    ev.stopPropagation();
    const box = (ev.currentTarget as Element).getBoundingClientRect();
    const at = m.toBoard(ev.clientX - box.left, ev.clientY - box.top);
    const r = this._viewport().nativeElement.getBoundingClientRect();
    const z = this.zoom();
    this.pan.set({
      x: half(r.width) - times(at.x, z),
      y: half(r.height) - times(at.y, z),
    });
  }

  resetView(): void {
    this._fitTopLeft();
  }

  private _toBoard(clientX: number, clientY: number): { x: number; y: number } {
    const r = this._viewport().nativeElement.getBoundingClientRect();
    const p = this.pan();
    const z = this.zoom();
    return { x: (clientX - r.left - p.x) / z, y: (clientY - r.top - p.y) / z };
  }

  private _viewCenter(): { x: number; y: number } {
    const r = this._viewport().nativeElement.getBoundingClientRect();
    return this._toBoard(r.left + half(r.width), r.top + half(r.height));
  }

  onWheel(ev: WheelEvent): void {
    ev.preventDefault();
    const z = this.zoom();
    const nz = Math.min(2.5, Math.max(0.15, z * (ev.deltaY < 0 ? 1.12 : 1 / 1.12)));
    const r = this._viewport().nativeElement.getBoundingClientRect();
    const cx = ev.clientX - r.left;
    const cy = ev.clientY - r.top;
    const p = this.pan();
    this.pan.set({ x: cx - times(cx - p.x, nz / z), y: cy - times(cy - p.y, nz / z) });
    this.zoom.set(nz);
  }

  // --- Pointer -------------------------------------------------------------

  /** Only touches that began on the board participate in its gesture. */
  private _touchDown(ev: PointerEvent): boolean {
    if (ev.pointerType !== 'touch') return this._pinching;
    if (!this._touchPoints.size && !ev.isPrimary) return true;
    this._touchPoints.set(ev.pointerId, this._localPoint(ev));
    if (this._touchPoints.size >= 2 && !this._pinchStart) {
      this._cancelDrag();
      this._pinching = true;
      this._rebasePinch();
    }
    return this._pinching;
  }

  private _localPoint(ev: PointerEvent): BoardPoint {
    const r = this._viewport().nativeElement.getBoundingClientRect();
    return { x: ev.clientX - r.left, y: ev.clientY - r.top };
  }

  private _gesture(): BoardPinch | null {
    const [a, b] = this._touchPoints.values();
    return a && b ? boardPinch(a, b) : null;
  }

  private _rebasePinch(): void {
    const gesture = this._gesture();
    this._pinchStart = gesture ? { gesture, zoom: this.zoom(), pan: this.pan() } : null;
  }

  /** A pinch never saves a partially dragged card or creates a connection. */
  private _cancelDrag(): void {
    const d = this.drag();
    if (d?.kind === 'node' && d.moved) this.board.set(this._committed);
    this.drag.set(null);
  }

  private _endTouch(ev: PointerEvent): boolean {
    if (!this._touchPoints.delete(ev.pointerId)) return true;
    if (!this._pinching) return false;
    this._rebasePinch();
    // The last finger must lift before a fresh single-finger drag can begin.
    if (!this._touchPoints.size) this._pinching = false;
    return true;
  }

  onBackgroundDown(ev: PointerEvent): void {
    if (ev.button !== 0 || this._touchDown(ev)) return;
    this.selection.set(null);
    this.multi.set([]);
    const p = this.pan();
    this.drag.set({ kind: 'pan', sx: ev.clientX, sy: ev.clientY, px: p.x, py: p.y });
  }

  onBackgroundDblClick(ev: MouseEvent): void {
    if ((ev.target as HTMLElement).closest('.card, .edge-hit, input, textarea')) return;
    this.addText(this._toBoard(ev.clientX, ev.clientY));
  }

  private _single(): string[] {
    const sel = this.selection();
    return sel?.kind === 'node' ? [sel.id] : [];
  }

  onCardDown(ev: PointerEvent, id: string): void {
    ev.stopPropagation();
    if (ev.button !== 0 || this.editingText() === id || this._touchDown(ev)) return;
    const node = this.board().nodes.find((n) => n.id === id);
    if (!node) return;
    if (ev.shiftKey || ev.ctrlKey || ev.metaKey) {
      // Add or remove this card from the group; no drag starts.
      const current = new Set(this.multi().length ? this.multi() : this._single());
      if (!current.delete(id)) current.add(id);
      this.multi.set([...current]);
      this.selection.set(
        current.size === 1 ? { kind: 'node', id: [...current][0] } : null,
      );
      return;
    }
    const inGroup = this.multi().length > 1 && this.multi().includes(id);
    if (!inGroup) {
      this.multi.set([]);
      this.selection.set({ kind: 'node', id });
    }
    const movingIds = inGroup ? this.multi() : [id];
    this.drag.set({
      kind: 'node',
      id,
      sx: ev.clientX,
      sy: ev.clientY,
      nx: node.x,
      ny: node.y,
      group: this.board()
        .nodes.filter((n) => movingIds.includes(n.id))
        .map((n) => ({ id: n.id, nx: n.x, ny: n.y })),
      moved: false,
    });
  }

  onCardDblClick(
    ev: MouseEvent,
    node: { id: string; type: string; title: string; file?: string },
  ): void {
    ev.stopPropagation();
    if (node.type === 'text') {
      this.editingText.set(node.id);
      return;
    }
    const ref = this._resolve(node.file || node.title);
    if (ref) this.openNote.emit(ref.id);
  }

  onHandleDown(ev: PointerEvent, id: string, side: BoardSide): void {
    ev.stopPropagation();
    if (ev.button !== 0 || this._touchDown(ev)) return;
    const at = this._toBoard(ev.clientX, ev.clientY);
    this.drag.set({ kind: 'connect', from: id, side, x: at.x, y: at.y });
  }

  onEdgeDown(ev: PointerEvent, id: string): void {
    ev.stopPropagation();
    if (ev.button !== 0 || this._touchDown(ev)) return;
    this.selection.set({ kind: 'edge', id });
  }

  onEdgeDblClick(ev: MouseEvent, id: string): void {
    ev.stopPropagation();
    this.editingEdge.set(id);
  }

  @HostListener('window:pointermove', ['$event'])
  onPointerMove(ev: PointerEvent): void {
    if (ev.pointerType === 'touch') {
      if (!this._touchPoints.has(ev.pointerId)) return;
      this._touchPoints.set(ev.pointerId, this._localPoint(ev));
      if (this._pinching) {
        const gesture = this._gesture();
        const start = this._pinchStart;
        if (gesture && start) {
          const view = pinchView(start.gesture, gesture, start.zoom, start.pan);
          this.zoom.set(view.zoom);
          this.pan.set(view.pan);
        }
        return;
      }
    } else if (this._pinching) {
      return;
    }
    const d = this.drag();
    if (!d) return;
    if (d.kind === 'pan') {
      this.pan.set({ x: d.px + ev.clientX - d.sx, y: d.py + ev.clientY - d.sy });
    } else if (d.kind === 'node') {
      const z = this.zoom();
      const dx = Math.round(times(ev.clientX - d.sx, 1 / z));
      const dy = Math.round(times(ev.clientY - d.sy, 1 / z));
      this.drag.set({ ...d, moved: true });
      this.board.update((b) => ({ ...b, nodes: moveGroup(b.nodes, d.group, dx, dy) }));
    } else {
      const at = this._toBoard(ev.clientX, ev.clientY);
      this.drag.set({ ...d, x: at.x, y: at.y });
    }
  }

  @HostListener('window:pointerup', ['$event'])
  onPointerUp(ev: PointerEvent): void {
    if (ev.pointerType === 'touch' ? this._endTouch(ev) : this._pinching) return;
    const d = this.drag();
    this.drag.set(null);
    if (!d) return;
    if (d.kind === 'node' && d.moved) {
      this._commit(this.board());
    } else if (d.kind === 'connect') {
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      const toId = el?.closest('[data-node-id]')?.getAttribute('data-node-id');
      this._connect(d.from, d.side, toId ?? null);
    }
  }

  @HostListener('window:pointercancel', ['$event'])
  onPointerCancel(ev: PointerEvent): void {
    if (ev.pointerType === 'touch' ? this._endTouch(ev) : this._pinching) return;
    this._cancelDrag();
  }

  @HostListener('window:blur')
  onWindowBlur(): void {
    this._touchPoints.clear();
    this._pinching = false;
    this._pinchStart = null;
    this._cancelDrag();
  }

  private _connect(fromId: string, fromSide: BoardSide, toId: string | null): void {
    if (!toId || toId === fromId) return;
    const b = this.board();
    const a = b.nodes.find((n) => n.id === fromId);
    const t = b.nodes.find((n) => n.id === toId);
    if (!a || !t) return;
    if (b.edges.some((e) => e.fromNode === fromId && e.toNode === toId)) return;
    const { toSide } = pickSides(a, t);
    const edge = { id: nanoid(10), fromNode: fromId, toNode: toId, fromSide, toSide };
    this._commit({ ...b, edges: [...b.edges, edge] });
    this.selection.set({ kind: 'edge', id: edge.id });
  }

  @HostListener('document:keydown', ['$event'])
  onKeydown(ev: KeyboardEvent): void {
    const target = ev.target as HTMLElement | null;
    if (target?.closest('input, textarea, [contenteditable="true"]')) return;
    const key = ev.key.toLowerCase();
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && (key === 'z' || key === 'y')) {
      ev.preventDefault();
      if (key === 'y' || ev.shiftKey) this.redo();
      else this.undo();
      return;
    }
    if (ev.key !== 'Delete' && ev.key !== 'Backspace') return;
    if (!this.selection() && this.multi().length < 2) return;
    ev.preventDefault();
    this.deleteSelection();
  }
}
