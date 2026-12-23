import { computed, Signal } from '@angular/core';
import { FinanceService } from './finance.service';
import { FinanceLockService } from './finance-lock.service';
import { cardBill, monthOf } from './finance-calc.util';
import { monthOccurrences } from './finance-recurring.util';
import { validDebts } from './finance-debts.util';
import { debtDues } from './finance-plan.util';

export interface FinanceScheduleDue {
  key: string;
  date: string;
  label: string;
  amountCents: number;
}

export const createFinanceScheduleDues = (
  daysToShow: Signal<string[]>,
  fin: FinanceService,
  lock: FinanceLockService,
): Signal<FinanceScheduleDue[]> =>
  computed(() => {
    // The finance PIN is tab-scoped. Never expose financial details or counts
    // outside that tab on a device with the PIN configured.
    if (lock.hasPin() || !fin.isLoaded()) return [];
    const days = new Set(daysToShow());
    const months = new Set([...days].map(monthOf));
    const cfg = fin.cfg();
    const all = fin.allTxs();
    const today = fin.today();
    const items: FinanceScheduleDue[] = [];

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
    const debts = validDebts(cfg.debts);
    for (const month of months) {
      for (const due of debtDues(debts, cfg.recurring, all, month, today)) {
        if (due.paid || !days.has(due.date)) continue;
        if (items.some((i) => i.key === due.key)) continue;
        items.push({
          key: due.key,
          date: due.date,
          label: due.label,
          amountCents: due.amountCents,
        });
      }
    }
    return items.sort((a, b) => a.date.localeCompare(b.date));
  });
