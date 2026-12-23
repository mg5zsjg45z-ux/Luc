import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { FinanceService } from './finance.service';
import { addMonths, forecastMonth, formatBRL, monthOf } from './finance-calc.util';
import { validDebts } from './finance-debts.util';
import { debtForecast } from './finance-debt-links.util';
import { monthOccurrences } from './finance-recurring.util';
import { monthShort } from './finance-plan.util';

/** "Quanto sobra": renda menos contas, parcelas e gastos médios, com a conta à vista. */
@Component({
  selector: 'finance-surplus',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatIconModule],
  template: `
    @let v = view();
    <div class="card">
      <button
        mat-button
        (click)="open.set(!open())"
      >
        Quanto sobra em {{ v.label }} · {{ brl(v.left) }}
        <mat-icon>{{ open() ? 'expand_less' : 'expand_more' }}</mat-icon>
      </button>
      @if (open()) {
        <div
          class="big"
          [class.warn]="v.left < 0"
        >
          {{ brl(v.left) }}
        </div>
        <div class="row block">
          <span
            >Renda esperada <span class="muted small">{{ v.incomeFrom }}</span></span
          >
          <span>{{ brl(v.f.incomeCents) }}</span>
        </div>
        <div class="row block">
          <span>− Contas fixas</span>
          <span>{{ brl(v.f.fixedOutCents) }}</span>
        </div>
        @for (o of v.fixed; track $index) {
          <div class="muted small">· {{ o.r.desc }}: {{ brl(o.amountCents) }}</div>
        }
        <div class="row block">
          <span>− Parcelas de compras já lançadas</span>
          <span>{{ brl(v.f.installmentsCents) }}</span>
        </div>
        <div class="row block">
          <span>− Parcelas de dívidas</span>
          <span>{{ brl(v.f.debtsCents) }}</span>
        </div>
        @for (l of v.debts; track l.debt.id) {
          <div class="muted small">
            · {{ l.debt.name }}: {{ brl(l.totalCents) }}
            @if (l.coveredBy) {
              (já nas contas fixas como "{{ l.coveredBy }}")
            }
          </div>
        }
        <div class="row block">
          <span
            >− Gastos médios
            <span class="muted small"
              >média dos últimos 3 meses, sem fixas e parcelas</span
            ></span
          >
          <span>{{ brl(v.f.variableCents) }}</span>
        </div>
      }
    </div>
  `,
  styleUrl: './finance-debt.scss',
})
export class FinanceSurplusComponent {
  private _fin = inject(FinanceService);
  readonly brl = formatBRL;
  readonly open = signal(false);

  readonly view = computed(() => {
    const cfg = this._fin.cfg();
    const all = this._fin.allTxs();
    const current = monthOf(this._fin.today());
    const month = addMonths(current, 1);
    const plan = debtForecast(validDebts(cfg.debts), cfg.recurring, all, month, current);
    const f = forecastMonth(month, all, cfg.recurring, cfg.expectedIncomeCents, plan);
    return {
      f,
      label: monthShort(month),
      left: f.incomeCents - f.totalOutCents,
      incomeFrom: cfg.expectedIncomeCents
        ? '(a informada nos ajustes)'
        : '(média dos últimos meses)',
      fixed: monthOccurrences(cfg.recurring, month, []).filter((o) => o.r.kind === 'out'),
      debts: plan.lines,
    };
  });
}
