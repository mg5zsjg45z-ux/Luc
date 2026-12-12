import { ChangeDetectionStrategy, Component, computed, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { formatBRL, parseMoneyToCents } from './finance-calc.util';
import { requiredMonthly, simulateInvestment } from './finance-invest.util';

/** Simulador de investimentos: nada é salvo, só calcula na tela. */
@Component({
  selector: 'finance-invest',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatIconModule],
  template: `
    <div class="card">
      <button
        mat-button
        (click)="open.set(!open())"
      >
        Simulador de investimentos
        <mat-icon>{{ open() ? 'expand_less' : 'expand_more' }}</mat-icon>
      </button>
      @if (open()) {
        <div class="row fields">
          <label
            >Valor inicial
            <input
              class="num"
              placeholder="R$ 0"
              [value]="initialRaw()"
              (input)="initialRaw.set($any($event.target).value)"
          /></label>
          <label
            >Aporte mensal
            <input
              class="num"
              placeholder="R$ 500"
              [value]="monthlyRaw()"
              (input)="monthlyRaw.set($any($event.target).value)"
          /></label>
          <label
            >Taxa % ao ano
            <input
              class="num"
              [value]="rateRaw()"
              (input)="rateRaw.set($any($event.target).value)"
          /></label>
          <label
            >Anos
            <input
              class="num"
              [value]="yearsRaw()"
              (input)="yearsRaw.set($any($event.target).value)"
          /></label>
          <label
            >Inflação % ao ano
            <input
              class="num"
              [value]="inflationRaw()"
              (input)="inflationRaw.set($any($event.target).value)"
          /></label>
        </div>
        @if (result(); as r) {
          <div class="row">
            <span>Total investido</span><strong>{{ brl(r.investedCents) }}</strong>
          </div>
          <div class="row">
            <span>Rendimento</span><strong>{{ brl(r.earningsCents) }}</strong>
          </div>
          <div class="row">
            <span>Valor final</span><strong>{{ brl(r.finalCents) }}</strong>
          </div>
          @if (hasInflation()) {
            <div class="row">
              <span>Valor final em poder de compra de hoje</span
              ><strong>{{ brl(r.realFinalCents) }}</strong>
            </div>
          }
          <svg
            viewBox="0 0 300 70"
            width="100%"
            height="70"
            role="img"
            aria-label="Evolução do valor ao longo dos anos"
          >
            <polyline
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              [attr.points]="line()"
            />
          </svg>
        } @else {
          <p class="small warn">
            Confira os campos: valores positivos, taxa até 1000% e prazo até 80 anos.
          </p>
        }
        <div class="row fields">
          <span class="small">Quanto aportar por mês para chegar a</span>
          <input
            class="num"
            placeholder="R$ meta"
            aria-label="Valor da meta"
            [value]="targetRaw()"
            (input)="targetRaw.set($any($event.target).value)"
          />
          @if (needed() !== null) {
            <strong>{{ brl(needed()!) }}/mês</strong>
          }
        </div>
        <p class="muted small">
          Simulação com taxa fixa e aporte no início do mês, antes de impostos e taxas.
          Rendimento passado ou estimado não garante resultado futuro.
        </p>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: contents;
      }
      .card {
        padding: var(--s2) var(--s3);
        border-radius: var(--card-border-radius);
        background: var(--card-bg);
        box-shadow: var(--card-shadow);
      }
      .row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: var(--s);
        flex-wrap: wrap;
        padding: var(--s) 0;
      }
      .fields {
        justify-content: flex-start;
      }
      label {
        display: flex;
        flex-direction: column;
        font-size: 0.85em;
        gap: 2px;
      }
      .num {
        width: 7.5em;
      }
      .muted {
        opacity: 0.7;
      }
      .small {
        font-size: 0.85em;
      }
      .warn {
        color: var(--color-warning);
      }
    `,
  ],
})
export class FinanceInvestComponent {
  readonly open = signal(false);
  readonly initialRaw = signal('');
  readonly monthlyRaw = signal('');
  readonly rateRaw = signal('10');
  readonly yearsRaw = signal('10');
  readonly inflationRaw = signal('');
  readonly targetRaw = signal('');

  private _num = (raw: string): number =>
    Number(String(raw).trim().replace(/%/g, '').replace(',', '.') || '0');

  readonly hasInflation = computed(() => this._num(this.inflationRaw()) > 0);

  readonly result = computed(() =>
    simulateInvestment({
      initialCents: parseMoneyToCents(this.initialRaw() || '0') ?? NaN,
      monthlyCents: parseMoneyToCents(this.monthlyRaw() || '0') ?? NaN,
      annualRatePct: this._num(this.rateRaw()),
      years: this._num(this.yearsRaw()),
      inflationPct: this._num(this.inflationRaw()),
    }),
  );

  readonly line = computed(() => {
    const y = this.result()?.yearly ?? [];
    if (!y.length) return '';
    const max = Math.max(1, ...y);
    return y
      .map((v, i) => {
        const x = (i / Math.max(1, y.length - 1)) * 300;
        const h = (v / max) * 60;
        return `${x.toFixed(1)},${(65 - h).toFixed(1)}`;
      })
      .join(' ');
  });

  readonly needed = computed(() => {
    const target = parseMoneyToCents(this.targetRaw());
    if (!target) return null;
    return requiredMonthly(
      target,
      parseMoneyToCents(this.initialRaw() || '0') ?? 0,
      this._num(this.rateRaw()),
      this._num(this.yearsRaw()),
    );
  });

  brl(c: number): string {
    return formatBRL(c);
  }
}
