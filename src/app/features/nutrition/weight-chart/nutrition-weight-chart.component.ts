/* eslint-disable no-mixed-operators -- fórmulas numéricas; o Prettier remove parênteses redundantes */
import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { WeightPoint } from '../nutrition-calc.util';

const W = 600;
const H = 200;
const PAD = { l: 40, r: 12, t: 12, b: 24 };

interface Dot {
  x: number;
  y: number;
  tip: string;
}

/** Gráfico de peso em SVG: pontos diários e linha da média de 7 dias. */
@Component({
  selector: 'nutrition-weight-chart',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (geometry(); as g) {
      <svg
        [attr.viewBox]="'0 0 ' + W + ' ' + H"
        role="img"
        [attr.aria-label]="ariaLabel()"
        preserveAspectRatio="xMidYMid meet"
      >
        @for (t of g.yTicks; track t.label) {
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
        <text
          class="axis"
          [attr.x]="PAD.l"
          [attr.y]="H - 6"
          text-anchor="start"
        >
          {{ g.startLabel }}
        </text>
        <text
          class="axis"
          [attr.x]="W - PAD.r"
          [attr.y]="H - 6"
          text-anchor="end"
        >
          {{ g.endLabel }}
        </text>
        @if (g.trendPath) {
          <path
            class="trend"
            [attr.d]="g.trendPath"
          />
        }
        @for (d of g.dots; track $index) {
          <circle
            class="dot"
            [attr.cx]="d.x"
            [attr.cy]="d.y"
            [attr.r]="$last ? 5 : 3.5"
            [class.last]="$last"
          >
            <title>{{ d.tip }}</title>
          </circle>
        }
      </svg>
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
        stroke-width: 1;
      }
      .axis {
        fill: var(--text-color-muted);
        font-size: var(--font-size-xs);
      }
      .trend {
        fill: none;
        stroke: var(--c-primary);
        stroke-width: 2.5;
        stroke-linejoin: round;
        stroke-linecap: round;
      }
      .dot {
        fill: var(--card-bg);
        stroke: var(--c-primary);
        stroke-width: 1.75;
      }
      .dot:hover {
        fill: var(--c-primary);
      }
      .dot.last {
        fill: var(--c-primary);
      }
    `,
  ],
})
export class NutritionWeightChartComponent {
  readonly points = input.required<readonly WeightPoint[]>();
  readonly unitLabel = input<string>('kg');

  readonly W = W;
  readonly H = H;
  readonly PAD = PAD;

  readonly ariaLabel = computed(() => {
    const p = this.points();
    return p.length
      ? `${p[0].weight} → ${p[p.length - 1].weight} ${this.unitLabel()}`
      : '';
  });

  readonly geometry = computed(() => {
    const pts = this.points();
    if (pts.length < 2) return null;
    const t0 = Date.parse(pts[0].date);
    const t1 = Date.parse(pts[pts.length - 1].date);
    const span = Math.max(1, t1 - t0);
    const vals = pts.flatMap((p) => [p.weight, p.trend]);
    const lo = Math.floor(Math.min(...vals) - 0.5);
    const hi = Math.ceil(Math.max(...vals) + 0.5);
    const x = (date: string): number =>
      PAD.l + ((Date.parse(date) - t0) / span) * (W - PAD.l - PAD.r);
    const y = (v: number): number =>
      PAD.t + (1 - (v - lo) / (hi - lo || 1)) * (H - PAD.t - PAD.b);
    const fmt = (d: string): string => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
    const dots: Dot[] = pts.map((p) => ({
      x: x(p.date),
      y: y(p.weight),
      tip: `${fmt(p.date)}: ${p.weight} ${this.unitLabel()}`,
    }));
    const trendPath = pts
      .map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)} ${y(p.trend).toFixed(1)}`)
      .join(' ');
    const mid = (lo + hi) / 2;
    const yTicks = [hi, mid, lo].map((v) => ({
      y: y(v),
      label: (Math.round(v * 10) / 10).toString(),
    }));
    return {
      dots,
      trendPath,
      yTicks,
      startLabel: fmt(pts[0].date),
      endLabel: fmt(pts[pts.length - 1].date),
    };
  });
}
