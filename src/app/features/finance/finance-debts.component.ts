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
import { addMonths, formatBRL, monthOf, parseMoneyToCents } from './finance-calc.util';
import {
  DebtStrategy,
  interestDue,
  needsCurrentBalance,
  payoff,
  prepay,
  setDebtBalance,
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
                    setBalance(r.d, bal.value, withInterest() === r.d.id); bal.value = ''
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
    const month = monthOf(this._fin.today());
    const draft = this.draft();
    return this.debts().map((d) => {
      const p = payoff(d.balanceCents, d.monthlyRatePct, d.paymentCents);
      const never = !!d.balanceCents && p.months === null;
      const needsBalance = needsCurrentBalance(d);
      const cents = draft?.id === d.id ? parseMoneyToCents(draft.raw) : null;
      return {
        d,
        never,
        needsBalance,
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

  shortDate(date: string): string {
    return `${date.slice(8, 10)}/${date.slice(5, 7)}`;
  }

  accountName(id: string): string {
    return this._fin.cfg().accounts.find((a) => a.id === id)?.name ?? 'sem conta';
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
