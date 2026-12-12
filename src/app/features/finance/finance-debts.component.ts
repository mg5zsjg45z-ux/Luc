import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatDialog } from '@angular/material/dialog';
import { T } from '../../t.const';
import { escapeHtml } from '../../util/escape-html';
import { DialogConfirmComponent } from '../../ui/dialog-confirm/dialog-confirm.component';
import { FinanceService, newFinanceId } from './finance.service';
import { FinanceDebt } from './finance.model';
import { addMonths, formatBRL, monthOf, parseMoneyToCents } from './finance-calc.util';
import {
  DebtStrategy,
  payDebt,
  payoff,
  prepay,
  simulateStrategy,
  validDebts,
} from './finance-debts.util';

const MONTHS = [
  'jan',
  'fev',
  'mar',
  'abr',
  'mai',
  'jun',
  'jul',
  'ago',
  'set',
  'out',
  'nov',
  'dez',
];

/** Dívidas e financiamentos: saldo, quando quita e estratégia de pagamento. */
@Component({
  selector: 'finance-debts',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatIconModule],
  template: `
    <div class="card">
      <button
        mat-button
        (click)="open.set(!open())"
      >
        Dívidas · {{ brl(totalDebt()) }}
        @if (totalDebt()) {
          · {{ brl(totalPayment()) }}/mês
        }
        <mat-icon>{{ open() ? 'expand_less' : 'expand_more' }}</mat-icon>
      </button>
      @if (open()) {
        @for (r of rows(); track r.d.id) {
          <div
            class="debt"
            [class.off]="!r.d.balanceCents"
          >
            <div class="row">
              <span>
                <mat-icon inline>credit_score</mat-icon>
                <strong>{{ r.d.name }}</strong>
                <span class="muted small">
                  {{ brl(r.d.balanceCents) }} · {{ pct(r.d.monthlyRatePct) }} a.m. ·
                  parcela
                  {{ brl(r.d.paymentCents) }}
                </span>
              </span>
              <span
                class="small"
                [class.warn]="r.never"
                >{{ r.hint }}</span
              >
            </div>
            <div class="row actions">
              @if (r.d.balanceCents) {
                <input
                  #amt
                  class="num"
                  placeholder="valor pago"
                  (keydown.enter)="pay(r.d, amt.value); amt.value = ''"
                />
                <button
                  mat-button
                  (click)="pay(r.d, amt.value); amt.value = ''"
                >
                  <mat-icon>payments</mat-icon> Registrar pagamento
                </button>
                <input
                  #bal
                  class="num"
                  placeholder="saldo atual"
                  title="Corrigir o saldo pelo extrato do banco"
                  (keydown.enter)="setBalance(r.d, bal.value); bal.value = ''"
                />
              } @else {
                <span class="accent small"
                  ><mat-icon inline>check_circle</mat-icon> Quitada</span
                >
              }
              <span class="grow"></span>
              <button
                mat-icon-button
                title="Apagar"
                (click)="remove(r.d)"
              >
                <mat-icon>delete</mat-icon>
              </button>
            </div>
          </div>
        } @empty {
          <p class="muted">Nenhuma dívida cadastrada.</p>
        }

        @if (activeCount() > 0) {
          <div class="plan">
            <div class="row actions">
              <span class="small">Se eu pagar a mais por mês</span>
              <input
                class="num"
                placeholder="R$ extra"
                [value]="extraRaw()"
                (input)="extraRaw.set($any($event.target).value)"
              />
            </div>
            @for (s of strategies(); track s.key) {
              <div class="row">
                <span>
                  <strong>{{ s.label }}</strong>
                  <span class="muted small">· {{ s.explain }}</span>
                </span>
                <span class="small">
                  @if (s.r.months === null) {
                    <span class="warn">não quita com esse valor</span>
                  } @else {
                    quita tudo em {{ monthLabel(s.r.months) }} · juros
                    {{ brl(s.r.totalInterestCents) }}
                  }
                  @if (s.best) {
                    <mat-icon
                      inline
                      class="accent"
                      >star</mat-icon
                    >
                  }
                </span>
              </div>
            }
          </div>
        }

        @if (prepayDebt()) {
          <div class="plan">
            <div class="row actions">
              <span class="small">Simular antecipação (pagar um valor agora)</span>
              <select
                aria-label="Dívida a antecipar"
                (change)="prepayId.set($any($event.target).value)"
              >
                @for (d of activeDebts(); track d.id) {
                  <option
                    [value]="d.id"
                    [selected]="d.id === prepayDebt()?.id"
                  >
                    {{ d.name }}
                  </option>
                }
              </select>
              <input
                class="num"
                placeholder="R$ a antecipar"
                aria-label="Valor a antecipar"
                [value]="prepayRaw()"
                (input)="prepayRaw.set($any($event.target).value)"
              />
            </div>
            @for (o of prepayOptions(); track o.key) {
              <div class="row">
                <span>
                  <strong>{{ o.label }}</strong>
                  <span class="muted small">· {{ o.explain }}</span>
                </span>
                <span class="small">
                  @if (o.r.months === null) {
                    <span class="warn">não quita com esse valor</span>
                  } @else if (o.r.months === 0) {
                    quita tudo agora · economiza {{ brl(o.r.savedInterestCents) }} de
                    juros
                  } @else {
                    parcela {{ brl(o.r.paymentCents) }} · quita em
                    {{ monthLabel(o.r.months) }} · economiza
                    {{ brl(o.r.savedInterestCents) }} de juros
                  }
                </span>
              </div>
            }
            <p class="muted small">
              Estimativa com os juros ao mês cadastrados; confira com o banco o desconto
              real de juros da antecipação.
            </p>
          </div>
        }

        <div class="row new">
          <input
            #nm
            placeholder="Nome (ex.: Financiamento do carro)"
          />
          <input
            #bl
            class="num"
            placeholder="saldo R$"
          />
          <input
            #rt
            class="num"
            placeholder="juros % a.m."
          />
          <input
            #pm
            class="num"
            placeholder="parcela R$"
          />
          <button
            mat-button
            (click)="
              create(nm.value, bl.value, rt.value, pm.value) &&
                (nm.value = bl.value = rt.value = pm.value = '')
            "
          >
            <mat-icon>add</mat-icon> Cadastrar
          </button>
        </div>
        @if (msg()) {
          <p class="small warn">{{ msg() }}</p>
        }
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
      .debt,
      .plan {
        padding: var(--s) 0;
        border-bottom: 1px solid var(--divider-color);
      }
      .row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: var(--s);
        flex-wrap: wrap;
      }
      .actions,
      .new {
        justify-content: flex-start;
      }
      .new {
        margin-top: var(--s);
      }
      .new input:not(.num) {
        flex: 1;
        min-width: 14em;
      }
      .grow {
        flex: 1;
      }
      .num {
        width: 7.5em;
      }
      .off {
        opacity: 0.6;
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
      .accent {
        color: var(--c-accent);
      }
    `,
  ],
})
export class FinanceDebtsComponent {
  private _fin = inject(FinanceService);
  private _matDialog = inject(MatDialog);

  readonly open = signal(false);
  readonly msg = signal<string | null>(null);
  readonly extraRaw = signal('');
  readonly prepayId = signal('');
  readonly prepayRaw = signal('');
  readonly activeDebts = computed(() => this.debts().filter((d) => d.balanceCents > 0));
  readonly prepayDebt = computed(
    () =>
      this.activeDebts().find((d) => d.id === this.prepayId()) ??
      this.activeDebts()[0] ??
      null,
  );
  readonly prepayOptions = computed(() => {
    const d = this.prepayDebt();
    if (!d) return [];
    const lump = Math.max(0, parseMoneyToCents(this.prepayRaw()) ?? 0);
    return [
      {
        key: 'term',
        label: 'Encurtar o prazo',
        explain: 'mantém a parcela',
        r: prepay(d, lump, 'term'),
      },
      {
        key: 'payment',
        label: 'Reduzir a parcela',
        explain: 'mantém o prazo',
        r: prepay(d, lump, 'payment'),
      },
    ];
  });
  readonly debts = computed(() => validDebts(this._fin.cfg().debts));
  readonly activeCount = computed(
    () => this.debts().filter((d) => d.balanceCents).length,
  );
  readonly totalDebt = computed(() =>
    this.debts().reduce((s, d) => s + d.balanceCents, 0),
  );
  readonly totalPayment = computed(() =>
    this.debts()
      .filter((d) => d.balanceCents)
      .reduce((s, d) => s + d.paymentCents, 0),
  );

  readonly rows = computed(() =>
    this.debts().map((d) => {
      const p = payoff(d.balanceCents, d.monthlyRatePct, d.paymentCents);
      const never = !!d.balanceCents && p.months === null;
      return {
        d,
        never,
        hint: !d.balanceCents
          ? ''
          : never
            ? 'a parcela não cobre os juros: a dívida cresce'
            : `quita em ${this.monthLabel(p.months as number)} · juros ${this.brl(p.totalInterestCents)}`,
      };
    }),
  );

  readonly strategies = computed(() => {
    const extra = Math.max(0, parseMoneyToCents(this.extraRaw()) ?? 0);
    const list: { key: DebtStrategy; label: string; explain: string }[] = [
      {
        key: 'avalanche',
        label: 'Avalanche',
        explain: 'paga primeiro a de maior juro (economiza mais)',
      },
      {
        key: 'snowball',
        label: 'Bola de neve',
        explain: 'paga primeiro a menor (vitórias rápidas)',
      },
    ];
    const out = list.map((s) => ({
      ...s,
      r: simulateStrategy(this.debts(), extra, s.key),
    }));
    const ok = out.filter((s) => s.r.months !== null);
    const minInterest = Math.min(...ok.map((s) => s.r.totalInterestCents));
    return out.map((s) => ({
      ...s,
      best:
        s.r.months !== null && s.r.totalInterestCents === minInterest && ok.length > 1,
    }));
  });

  brl(c: number): string {
    return formatBRL(c);
  }

  pct(v: number): string {
    return `${v.toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`;
  }

  /** "N meses" → mês/ano em que termina (contando o mês atual como o 1º). */
  monthLabel(months: number): string {
    const m = addMonths(monthOf(this._fin.today()), months - 1);
    return `${MONTHS[Number(m.slice(5, 7)) - 1]}/${m.slice(2, 4)} (${months} ${months === 1 ? 'mês' : 'meses'})`;
  }

  create(name: string, bal: string, rate: string, pay: string): boolean {
    const balanceCents = parseMoneyToCents(bal);
    const paymentCents = parseMoneyToCents(pay);
    const ratePct = Number(
      String(rate).trim().replace(/%/g, '').replace(/,/g, '.') || '0',
    );
    if (
      !name.trim() ||
      !balanceCents ||
      balanceCents <= 0 ||
      !paymentCents ||
      paymentCents <= 0 ||
      !Number.isFinite(ratePct) ||
      ratePct < 0 ||
      ratePct > 100
    ) {
      this.msg.set('Preencha nome, saldo, juros ao mês (pode ser 0) e parcela.');
      return false;
    }
    const debt: FinanceDebt = {
      id: newFinanceId(),
      name: name.trim().slice(0, 80),
      balanceCents,
      monthlyRatePct: Math.round(ratePct * 100) / 100,
      paymentCents,
    };
    this._save([...this.debts(), debt]);
    this.msg.set(null);
    return true;
  }

  pay(d: FinanceDebt, raw: string): void {
    const cents = parseMoneyToCents(raw);
    if (!cents) {
      this.msg.set('Digite o valor pago.');
      return;
    }
    this.msg.set(null);
    this._replace(payDebt(d, this._fin.today(), cents));
  }

  setBalance(d: FinanceDebt, raw: string): void {
    const cents = parseMoneyToCents(raw);
    if (cents === null || cents < 0) return;
    this._replace({ ...d, balanceCents: cents });
  }

  remove(d: FinanceDebt): void {
    this._matDialog
      .open(DialogConfirmComponent, {
        restoreFocus: true,
        data: { message: `Apagar "${escapeHtml(d.name)}"?`, okTxt: T.G.DELETE },
      })
      .afterClosed()
      .subscribe((ok: boolean) => {
        if (ok) this._save(this.debts().filter((x) => x.id !== d.id));
      });
  }

  private _replace(d: FinanceDebt): void {
    this._save(this.debts().map((x) => (x.id === d.id ? d : x)));
  }

  private _save(debts: FinanceDebt[]): void {
    this._fin.saveCfg({ ...this._fin.cfg(), debts });
  }
}
