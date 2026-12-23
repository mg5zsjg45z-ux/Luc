import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { FinanceService, newFinanceId } from './finance.service';
import { FinanceDebtPlanCfg } from './finance.model';
import {
  addMonths,
  forecastMonth,
  formatBRL,
  monthOf,
  normalizeWord,
  parseMoneyToCents,
} from './finance-calc.util';
import { validDebts } from './finance-debts.util';
import { debtForecast } from './finance-debt-links.util';
import { goalSaved, validGoals } from './finance-goals.util';
import { accountBalance } from './finance-ledger.util';
import { debtPlanFor, monthShort, phaseView } from './finance-plan.util';

const DEFAULT_EXPENSIVE_PCT = 2;
const DEFAULT_RESERVE_MONTHS = 6;
/** Linhas da conta mês a mês mostradas na tela. */
const MAX_ROWS = 36;

/** Fases e plano para zerar as dívidas. */
@Component({
  selector: 'finance-debt-plan',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule],
  template: `
    @let v = view();
    <div class="block">
      <div class="row start">
        <strong [class.accent]="v.phase.phase === 1">1 · Dívidas caras</strong>
        <span class="muted">›</span>
        <strong [class.accent]="v.phase.phase === 2">2 · Reserva de emergência</strong>
        <span class="muted">›</span>
        <strong [class.accent]="v.phase.phase === 3">3 · Investimentos</strong>
      </div>
      @if (v.phase.phase === 1) {
        <p class="small">
          Agora: {{ brl(v.phase.expensiveCents) }} em dívidas com juros a partir de
          {{ v.pct }}% ao mês.
        </p>
      } @else if (v.phase.phase === 2) {
        <p class="small">
          Agora: juntar {{ v.months }} × {{ brl(v.cost) }} =
          {{ brl(v.phase.reserveTargetCents) }}. Guardado: {{ brl(v.saved) }}.
        </p>
        @if (!v.hasGoal && v.phase.reserveTargetCents) {
          <button
            mat-stroked-button
            (click)="createReserve(v.phase.reserveTargetCents)"
          >
            Criar a meta "Reserva de emergência"
          </button>
        }
      } @else {
        <p class="small">
          Reserva completa: já dá para separar um valor por mês para investir. Onde
          investir é decisão sua.
        </p>
      }
      @if (v.toReserve) {
        <p class="small">
          Das parcelas já quitadas, {{ brl(v.toReserve) }} por mês vão para a reserva.
        </p>
      }
      <details class="small muted">
        <summary>ajustar as fases</summary>
        <label
          >dívida cara a partir de
          <input
            class="num"
            [value]="v.pct"
            (change)="setNumber('expensiveRatePct', $any($event.target).value)"
          />
          % ao mês</label
        >
        <label
          >reserva de
          <input
            class="num"
            [value]="v.months"
            (change)="setNumber('reserveMonths', $any($event.target).value)"
          />
          meses de gastos</label
        >
      </details>
    </div>

    @if (v.plan.order.length) {
      <div class="block">
        <div class="row start">
          <label
            >Pagar a mais por mês
            <input
              class="num"
              placeholder="R$ extra"
              [value]="v.extraText"
              (change)="setExtra($any($event.target).value)"
          /></label>
          <select
            aria-label="Ordem de pagamento"
            (change)="setStrategy($any($event.target).value)"
          >
            <option
              value="avalanche"
              [selected]="v.strategy === 'avalanche'"
            >
              Maior juro primeiro (economiza mais)
            </option>
            <option
              value="snowball"
              [selected]="v.strategy === 'snowball'"
            >
              Menor dívida primeiro (vitórias rápidas)
            </option>
          </select>
        </div>
        @if (v.needsBalance) {
          <p class="small warn">
            Há dívida antiga sem saldo atual confirmado: informe em "Minhas dívidas" para
            o plano ficar certo.
          </p>
        }
        <div class="scroll">
          <table class="small">
            <tr>
              <th>Ordem</th>
              <th>Pagar neste mês</th>
              <th>Quita em</th>
            </tr>
            @for (d of v.plan.order; track d.id; let i = $index) {
              <tr>
                <td>{{ i + 1 }}. {{ d.name }}</td>
                <td>{{ brl(v.plan.thisMonth[d.id] ?? 0) }}</td>
                <td>{{ v.plan.endOf[d.id] ? short(v.plan.endOf[d.id]) : 'nunca' }}</td>
              </tr>
            }
          </table>
        </div>
        @if (v.plan.months === null) {
          <p class="warn">
            Com {{ brl(v.plan.budgetCents) }} por mês as dívidas não acabam: os juros são
            maiores. Vale negociar ou pagar mais.
          </p>
        } @else {
          <p>
            Livre das dívidas em
            <strong class="accent">{{ short(v.plan.endMonth!) }}</strong> · juros até lá
            {{ brl(v.plan.totalInterestCents) }}
            @if (v.plan.savedInterestCents > 0) {
              ·
              <span class="accent"
                >economiza {{ brl(v.plan.savedInterestCents) }} com o extra</span
              >
            }
          </p>
        }
        <details class="small muted">
          <summary>como calculei</summary>
          <p>
            Por mês: {{ brl(v.plan.budgetCents) }} (parcelas + extra). Cada mês soma os
            juros ao saldo, paga as parcelas e manda a sobra para a primeira da ordem.
          </p>
          <div class="scroll">
            <table>
              <tr>
                <th>Mês · dívida</th>
                <th>Juros</th>
                <th>Pago</th>
                <th>Saldo</th>
              </tr>
              @for (r of v.rows; track r.key) {
                <tr>
                  <td>{{ r.label }}</td>
                  <td>{{ brl(r.interest) }}</td>
                  <td>{{ brl(r.paid) }}</td>
                  <td>{{ brl(r.balance) }}</td>
                </tr>
              }
            </table>
          </div>
          @if (v.plan.rows.length > v.maxRows) {
            <p>Mostrando os primeiros {{ v.maxRows }} meses.</p>
          }
        </details>
      </div>
    }
  `,
  styleUrl: './finance-debt.scss',
})
export class FinanceDebtPlanComponent {
  private _fin = inject(FinanceService);
  readonly brl = formatBRL;
  readonly short = monthShort;

  readonly view = computed(() => {
    const cfg = this._fin.cfg();
    const all = this._fin.allTxs();
    const prefs = cfg.debtPlan ?? {};
    const debts = validDebts(cfg.debts);
    const month = monthOf(this._fin.today());
    const plan = debtPlanFor(debts, prefs, month);
    const next = addMonths(month, 1);
    const f = forecastMonth(
      next,
      all,
      cfg.recurring,
      cfg.expectedIncomeCents,
      debtForecast(debts, cfg.recurring, all, next, month),
    );
    // o custo de vida da reserva não inclui as dívidas, que terão acabado
    const cost = f.fixedOutCents + f.installmentsCents + f.variableCents;
    const goal = validGoals(cfg.goals).find((g) =>
      normalizeWord(g.name).includes('reserva'),
    );
    const account = cfg.accounts.find((a) => a.id === goal?.accountId);
    const saved = !goal
      ? 0
      : account
        ? Math.max(0, accountBalance(account, all, this._fin.today()))
        : goalSaved(goal);
    const pct = prefs.expensiveRatePct ?? DEFAULT_EXPENSIVE_PCT;
    const months = prefs.reserveMonths ?? DEFAULT_RESERVE_MONTHS;
    const name = new Map(debts.map((d) => [d.id, d.name]));
    return {
      plan,
      pct,
      months,
      cost,
      saved,
      hasGoal: !!goal,
      phase: phaseView(debts, pct, months, cost, saved),
      toReserve: debts
        .filter((d) => !d.balanceCents && d.freedTo === 'reserve')
        .reduce((s, d) => s + d.paymentCents, 0),
      extraText: prefs.extraCents
        ? (prefs.extraCents / 100).toFixed(2).replace('.', ',')
        : '',
      strategy: prefs.strategy ?? 'avalanche',
      needsBalance: debts.some(
        (d) => d.monthlyRatePct > 0 && d.balanceCents > 0 && !d.interestMonth,
      ),
      maxRows: MAX_ROWS,
      rows: plan.rows.slice(0, MAX_ROWS).flatMap((r) =>
        r.items.map((i) => ({
          key: `${r.month}|${i.id}`,
          label: `${monthShort(r.month)} · ${name.get(i.id)}`,
          interest: i.interestCents,
          paid: i.paidCents,
          balance: i.balanceCents,
        })),
      ),
    };
  });

  setExtra(raw: string): void {
    this._save({ extraCents: Math.max(0, parseMoneyToCents(raw) ?? 0) });
  }

  setStrategy(value: string): void {
    this._save({ strategy: value === 'snowball' ? 'snowball' : 'avalanche' });
  }

  setNumber(key: 'expensiveRatePct' | 'reserveMonths', raw: string): void {
    const n = Number(raw.trim().replace(',', '.'));
    if (Number.isFinite(n) && n > 0 && n <= 100) this._save({ [key]: n });
  }

  createReserve(targetCents: number): void {
    const cfg = this._fin.cfg();
    this._fin.saveCfg({
      ...cfg,
      goals: [
        ...(cfg.goals ?? []),
        { id: newFinanceId(), name: 'Reserva de emergência', targetCents, moves: [] },
      ],
    });
  }

  private _save(change: FinanceDebtPlanCfg): void {
    const cfg = this._fin.cfg();
    this._fin.saveCfg({ ...cfg, debtPlan: { ...cfg.debtPlan, ...change } });
  }
}
