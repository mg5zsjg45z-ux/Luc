import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { FinanceService } from './finance.service';
import { FinanceDueTaskService, FinanceReminderDays } from './finance-due-task.service';
import { FinanceLockService } from './finance-lock.service';
import { RecurrenceEvery } from './finance.model';
import { cardBill, daysInMonth, formatBRL, parseMoneyToCents } from './finance-calc.util';
import { categoryIcon } from './finance-icons.util';
import { validDebts } from './finance-debts.util';
import { debtDues } from './finance-plan.util';
import {
  annualCost,
  findDuplicateSeries,
  monthlyCost,
  monthOccurrences,
  nextCharge,
  withPriceChange,
} from './finance-recurring.util';

export const EVERY_LABEL: Record<RecurrenceEvery, string> = {
  week: 'semanal',
  biweek: 'quinzenal',
  month: 'mensal',
  quarter: 'trimestral',
  semester: 'semestral',
  year: 'anual',
};

interface AgendaItem {
  key: string;
  date: string;
  icon: string;
  label: string;
  amountCents: number;
  kind: 'in' | 'out';
  paid: boolean;
  overdue: boolean;
  recurringId?: string;
  cardId?: string;
  /** Parcela de dívida: o pagamento é registrado no bloco Dívidas. */
  debtId?: string;
  /** Mês (AAAA-MM) da fatura deste item. */
  billMonth?: string;
}

/** Assinaturas/recorrências e calendário financeiro do mês. */
@Component({
  selector: 'finance-agenda',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatIconModule],
  template: `
    <div class="card">
      <button
        mat-button
        (click)="subsOpen.set(!subsOpen())"
      >
        Assinaturas e fixas · {{ brl(totalMonthly()) }}/mês · {{ brl(totalAnnual()) }}/ano
        <mat-icon>{{ subsOpen() ? 'expand_less' : 'expand_more' }}</mat-icon>
      </button>
      @if (subsOpen()) {
        @if (duplicates().length) {
          <p class="small warn">
            <mat-icon inline>warning</mat-icon>
            Possível cobrança repetida: {{ duplicateNames() }}.
          </p>
        }
        @for (s of subs(); track s.r.id) {
          <div
            class="row"
            [class.off]="s.state !== 'ativa'"
          >
            <span>
              <mat-icon inline>{{ s.icon }}</mat-icon> {{ s.r.desc }}
              <span class="muted small">
                {{ everyLabel(s.r.every) }}
                @if (s.state !== 'ativa') {
                  · {{ s.state }}
                } @else if (s.next) {
                  · próxima {{ short(s.next) }}
                }
              </span>
            </span>
            <span>
              {{ brl(s.r.amountCents) }}
              <span class="muted small">≈ {{ brl(s.monthly) }}/mês</span>
              @if (s.r.priceHistory && s.r.priceHistory.length > 1) {
                <span
                  class="muted small"
                  title="Houve reajuste"
                  ><mat-icon inline>trending_up</mat-icon></span
                >
              }
            </span>
            <span class="actions">
              @if (s.state === 'ativa') {
                <button
                  mat-icon-button
                  title="Pausar"
                  (click)="setPaused(s.r.id, true)"
                >
                  <mat-icon>pause_circle</mat-icon>
                </button>
              } @else if (s.state === 'pausada') {
                <button
                  mat-icon-button
                  title="Retomar"
                  (click)="setPaused(s.r.id, false)"
                >
                  <mat-icon>play_circle</mat-icon>
                </button>
              }
              @if (s.state !== 'cancelada') {
                <button
                  mat-icon-button
                  title="Cancelar (o histórico fica)"
                  (click)="cancel(s.r.id)"
                >
                  <mat-icon>cancel</mat-icon>
                </button>
              }
              <input
                #np
                class="num"
                placeholder="novo valor"
                title="Reajuste: digite o novo valor e Enter"
                (keydown.enter)="reprice(s.r.id, np.value); np.value = ''"
              />
            </span>
          </div>
        } @empty {
          <p class="muted">
            Nenhuma conta fixa ainda. Digite, por exemplo,
            <code>90 internet todo dia 10</code> no lançamento rápido.
          </p>
        }
        @if (msg()) {
          <p class="muted small">{{ msg() }}</p>
        }
      }
    </div>

    <div class="card">
      <button
        mat-button
        (click)="calOpen.set(!calOpen())"
      >
        Calendário financeiro · {{ pendingCount() }} a pagar/receber
        <mat-icon>{{ calOpen() ? 'expand_less' : 'expand_more' }}</mat-icon>
      </button>
      @if (calOpen()) {
        @if (!lock.hasPin() && pendingCount()) {
          <label class="small">
            Aviso do lembrete (às 9h):
            <select
              [value]="noticeDays()"
              (change)="setNoticeDays($any($event.target).value)"
            >
              <option value="0">Sem notificação</option>
              <option value="1">1 dia antes</option>
              <option value="3">3 dias antes</option>
              <option value="7">7 dias antes</option>
            </select>
          </label>
        }
        <div class="grid">
          @for (c of cells(); track c.key) {
            <button
              type="button"
              class="cell"
              [class.sel]="c.date && selectedDay() === c.date"
              [class.has]="c.count > 0"
              [class.late]="c.late"
              [disabled]="!c.date"
              (click)="selectedDay.set(selectedDay() === c.date ? null : c.date)"
            >
              <span>{{ c.day }}</span>
              @if (c.count) {
                <span class="dot">{{ c.count }}</span>
              }
            </button>
          }
        </div>
        @for (it of shownItems(); track it.key) {
          <div
            class="row"
            [class.late]="it.overdue"
          >
            <span>
              {{ short(it.date) }} · <mat-icon inline>{{ it.icon }}</mat-icon>
              {{ it.label }}
            </span>
            <span [class.accent]="it.kind === 'in'">
              {{ it.kind === 'in' ? '+' : '' }}{{ brl(it.amountCents) }}
            </span>
            <span>
              @if (it.paid) {
                <span class="muted small"
                  ><mat-icon inline>check_circle</mat-icon>
                  {{ it.kind === 'in' ? 'recebido' : 'pago' }}</span
                >
              } @else {
                @if (it.debtId) {
                  <span class="muted small">registre em Dívidas</span>
                } @else {
                  <button
                    mat-button
                    (click)="markPaid(it)"
                  >
                    {{ it.kind === 'in' ? 'Marcar recebido' : 'Marcar pago' }}
                  </button>
                }
                @if (it.kind === 'out' && !lock.hasPin()) {
                  <button
                    mat-button
                    [disabled]="creatingTask()"
                    (click)="createTask(it)"
                  >
                    Criar lembrete
                  </button>
                }
              }
            </span>
          </div>
        } @empty {
          <p class="muted">
            Nada vencendo {{ selectedDay() ? 'neste dia' : 'neste mês' }}.
          </p>
        }
        @if (taskMsg()) {
          <p
            class="muted small"
            role="status"
          >
            {{ taskMsg() }}
          </p>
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
      .row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: var(--s);
        padding: var(--s-half) 0;
        border-bottom: 1px solid var(--divider-color);
        flex-wrap: wrap;
      }
      .off {
        opacity: 0.6;
      }
      .late {
        color: var(--color-warning);
      }
      .warn {
        color: var(--color-warning);
      }
      .accent {
        color: var(--c-accent);
      }
      .actions {
        display: flex;
        align-items: center;
        gap: var(--s-half);
      }
      .num {
        width: 7em;
      }
      .grid {
        display: grid;
        grid-template-columns: repeat(7, 1fr);
        gap: 4px;
        margin: var(--s) 0;
      }
      .cell {
        display: flex;
        justify-content: space-between;
        align-items: center;
        padding: var(--s-half);
        min-height: 2.2em;
        border: 1px solid var(--divider-color);
        border-radius: var(--card-border-radius);
        background: transparent;
        color: inherit;
        cursor: pointer;
      }
      .cell:disabled {
        visibility: hidden;
      }
      .cell.has {
        border-color: var(--c-accent);
      }
      .cell.late {
        border-color: var(--color-warning);
      }
      .cell.sel {
        background: var(--c-primary);
        color: #fff;
      }
      .dot {
        font-size: var(--font-size-sm);
        color: var(--c-accent);
      }
      .cell.sel .dot {
        color: #fff;
      }
    `,
  ],
})
export class FinanceAgendaComponent {
  readonly month = input.required<string>();

  private _fin = inject(FinanceService);
  private readonly _dueTasks = inject(FinanceDueTaskService);
  readonly lock = inject(FinanceLockService);
  readonly creatingTask = signal(false);
  readonly noticeDays = signal<FinanceReminderDays>(0);
  readonly taskMsg = signal('');
  readonly subsOpen = signal(false);
  readonly calOpen = signal(false);
  readonly selectedDay = signal<string | null>(null);
  readonly msg = signal('');
  readonly today = this._fin.today();

  readonly brl = formatBRL;
  readonly short = (d: string): string => `${d.slice(8, 10)}/${d.slice(5, 7)}`;
  readonly everyLabel = (e?: RecurrenceEvery): string => EVERY_LABEL[e ?? 'month'];

  readonly subs = computed(() =>
    this._fin
      .cfg()
      .recurring.filter((r) => r.kind === 'out' || r.isSubscription)
      .map((r) => {
        const cat = this._fin.cfg().categories.find((c) => c.id === r.categoryId);
        const state = r.canceledOn
          ? 'cancelada'
          : r.paused || !r.isActive
            ? 'pausada'
            : 'ativa';
        return {
          r,
          state,
          icon: cat ? categoryIcon(cat) : 'autorenew',
          monthly: monthlyCost(r),
          next: state === 'ativa' ? nextCharge(r, this.today) : null,
        };
      })
      .sort(
        (a, b) =>
          Number(a.state !== 'ativa') - Number(b.state !== 'ativa') ||
          b.monthly - a.monthly,
      ),
  );
  readonly totalMonthly = computed(() =>
    this.subs()
      .filter((s) => s.state === 'ativa' && s.r.kind === 'out')
      .reduce((sum, s) => sum + s.monthly, 0),
  );
  readonly totalAnnual = computed(() =>
    this.subs()
      .filter((s) => s.state === 'ativa' && s.r.kind === 'out')
      .reduce((sum, s) => sum + annualCost(s.r), 0),
  );
  readonly duplicates = computed(() => findDuplicateSeries(this._fin.cfg().recurring));
  readonly duplicateNames = computed(() =>
    this.duplicates()
      .map((ids) => this._fin.cfg().recurring.find((r) => r.id === ids[0])?.desc ?? '')
      .join(', '),
  );

  /** Vencimentos de séries + faturas de cartão que vencem no mês. */
  readonly items = computed<AgendaItem[]>(() => {
    const cfg = this._fin.cfg();
    const all = this._fin.allTxs();
    const month = this.month();
    const out: AgendaItem[] = monthOccurrences(cfg.recurring, month, all).map((o) => {
      const cat = cfg.categories.find((c) => c.id === o.r.categoryId);
      return {
        key: `${o.r.id}|${o.date}`,
        date: o.date,
        icon: cat ? categoryIcon(cat) : 'autorenew',
        label: o.r.desc,
        amountCents: o.amountCents,
        kind: o.r.kind,
        paid: o.paid,
        overdue: !o.paid && o.date < this.today,
        recurringId: o.r.id,
      };
    });
    for (const card of cfg.accounts.filter((a) => a.type === 'card' && !a.archived)) {
      const bill = cardBill(card, month, all, this.today);
      if (bill.totalCents <= 0) continue;
      const paid = bill.pendingCents === 0;
      out.push({
        key: `bill|${card.id}|${month}`,
        date: bill.dueDate,
        icon: 'credit_card',
        label: `Fatura ${card.name}`,
        amountCents: bill.pendingCents,
        kind: 'out',
        paid,
        overdue: !paid && bill.dueDate < this.today,
        cardId: card.id,
        billMonth: month,
      });
    }
    for (const due of debtDues(
      validDebts(cfg.debts),
      cfg.recurring,
      all,
      month,
      this.today,
    )) {
      out.push({ ...due, icon: 'credit_score', kind: 'out' });
    }
    return out.sort((a, b) => a.date.localeCompare(b.date));
  });
  readonly pendingCount = computed(() => this.items().filter((i) => !i.paid).length);
  readonly shownItems = computed(() =>
    this.selectedDay()
      ? this.items().filter((i) => i.date === this.selectedDay())
      : this.items(),
  );

  /** Grade do mês (domingo primeiro). */
  readonly cells = computed(() => {
    const month = this.month();
    const first = new Date(`${month}-01T00:00:00Z`).getUTCDay();
    const blanks = Array.from({ length: first }, (_, i) => ({
      key: `b${i}`,
      date: '',
      day: '',
      count: 0,
      late: false,
    }));
    const days = Array.from({ length: daysInMonth(month) }, (_, i) => {
      const date = `${month}-${String(i + 1).padStart(2, '0')}`;
      const its = this.items().filter((x) => x.date === date && !x.paid);
      return {
        key: date,
        date,
        day: String(i + 1),
        count: its.length,
        late: its.some((x) => x.overdue),
      };
    });
    return [...blanks, ...days];
  });

  setNoticeDays(raw: string): void {
    const value = Number(raw);
    if (value === 0 || value === 1 || value === 3 || value === 7) {
      this.noticeDays.set(value);
    }
  }

  async createTask(it: AgendaItem): Promise<void> {
    if (this.creatingTask() || it.paid || it.kind !== 'out' || this.lock.hasPin()) return;
    this.creatingTask.set(true);
    this.taskMsg.set('');
    try {
      const result = await this._dueTasks.create(it.key, it.date, this.noticeDays());
      this.taskMsg.set(
        result === 'created'
          ? 'Lembrete criado em Tarefas, sem valores ou descrições.'
          : result === 'exists'
            ? 'Já existe um lembrete para este vencimento.'
            : result === 'past'
              ? 'Horário do aviso já passou. Escolha outra antecedência ou sem notificação.'
              : 'Não foi possível criar o lembrete.',
      );
    } catch {
      this.taskMsg.set('Não foi possível criar o lembrete.');
    } finally {
      this.creatingTask.set(false);
    }
  }

  markPaid(it: AgendaItem): void {
    if (it.recurringId) {
      this._fin.postOccurrence(it.recurringId, it.date);
    } else if (it.cardId) {
      const res = this._fin.payCardBill(
        it.cardId,
        it.amountCents,
        this.today,
        it.billMonth ?? this.month(),
      );
      this.msg.set(
        res.ok
          ? `Fatura paga com "${res.from}".`
          : res.reason === 'nothing-owed'
            ? 'Este cartão não tem nada a pagar; nada foi registrado.'
            : 'Cadastre uma conta (Pix, dinheiro) para pagar a fatura.',
      );
    }
  }

  setPaused(id: string, paused: boolean): void {
    this._fin.updateRecurring(id, (r) => ({ ...r, paused }));
  }

  cancel(id: string): void {
    this._fin.updateRecurring(id, (r) => ({ ...r, canceledOn: this.today }));
    this.msg.set('Cancelada. Os lançamentos já feitos continuam no histórico.');
  }

  reprice(id: string, raw: string): void {
    const v = parseMoneyToCents(raw);
    if (!v || v <= 0) {
      this.msg.set('Valor inválido; nada foi alterado.');
      return;
    }
    this._fin.updateRecurring(id, (r) => withPriceChange(r, v, this.today));
    this.msg.set('Reajuste registrado a partir de hoje; o passado não muda.');
  }
}
