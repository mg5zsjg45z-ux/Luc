import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
} from '@angular/core';
import { FinanceService } from './finance.service';
import { formatBRL } from './finance-calc.util';
import { validDebts } from './finance-debts.util';
import { MonthSnapshot, monthReview, monthShort } from './finance-plan.util';

const LINES: { key: keyof Omit<MonthSnapshot, 'month'>; label: string; up: boolean }[] = [
  { key: 'incomeCents', label: 'Renda', up: true },
  { key: 'spentCents', label: 'Gastos', up: false },
  { key: 'debtCents', label: 'Dívida total', up: false },
  { key: 'interestCents', label: 'Juros pagos', up: false },
  { key: 'netWorthCents', label: 'Patrimônio', up: true },
];

/** Revisão do mês, comparando com o anterior. */
@Component({
  selector: 'finance-review',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @let v = view();
    <h3>Revisão do mês</h3>
    <div class="scroll">
      <table class="small">
        <tr>
          <th></th>
          <th>{{ v.previous }}</th>
          <th>{{ v.current }}</th>
          <th>mudou</th>
        </tr>
        @for (l of v.lines; track l.label) {
          <tr>
            <td>{{ l.label }}</td>
            <td>{{ brl(l.before) }}</td>
            <td>{{ brl(l.now) }}</td>
            <td
              [class.accent]="l.good"
              [class.warn]="l.bad"
            >
              {{ l.delta > 0 ? '+' : '' }}{{ brl(l.delta) }}
            </td>
          </tr>
        }
      </table>
    </div>
    <p class="muted small">
      Renda e gastos vêm dos lançamentos; dívida e juros, dos pagamentos registrados
      (meses passados são estimados); patrimônio é contas menos dívidas.
    </p>
  `,
  styleUrl: './finance-debt.scss',
})
export class FinanceReviewComponent {
  readonly month = input.required<string>();
  private _fin = inject(FinanceService);
  readonly brl = formatBRL;

  readonly view = computed(() => {
    const cfg = this._fin.cfg();
    const r = monthReview(
      validDebts(cfg.debts),
      cfg.accounts,
      this._fin.allTxs(),
      this.month(),
      this._fin.today(),
    );
    return {
      previous: monthShort(r.previous.month),
      current: monthShort(r.current.month),
      lines: LINES.map(({ key, label, up }) => {
        const before = r.previous[key];
        const now = r.current[key];
        const delta = now - before;
        const rose = delta > 0;
        return {
          label,
          before,
          now,
          delta,
          good: !!delta && rose === up,
          bad: !!delta && rose !== up,
        };
      }),
    };
  });
}
