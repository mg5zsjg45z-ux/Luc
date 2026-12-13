import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { FinanceService } from './finance.service';
import { FinanceLockService } from './finance-lock.service';
import { cardBill, formatBRL, monthOf } from './finance-calc.util';
import { monthOccurrences } from './finance-recurring.util';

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

  readonly items = computed(() => {
    // The finance PIN is tab-scoped. Never expose financial details or counts
    // outside that tab on a device with the PIN configured.
    if (this._lock.hasPin() || !this._fin.isLoaded()) return [];
    const days = new Set(this.days());
    const months = new Set([...days].map(monthOf));
    const cfg = this._fin.cfg();
    const all = this._fin.allTxs();
    const today = this._fin.today();
    const items: { key: string; date: string; label: string; amountCents: number }[] = [];

    for (const month of months) {
      for (const o of monthOccurrences(cfg.recurring, month, all)) {
        if (o.paid || o.r.kind !== 'out' || !days.has(o.date)) continue;
        items.push({
          key: `recurring|${o.r.id}|${o.date}`,
          date: o.date,
          label: o.r.desc,
          amountCents: o.amountCents,
        });
      }
      for (const card of cfg.accounts) {
        if (card.type !== 'card' || card.archived) continue;
        const bill = cardBill(card, month, all, today);
        if (bill.pendingCents <= 0 || !days.has(bill.dueDate)) continue;
        items.push({
          key: `bill|${card.id}|${month}`,
          date: bill.dueDate,
          label: `Fatura ${card.name}`,
          amountCents: bill.pendingCents,
        });
      }
    }
    return items.sort((a, b) => a.date.localeCompare(b.date));
  });
}
