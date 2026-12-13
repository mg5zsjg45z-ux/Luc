import {
  ChangeDetectionStrategy,
  Component,
  inject,
  input,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { FinanceService } from './finance.service';
import { FinanceLockService } from './finance-lock.service';
import { formatBRL } from './finance-calc.util';
import { createFinanceScheduleDues } from './finance-schedule-dues.util';

@Component({
  selector: 'finance-schedule-dues',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink],
  template: `
    @if (items(); as pending) {
      @if (pending.length) {
        <details>
          <summary>Vencimentos financeiros ({{ pending.length }})</summary>
          <ul>
            @for (item of pending; track item.key) {
              <li>
                {{ item.date.slice(8, 10) }}/{{ item.date.slice(5, 7) }} ·
                {{ item.label }} · {{ brl(item.amountCents) }}
              </li>
            }
          </ul>
          <a routerLink="/financas">Abrir Finanças</a>
        </details>
      }
    }
  `,
  styles: [
    `
      details {
        padding: var(--s) var(--s2);
        border-bottom: 1px solid var(--divider-color);
      }
      summary {
        cursor: pointer;
      }
      ul {
        margin: var(--s) 0;
        max-height: 12em;
        overflow-y: auto;
        overflow-wrap: anywhere;
      }
    `,
  ],
})
export class FinanceScheduleDuesComponent {
  readonly days = input.required<string[]>();
  private readonly _fin = inject(FinanceService);
  private readonly _lock = inject(FinanceLockService);
  readonly brl = formatBRL;

  readonly items = createFinanceScheduleDues(this.days, this._fin, this._lock);
}
