import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  input,
  NgZone,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import {
  buildFolderColors,
  buildNotesGraph,
  getNeighborIds,
  isGraphLabelShown,
  GraphNode,
  NotesGraph,
  stepNotesGraph,
} from './notes-graph.util';

const MAX_TICKS = 500;
const SETTLED = 0.05;
const CLICK_SLOP_PX = 4;

interface DrawEdge {
  key: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  isLit: boolean;
}

interface DrawNode {
  id: string;
  title: string;
  x: number;
  y: number;
  r: number;
  /** Folder color; null keeps the neutral style. */
  color: string | null;
  isLabelShown: boolean;
  isLit: boolean;
  isSelected: boolean;
}

@Component({
  selector: 'notes-graph',
  templateUrl: './notes-graph.component.html',
  styleUrl: './notes-graph.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class NotesGraphComponent {
  private _zone = inject(NgZone);

  notes = input.required<{ id: string; content: string }[]>();
  /** Folders that fix the colours (so a filtered graph keeps the legend's colours). */
  colorFolders = input<string[] | null>(null);
  selectedId = input<string | null>(null);
  openNote = output<string>();

  private _svg = viewChild.required<ElementRef<SVGSVGElement>>('svg');

  private _graph: NotesGraph = { nodes: [], edges: [] };
  private _folderColors = new Map<string, string>();
  private _frame = signal(0);
  private _raf: number | null = null;
  private _ticks = 0;

  hoverId = signal<string | null>(null);
  zoom = signal(1);
  pan = signal({ x: 0, y: 0 });

  private _drag: {
    node: GraphNode | null;
    startX: number;
    startY: number;
    panX: number;
    panY: number;
    moved: boolean;
  } | null = null;

  /** Fits all notes in view (frozen while dragging so the view doesn't jump). */
  private _fit = { cx: 0, cy: 0, w: 800, h: 600 };

  viewBox = computed(() => {
    this._frame();
    const z = this.zoom();
    const p = this.pan();
    if (!this._drag && this._graph.nodes.length) {
      const xs = this._graph.nodes.map((n) => n.x);
      const ys = this._graph.nodes.map((n) => n.y);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      const pad2 = 120;
      const w = Math.max(600, maxX - minX + pad2);
      const h = Math.max(420, maxY - minY + pad2);
      this._fit = { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, w, h };
    }
    const w = this._fit.w / z;
    const h = this._fit.h / z;
    const halfW = w / 2;
    const halfH = h / 2;
    const x = this._fit.cx + p.x - halfW;
    const y = this._fit.cy + p.y - halfH;
    return `${x} ${y} ${w} ${h}`;
  });

  private _lit = computed<Set<string> | null>(() => {
    this._frame();
    const id = this.hoverId() || this.selectedId();
    return id ? getNeighborIds(this._graph, id) : null;
  });

  edges = computed<DrawEdge[]>(() => {
    this._frame();
    const lit = this._lit();
    const focus = this.hoverId() || this.selectedId();
    const pos = new Map(this._graph.nodes.map((n) => [n.id, n]));
    return this._graph.edges.map((e) => {
      const a = pos.get(e.source)!;
      const b = pos.get(e.target)!;
      return {
        key: e.source + '|' + e.target,
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
        isLit: !!lit && (e.source === focus || e.target === focus),
      };
    });
  });

  nodes = computed<DrawNode[]>(() => {
    this._frame();
    const lit = this._lit();
    const sel = this.selectedId();
    const hover = this.hoverId();
    const count = this._graph.nodes.length;
    return this._graph.nodes.map((n) => ({
      id: n.id,
      title: n.title,
      x: n.x,
      y: n.y,
      r: 5 + Math.min(10, Math.sqrt(n.degree) * 3),
      color: this._folderColors.get(n.folder) ?? null,
      isLabelShown: isGraphLabelShown(n.degree, count, n.id === hover || n.id === sel),
      isLit: !lit || lit.has(n.id),
      isSelected: n.id === sel,
    }));
  });

  isDimming = computed(() => !!this._lit());

  constructor() {
    effect(() => {
      const notes = this.notes();
      const colorFolders = this.colorFolders();
      untracked(() => {
        const prev = new Map(this._graph.nodes.map((n) => [n.id, { x: n.x, y: n.y }]));
        this._graph = buildNotesGraph(notes, prev);
        this._folderColors = buildFolderColors(
          colorFolders ?? this._graph.nodes.map((n) => n.folder),
        );
        this._restart();
      });
    });
    inject(DestroyRef).onDestroy(() => this._stop());
  }

  onWheel(ev: WheelEvent): void {
    ev.preventDefault();
    const factor = ev.deltaY < 0 ? 1.15 : 1 / 1.15;
    this.zoom.update((z) => Math.min(4, Math.max(0.2, z * factor)));
  }

  resetView(): void {
    this.zoom.set(1);
    this.pan.set({ x: 0, y: 0 });
  }

  onPointerDown(ev: PointerEvent, nodeId: string | null): void {
    ev.stopPropagation();
    const node = nodeId ? this._graph.nodes.find((n) => n.id === nodeId) || null : null;
    const p = this.pan();
    this._drag = {
      node,
      startX: ev.clientX,
      startY: ev.clientY,
      panX: p.x,
      panY: p.y,
      moved: false,
    };
    this._svg().nativeElement.setPointerCapture(ev.pointerId);
  }

  onPointerMove(ev: PointerEvent): void {
    const d = this._drag;
    if (!d) return;
    const dxPx = ev.clientX - d.startX;
    const dyPx = ev.clientY - d.startY;
    if (!d.moved && Math.hypot(dxPx, dyPx) < CLICK_SLOP_PX) return;
    d.moved = true;
    if (d.node) {
      const pt = this._toGraph(ev.clientX, ev.clientY);
      d.node.isFixed = true;
      d.node.x = pt.x;
      d.node.y = pt.y;
      this._restart();
    } else {
      const scale = this._pxToGraph();
      const offX = dxPx * scale;
      const offY = dyPx * scale;
      this.pan.set({ x: d.panX - offX, y: d.panY - offY });
    }
  }

  /** Teclado: Enter ou Espaço abre a nota focada. */
  onNodeKey(ev: Event, id: string): void {
    ev.preventDefault();
    this.openNote.emit(id);
  }

  onPointerUp(ev: PointerEvent): void {
    const d = this._drag;
    this._drag = null;
    const svg = this._svg().nativeElement;
    if (svg.hasPointerCapture(ev.pointerId)) svg.releasePointerCapture(ev.pointerId);
    if (!d) return;
    if (d.node) {
      d.node.isFixed = false;
      if (!d.moved) this.openNote.emit(d.node.id);
    }
  }

  private _pxToGraph(): number {
    const rect = this._svg().nativeElement.getBoundingClientRect();
    const w = this._fit.w / this.zoom();
    const h = this._fit.h / this.zoom();
    // preserveAspectRatio "meet": the larger ratio wins
    return Math.max(w / (rect.width || 1), h / (rect.height || 1));
  }

  private _toGraph(clientX: number, clientY: number): { x: number; y: number } {
    const svg = this._svg().nativeElement;
    const ctm = svg.getScreenCTM();
    if (!ctm) return { x: 0, y: 0 };
    const pt = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return { x: pt.x, y: pt.y };
  }

  private _restart(): void {
    this._ticks = 0;
    if (this._raf !== null) return;
    this._zone.runOutsideAngular(() => {
      const loop = (): void => {
        const moved = stepNotesGraph(this._graph);
        this._ticks++;
        this._frame.update((f) => f + 1);
        const perNode = moved / Math.max(1, this._graph.nodes.length);
        if (this._ticks < MAX_TICKS && (perNode > SETTLED || this._drag?.node)) {
          this._raf = requestAnimationFrame(loop);
        } else {
          this._raf = null;
        }
      };
      this._raf = requestAnimationFrame(loop);
    });
  }

  private _stop(): void {
    if (this._raf !== null) cancelAnimationFrame(this._raf);
    this._raf = null;
  }
}
