/* eslint-disable no-mixed-operators -- geometria do gráfico; o Prettier remove parênteses redundantes */
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

export interface ChartSeries {
  name: string;
  /** Cor CSS, de preferência uma variável do tema. */
  color: string;
  values: ReadonlyArray<number | null>;
  dashed?: boolean;
  dots?: boolean;
}

export interface ChartRefLine {
  value: number;
  label: string;
  color: string;
}

const W = 640;
const PAD = { l: 44, r: 12, t: 10, b: 26 };

const niceStep = (range: number, ticks: number): number => {
  const raw = range / ticks;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  const n = raw / mag;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 5 ? 5 : 10) * mag;
};

/**
 * Gráfico SVG leve e sem dependências: barras empilhadas + linhas + linhas de
 * referência. Cores vêm das variáveis do tema, então segue todos os temas.
 */
@Component({
  selector: 'stats-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let g = geo();
    <svg
      [attr.viewBox]="'0 0 ' + W + ' ' + height()"
      role="img"
      [attr.aria-label]="ariaLabel()"
    >
      @for (t of g.ticks; track t.v) {
        <line
          class="grid"
          [attr.x1]="PAD.l"
          [attr.x2]="W - PAD.r"
          [attr.y1]="t.y"
          [attr.y2]="t.y"
        />
        <text
          class="axis"
          [attr.x]="PAD.l - 6"
          [attr.y]="t.y"
          text-anchor="end"
          dominant-baseline="middle"
        >
          {{ t.label }}
        </text>
      }
      @for (x of g.xLabels; track x.i) {
        <text
          class="axis"
          [attr.x]="x.x"
          [attr.y]="height() - 8"
          text-anchor="middle"
        >
          {{ x.label }}
        </text>
      }
      @for (b of g.bars; track $index) {
        <rect
          [attr.x]="b.x"
          [attr.y]="b.y"
          [attr.width]="b.w"
          [attr.height]="b.h"
          [style.fill]="b.color"
          rx="2"
        >
          <title>{{ b.title }}</title>
        </rect>
      }
      @for (r of g.refs; track r.label) {
        <line
          class="ref"
          [attr.x1]="PAD.l"
          [attr.x2]="W - PAD.r"
          [attr.y1]="r.y"
          [attr.y2]="r.y"
          [style.stroke]="r.color"
        />
        <text
          class="axis ref-label"
          [attr.x]="W - PAD.r"
          [attr.y]="r.y - 4"
          text-anchor="end"
          [style.fill]="r.color"
        >
          {{ r.label }}
        </text>
      }
      @for (l of g.lines; track l.name) {
        <path
          class="line"
          [attr.d]="l.d"
          [style.stroke]="l.color"
          [class.dashed]="l.dashed"
        />
        @for (p of l.dots; track $index) {
          <circle
            class="dot"
            [attr.cx]="p.x"
            [attr.cy]="p.y"
            r="3"
            [style.stroke]="l.color"
          >
            <title>{{ p.title }}</title>
          </circle>
        }
      }
    </svg>
    @if (showLegend()) {
      <div class="legend">
        @for (s of legend(); track s.name) {
          <span class="item"
            ><i
              [style.background]="s.color"
              [class.dashed]="s.dashed"
            ></i
            >{{ s.name }}</span
          >
        }
      </div>
    }
  `,
  styles: [
    `
      :host {
        display: block;
      }
      svg {
        width: 100%;
        height: auto;
        display: block;
      }
      .grid {
        stroke: var(--divider-color);
      }
      .axis {
        fill: var(--text-color-muted);
        font-size: var(--font-size-xs);
      }
      .ref {
        stroke-width: 1.5;
        stroke-dasharray: 5 4;
      }
      .line {
        fill: none;
        stroke-width: 2.5;
        stroke-linejoin: round;
        stroke-linecap: round;
      }
      .line.dashed {
        stroke-dasharray: 6 5;
        stroke-width: 2;
      }
      .dot {
        fill: var(--card-bg);
        stroke-width: 1.5;
      }
      .legend {
        display: flex;
        flex-wrap: wrap;
        gap: var(--s-half) var(--s2);
        margin-top: var(--s-half);
        font-size: var(--font-size-sm);
        color: var(--text-color-muted);
      }
      .item {
        display: inline-flex;
        align-items: center;
        gap: var(--s-half);
      }
      .item i {
        display: inline-block;
        width: 12px;
        height: 12px;
        border-radius: var(--radius-xs);
      }
      .item i.dashed {
        height: 3px;
      }
    `,
  ],
})
export class StatsChartComponent {
  readonly labels = input.required<readonly string[]>();
  readonly bars = input<readonly ChartSeries[]>([]);
  readonly lines = input<readonly ChartSeries[]>([]);
  readonly refLines = input<readonly ChartRefLine[]>([]);
  readonly unit = input<string>('');
  readonly height = input<number>(220);
  readonly fromZero = input<boolean>(true);
  readonly showLegend = input<boolean>(true);

  readonly W = W;
  readonly PAD = PAD;

  readonly legend = computed(() => [...this.bars(), ...this.lines()]);
  readonly ariaLabel = computed(() =>
    this.legend()
      .map((s) => s.name)
      .join(', '),
  );

  readonly geo = computed(() => {
    const labels = this.labels();
    const n = Math.max(1, labels.length);
    const H = this.height();
    const bars = this.bars();
    const lines = this.lines();
    const unit = this.unit();

    const stackTotals = labels.map((_, i) =>
      bars.reduce((s, b) => s + Math.max(0, b.values[i] ?? 0), 0),
    );
    const vals = [
      ...(bars.length ? stackTotals : []),
      ...lines.flatMap((l) => l.values.filter((v): v is number => v !== null)),
      ...this.refLines().map((r) => r.value),
    ];
    let lo = this.fromZero() || bars.length ? 0 : Math.min(...vals);
    const dotR = n > 45 ? 1.8 : 3;
    let hi = vals.length ? Math.max(...vals) : 1;
    if (!this.fromZero() && !bars.length) {
      const pad = Math.max(0.5, (hi - lo) * 0.1);
      lo -= pad;
      hi += pad;
    }
    if (hi <= lo) hi = lo + 1;
    const step = niceStep(hi - lo, 4);
    lo = Math.floor(lo / step) * step;
    hi = Math.ceil(hi / step) * step;

    const plotW = W - PAD.l - PAD.r;
    const plotH = H - PAD.t - PAD.b;
    const slot = plotW / n;
    const cx = (i: number): number => PAD.l + slot * (i + 0.5);
    const y = (v: number): number => PAD.t + (1 - (v - lo) / (hi - lo)) * plotH;
    const fmt = (v: number): string =>
      Math.abs(v) >= 1000 ? `${Math.round(v / 100) / 10}k` : `${Math.round(v * 10) / 10}`;

    const ticks: { v: number; y: number; label: string }[] = [];
    for (let v = lo; v <= hi + step / 2; v += step) {
      ticks.push({ v, y: y(v), label: fmt(v) });
    }

    const bw = Math.max(2, Math.min(28, slot * 0.7));
    const outBars: {
      x: number;
      y: number;
      w: number;
      h: number;
      color: string;
      title: string;
    }[] = [];
    labels.forEach((label, i) => {
      let base = 0;
      for (const b of bars) {
        const v = Math.max(0, b.values[i] ?? 0);
        if (!v) continue;
        const top = y(base + v);
        outBars.push({
          x: cx(i) - bw / 2,
          y: top,
          w: bw,
          h: y(base) - top,
          color: b.color,
          title: `${label} · ${b.name}: ${fmt(v)} ${unit}`.trim(),
        });
        base += v;
      }
    });

    const outLines = lines.map((l) => {
      let d = '';
      let pen = false;
      const dots: { x: number; y: number; title: string }[] = [];
      l.values.forEach((v, i) => {
        if (v === null) {
          pen = false;
          return;
        }
        d += `${pen ? 'L' : 'M'}${cx(i).toFixed(1)} ${y(v).toFixed(1)} `;
        pen = true;
        if (l.dots) {
          dots.push({
            x: cx(i),
            y: y(v),
            title: `${labels[i]} · ${l.name}: ${fmt(v)} ${unit}`.trim(),
          });
        }
      });
      return { name: l.name, color: l.color, dashed: !!l.dashed, d, dots, r: dotR };
    });

    const every = Math.max(1, Math.ceil(n / 8));
    const xLabels = labels
      .map((label, i) => ({ i, x: cx(i), label }))
      .filter((x) => x.i % every === 0 || x.i === n - 1)
      .filter((x, k, arr) => k === arr.length - 1 || arr[k + 1].i - x.i >= every * 0.6);

    const refs = this.refLines().map((r) => ({ ...r, y: y(r.value) }));
    return { ticks, bars: outBars, lines: outLines, xLabels, refs };
  });
}
