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
import { FinanceDebt, FinanceTx } from './finance.model';
import {
  cardQuestion,
  findPaymentMatches,
  recurringQuestion,
} from './finance-debt-links.util';
import { DebtState, debtPlanFor, debtState } from './finance-plan.util';
import { FinanceDebtPlanComponent } from './finance-debt-plan.component';
import { FinanceDebtDealComponent } from './finance-debt-deal.component';
import { FinanceSurplusComponent } from './finance-surplus.component';
import { addMonths, formatBRL, monthOf, parseMoneyToCents } from './finance-calc.util';
import {
  interestDue,
  needsCurrentBalance,
  prepay,
  setDebtBalance,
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
  imports: [
    MatButtonModule,
    MatIconModule,
    FinanceDebtPlanComponent,
    FinanceDebtDealComponent,
    FinanceSurplusComponent,
  ],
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
        <div
          class="tabs"
          role="tablist"
        >
          @for (t of tabs; track t.id) {
            <button
              mat-button
              role="tab"
              [attr.aria-selected]="tab() === t.id"
              [class.sel]="tab() === t.id"
              (click)="tab.set(t.id)"
            >
              {{ t.label }}
            </button>
          }
        </div>
        @if (tab() === 'plan') {
          <finance-debt-plan></finance-debt-plan>
        }
        @if (tab() === 'deal') {
          <finance-debt-deal></finance-debt-deal>
        }
        @if (tab() === 'list') {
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
                    @if (r.d.creditor) {
                      {{ r.d.creditor }} ·
                    }
                    {{ brl(r.d.balanceCents) }} · {{ pct(r.d.monthlyRatePct) }} a.m. ·
                    parcela
                    {{ brl(r.d.paymentCents) }}
                    @if (r.d.dueDay) {
                      · vence dia {{ r.d.dueDay }}
                    }
                    @if (r.d.balanceCents && r.state.left) {
                      · faltam {{ r.state.left }} parcelas
                    }
                  </span>
                  @if (r.status) {
                    <span
                      class="chip small"
                      [class.warn]="r.state.status === 'late'"
                      >{{ r.status }}</span
                    >
                  }
                </span>
                <span
                  class="small"
                  [class.warn]="r.never"
                  >{{ r.hint }}</span
                >
              </div>
              <div class="row actions">
                @if (r.d.balanceCents) {
                  @if (!r.needsBalance) {
                    <input
                      #amt
                      class="num"
                      placeholder="valor pago"
                      aria-label="Valor pago"
                      (input)="draft.set({ id: r.d.id, raw: amt.value })"
                      (keydown.enter)="pay(r.d, amt.value, acc.value); amt.value = ''"
                    />
                    <select
                      #acc
                      aria-label="Lançar o pagamento na conta"
                    >
                      <option value="">não lançar na conta</option>
                      @for (a of payAccounts(); track a.id) {
                        <option [value]="a.id">lançar em {{ a.name }}</option>
                      }
                    </select>
                    <button
                      mat-button
                      (click)="pay(r.d, amt.value, acc.value); amt.value = ''"
                    >
                      <mat-icon>payments</mat-icon> Registrar pagamento
                    </button>
                  }
                  <input
                    #bal
                    class="num"
                    placeholder="saldo atual"
                    aria-label="Saldo atual"
                    title="Corrigir o saldo pelo extrato do banco (Enter)"
                    (keydown.enter)="
                      setBalance(r.d, bal.value, withInterest() === r.d.id);
                      bal.value = ''
                    "
                  />
                  @if (r.d.monthlyRatePct) {
                    <label class="small">
                      <input
                        type="checkbox"
                        [checked]="withInterest() === r.d.id"
                        (change)="
                          withInterest.set($any($event.target).checked ? r.d.id : '')
                        "
                      />
                      já com os juros deste mês
                    </label>
                  }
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
              @if (!r.d.balanceCents && !r.d.freedTo && r.d.paymentCents) {
                <div class="ask">
                  <p class="small">
                    <strong class="accent">{{ r.d.name }} quitada.</strong> Os
                    {{ brl(r.d.paymentCents) }} dessa parcela podem ir para:
                  </p>
                  @if (activeCount()) {
                    <button
                      mat-stroked-button
                      (click)="patch(r.d, { freedTo: 'next' })"
                    >
                      A próxima dívida do plano
                    </button>
                  }
                  <button
                    mat-stroked-button
                    (click)="patch(r.d, { freedTo: 'reserve' })"
                  >
                    Reserva de emergência
                  </button>
                  <button
                    mat-button
                    (click)="patch(r.d, { freedTo: 'later' })"
                  >
                    Decidir depois
                  </button>
                </div>
              }
              @if (r.d.balanceCents) {
                <details class="small">
                  <summary>Vencimento, credor e situação</summary>
                  <div class="row actions">
                    <input
                      placeholder="Credor"
                      aria-label="Credor"
                      [value]="r.d.creditor ?? ''"
                      (change)="setCreditor(r.d, $any($event.target).value)"
                    />
                    <label
                      >vence dia
                      <input
                        class="num"
                        inputmode="numeric"
                        [value]="r.d.dueDay ?? ''"
                        (change)="setDueDay(r.d, $any($event.target).value)"
                      />
                    </label>
                    <label
                      >faltam
                      <input
                        class="num"
                        inputmode="numeric"
                        placeholder="calculado"
                        [value]="r.d.installmentsLeft ?? ''"
                        (change)="setInstallments(r.d, $any($event.target).value)"
                      />
                      parcelas
                    </label>
                    <select
                      aria-label="Situação da dívida"
                      (change)="setStatus(r.d, $any($event.target).value)"
                    >
                      <option
                        value=""
                        [selected]="!r.d.status"
                      >
                        Situação pelo vencimento
                      </option>
                      <option
                        value="late"
                        [selected]="r.d.status === 'late'"
                      >
                        Atrasada
                      </option>
                      <option
                        value="negotiated"
                        [selected]="r.d.status === 'negotiated'"
                      >
                        Negociada
                      </option>
                    </select>
                  </div>
                </details>
              }
              @if (r.needsBalance) {
                <p class="small warn">
                  Esta dívida é de antes da separação dos juros. Digite o saldo atual (do
                  banco) e aperte Enter para registrar pagamentos. Nada foi recalculado.
                </p>
              }
              @if (r.split) {
                <p class="small muted">{{ r.split }}</p>
              }
              @if (pending(); as p) {
                @if (p.debtId === r.d.id) {
                  <div class="ask">
                    <p class="small">
                      Já existe lançamento de {{ brl(p.amountCents) }}. É este pagamento?
                    </p>
                    @for (t of p.matches; track t.id) {
                      <button
                        mat-stroked-button
                        (click)="confirmPay(t.id)"
                      >
                        Sim: {{ shortDate(t.date) }} {{ t.desc }} ({{
                          accountName(t.accountId)
                        }})
                      </button>
                    }
                    <button
                      mat-button
                      (click)="confirmPay()"
                    >
                      {{ p.accountId ? 'Não, criar outro' : 'Não, só registrar' }}
                    </button>
                    <button
                      mat-button
                      (click)="pending.set(null)"
                    >
                      Cancelar
                    </button>
                  </div>
                }
              }
              @if (r.history.length) {
                <details class="small muted">
                  <summary>Pagamentos e como o saldo foi calculado</summary>
                  @for (h of r.history; track $index) {
                    <div>{{ h }}</div>
                  }
                </details>
              }
              @if (r.d.balanceCents && cardAccounts().length) {
                <div class="row actions small">
                  <span [class.warn]="r.askCard">{{
                    r.askCard
                      ? 'É a fatura do cartão ' +
                        r.askCard.name +
                        '? Até responder, não desconto do patrimônio.'
                      : 'Já está na fatura de um cartão?'
                  }}</span>
                  <select
                    aria-label="Fatura de cartão desta dívida"
                    (change)="setLink(r.d, 'cardId', $any($event.target).value)"
                  >
                    @if (r.d.cardId === undefined) {
                      <option
                        value="?"
                        selected
                        disabled
                      >
                        responder
                      </option>
                    }
                    <option
                      value=""
                      [selected]="r.d.cardId === ''"
                    >
                      Não, é separada
                    </option>
                    @for (c of cardAccounts(); track c.id) {
                      <option
                        [value]="c.id"
                        [selected]="r.d.cardId === c.id"
                      >
                        Sim: {{ c.name }}
                      </option>
                    }
                  </select>
                </div>
              }
              @if (r.d.balanceCents && fixedBills().length) {
                <div class="row actions small">
                  <span [class.warn]="r.askFixed">{{
                    r.askFixed
                      ? 'A parcela é a conta fixa "' +
                        r.askFixed.r.desc +
                        '"? ' +
                        (r.askFixed.sure
                          ? 'Por enquanto conto uma vez só.'
                          : 'Por enquanto reservo as duas.')
                      : 'A parcela já é uma conta fixa?'
                  }}</span>
                  <select
                    aria-label="Conta fixa desta parcela"
                    (change)="setLink(r.d, 'recurringId', $any($event.target).value)"
                  >
                    @if (r.d.recurringId === undefined) {
                      <option
                        value="?"
                        selected
                        disabled
                      >
                        responder
                      </option>
                    }
                    <option
                      value=""
                      [selected]="r.d.recurringId === ''"
                    >
                      Não
                    </option>
                    @for (f of fixedBills(); track f.id) {
                      <option
                        [value]="f.id"
                        [selected]="r.d.recurringId === f.id"
                      >
                        Sim: {{ f.desc }}
                      </option>
                    }
                  </select>
                </div>
              }
            </div>
          } @empty {
            <p class="muted">Nenhuma dívida cadastrada.</p>
          }
        }

        @if (tab() === 'plan' && prepayDebt()) {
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

        @if (tab() === 'list') {
          <div class="row new">
            <input
              #cr
              placeholder="Credor (opcional)"
              aria-label="Credor"
            />
            <input
              #dd
              class="num"
              placeholder="vence dia"
              aria-label="Dia do vencimento"
              inputmode="numeric"
            />
          </div>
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
            <label class="small">
              <input
                type="checkbox"
                [checked]="newWithInterest()"
                (change)="newWithInterest.set($any($event.target).checked)"
              />
              saldo já com os juros deste mês
            </label>
            <button
              mat-button
              (click)="
                create(nm.value, bl.value, rt.value, pm.value, cr.value, dd.value) &&
                  (nm.value = bl.value = rt.value = pm.value = cr.value = dd.value = '')
              "
            >
              <mat-icon>add</mat-icon> Cadastrar
            </button>
          </div>
        }
        @if (msg()) {
          <p class="small warn">{{ msg() }}</p>
        }
      }
    </div>
    <finance-surplus></finance-surplus>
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
      .tabs {
        display: flex;
        flex-wrap: wrap;
        gap: var(--s-half);
      }
      .tabs .sel {
        background: var(--c-primary);
        color: #fff;
      }
      .chip {
        border: 1px solid var(--divider-color);
        border-radius: var(--card-border-radius);
        padding: 0 var(--s);
        margin-left: var(--s);
      }
      .new input:not(.num):not([type='checkbox']) {
        flex: 1;
        min-width: 14em;
      }
      .grow {
        flex: 1;
      }
      .num {
        width: 7.5em;
      }
      .ask {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: var(--s);
      }
      .off > .row {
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
  readonly tabs = [
    { id: 'list', label: 'Minhas dívidas' },
    { id: 'plan', label: 'Plano para zerar' },
    { id: 'deal', label: 'Negociar' },
  ] as const;
  readonly tab = signal<'list' | 'plan' | 'deal'>('list');
  readonly msg = signal<string | null>(null);
  readonly prepayId = signal('');
  readonly prepayRaw = signal('');
  readonly draft = signal<{ id: string; raw: string } | null>(null);
  readonly withInterest = signal('');
  readonly newWithInterest = signal(false);
  readonly pending = signal<{
    debtId: string;
    amountCents: number;
    accountId: string;
    matches: FinanceTx[];
  } | null>(null);
  readonly payAccounts = computed(() =>
    this._fin.cfg().accounts.filter((a) => a.type !== 'card' && !a.archived),
  );
  readonly cardAccounts = computed(() =>
    this._fin.cfg().accounts.filter((a) => a.type === 'card' && !a.archived),
  );
  readonly fixedBills = computed(() =>
    this._fin.cfg().recurring.filter((r) => r.kind === 'out' && r.isActive),
  );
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
    if (!lump) return [];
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

  readonly rows = computed(() => {
    const cfg = this._fin.cfg();
    const all = this._fin.allTxs();
    const today = this._fin.today();
    const month = monthOf(today);
    const draft = this.draft();
    return this.debts().map((d) => {
      const p = debtPlanFor([{ ...d, freedTo: undefined }], {}, month);
      const never = !!d.balanceCents && p.months === null;
      const needsBalance = needsCurrentBalance(d);
      const cents = draft?.id === d.id ? parseMoneyToCents(draft.raw) : null;
      const state = debtState(d, cfg.recurring, all, today);
      return {
        d,
        never,
        needsBalance,
        state,
        status: this._statusLabel(d, state),
        split: cents && cents > 0 ? this._splitHint(d, cents, month) : '',
        history: this._history(d),
        askCard: cardQuestion(d, cfg.accounts, all),
        askFixed: recurringQuestion(d, cfg.recurring, month),
        hint: !d.balanceCents
          ? ''
          : never
            ? 'a parcela não cobre os juros: a dívida cresce'
            : `quita em ${this.monthLabel(p.months as number)} · juros ${this.brl(p.totalInterestCents)}`,
      };
    });
  });

  private _statusLabel(d: FinanceDebt, s: DebtState): string {
    if (s.status === 'late') {
      return s.lateDays ? `atrasada há ${s.lateDays} dias` : 'atrasada';
    }
    if (s.status === 'negotiated') return 'negociada';
    return s.status === 'ok' && d.dueDay ? 'em dia' : '';
  }

  patch(d: FinanceDebt, change: Partial<FinanceDebt>): void {
    this._replace({ ...d, ...change });
  }

  setCreditor(d: FinanceDebt, raw: string): void {
    this.patch(d, { creditor: raw.trim().slice(0, 60) || undefined });
  }

  setDueDay(d: FinanceDebt, raw: string): void {
    const day = Number(raw.trim());
    const valid = Number.isInteger(day) && day >= 1 && day <= 31;
    if (raw.trim() && !valid) {
      this.msg.set('O dia do vencimento vai de 1 a 31.');
      return;
    }
    this.msg.set(null);
    this.patch(d, {
      dueDay: valid ? day : undefined,
      dueSince: valid ? this._fin.today() : undefined,
    });
  }

  setInstallments(d: FinanceDebt, raw: string): void {
    const n = Number(raw.trim());
    this.patch(d, {
      installmentsLeft: Number.isInteger(n) && n > 0 ? n : undefined,
    });
  }

  setStatus(d: FinanceDebt, value: string): void {
    this.patch(d, {
      status: value === 'late' || value === 'negotiated' ? value : undefined,
    });
  }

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

  shortDate(date: string): string {
    return `${date.slice(8, 10)}/${date.slice(5, 7)}`;
  }

  accountName(id: string): string {
    return this._fin.cfg().accounts.find((a) => a.id === id)?.name ?? 'sem conta';
  }

  create(
    name: string,
    bal: string,
    rate: string,
    pay: string,
    creditor: string,
    due: string,
  ): boolean {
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
      ...(creditor.trim() ? { creditor: creditor.trim().slice(0, 60) } : {}),
      ...(/^([1-9]|[12]\d|3[01])$/.test(due.trim())
        ? { dueDay: Number(due), dueSince: this._fin.today() }
        : {}),
      ...(ratePct > 0
        ? {
            interestMonth: addMonths(
              monthOf(this._fin.today()),
              this.newWithInterest() ? 0 : -1,
            ),
          }
        : {}),
    };
    this.newWithInterest.set(false);
    this._save([...this.debts(), debt]);
    this.msg.set(null);
    return true;
  }

  /** Se já existe lançamento parecido, pergunta antes de registrar. */
  pay(d: FinanceDebt, raw: string, accountId: string): void {
    const cents = parseMoneyToCents(raw);
    if (!cents) {
      this.msg.set('Digite o valor pago.');
      return;
    }
    this.msg.set(null);
    this.draft.set(null);
    const amountCents = Math.min(
      Math.abs(cents),
      d.balanceCents + interestDue(d, monthOf(this._fin.today())),
    );
    const matches = findPaymentMatches(
      this._fin.allTxs(),
      this.debts(),
      d,
      this._fin.today(),
      amountCents,
    );
    if (matches.length) {
      this.pending.set({ debtId: d.id, amountCents, accountId, matches });
    } else {
      this._fin.payDebt(d.id, { amountCents, accountId });
    }
  }

  confirmPay(existingTxId?: string): void {
    const p = this.pending();
    if (!p) return;
    this.pending.set(null);
    this._fin.payDebt(p.debtId, {
      amountCents: p.amountCents,
      accountId: p.accountId,
      existingTxId,
    });
  }

  setBalance(d: FinanceDebt, raw: string, includesInterest: boolean): void {
    const cents = parseMoneyToCents(raw);
    if (cents === null || cents < 0) return;
    this.withInterest.set('');
    this._replace(setDebtBalance(d, cents, this._fin.today(), includesInterest));
  }

  setLink(d: FinanceDebt, key: 'cardId' | 'recurringId', value: string): void {
    this._replace({ ...d, [key]: value });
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

  private _splitHint(d: FinanceDebt, cents: number, month: string): string {
    const interest = interestDue(d, month);
    const paid = Math.min(cents, d.balanceCents + interest);
    const after = d.balanceCents + interest - paid;
    return (
      `${this.brl(d.balanceCents)} + juros ${this.brl(interest)} − pago ` +
      `${this.brl(paid)} = saldo ${this.brl(after)}` +
      (paid < interest ? ' (não cobre os juros: a dívida sobe)' : '')
    );
  }

  private _history(d: FinanceDebt): string[] {
    return (d.payments ?? [])
      .slice(-6)
      .reverse()
      .map((p) => {
        const date = `${this.shortDate(p.date)}/${p.date.slice(2, 4)}`;
        const split =
          p.interestCents === undefined
            ? d.monthlyRatePct
              ? 'registrado antes da separação dos juros'
              : 'sem juros'
            : `juros ${this.brl(p.interestCents)}, abateu ${this.brl(p.amountCents - p.interestCents)}`;
        return `${date}: pagou ${this.brl(p.amountCents)} (${split})`;
      });
  }

  private _replace(d: FinanceDebt): void {
    this._save(this.debts().map((x) => (x.id === d.id ? d : x)));
  }

  private _save(debts: FinanceDebt[]): void {
    this._fin.saveCfg({ ...this._fin.cfg(), debts });
  }
}
