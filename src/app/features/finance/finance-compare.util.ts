import { FinanceAccount, FinanceDebt, FinanceTx } from './finance.model';
import { debtNetWorth } from './finance-debt-links.util';
import { addMonths, daysInMonth, monthOf } from './finance-calc.util';
import { netWorthCents, realTxsOfMonth } from './finance-ledger.util';
import { categoryParts } from './finance-splits.util';

export interface CategoryCompareRow {
  categoryId: string;
  current: number;
  previous: number;
  /** current - previous, em centavos (positivo = gastou mais). */
  delta: number;
}

/** Gasto por categoria no mês × mês anterior (só despesas reais, sem transferências). */
export const compareCategories = (
  txs: FinanceTx[],
  month: string,
): CategoryCompareRow[] => {
  const sum = (m: string): Map<string, number> => {
    const out = new Map<string, number>();
    for (const t of realTxsOfMonth(txs, m)) {
      if (t.kind !== 'out' || t.isAdjustment) continue;
      for (const part of categoryParts(t)) {
        out.set(part.categoryId, (out.get(part.categoryId) ?? 0) + part.amountCents);
      }
    }
    return out;
  };
  const cur = sum(month);
  const prev = sum(addMonths(month, -1));
  const ids = new Set([...cur.keys(), ...prev.keys()]);
  return [...ids]
    .map((categoryId) => {
      const current = cur.get(categoryId) ?? 0;
      const previous = prev.get(categoryId) ?? 0;
      return { categoryId, current, previous, delta: current - previous };
    })
    .sort((a, b) => Math.max(b.current, b.previous) - Math.max(a.current, a.previous));
};

export interface NetWorthPoint {
  month: string;
  cents: number;
}

/** Patrimônio no último dia de cada um dos `count` meses que terminam em `endMonth`. */
export const netWorthSeries = (
  accounts: FinanceAccount[],
  txs: FinanceTx[],
  endMonth: string,
  count = 6,
  debts: FinanceDebt[] = [],
): NetWorthPoint[] => {
  const points: NetWorthPoint[] = [];
  for (let k = count - 1; k >= 0; k--) {
    const month = addMonths(endMonth, -k);
    const last = `${month}-${String(daysInMonth(month)).padStart(2, '0')}`;
    const owed = debtNetWorth(debts, accounts, txs, last).totalCents;
    points.push({
      month: monthOf(last),
      cents: netWorthCents(accounts, txs, last) - owed,
    });
  }
  return points;
};
