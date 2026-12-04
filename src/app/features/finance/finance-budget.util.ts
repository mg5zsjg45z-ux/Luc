import { BudgetGroup, FinanceCategory, FinanceCfg, FinanceTx } from './finance.model';
import { addMonths, byCategory, daysInMonth, sumKind } from './finance-calc.util';
import { realTxsOfMonth } from './finance-ledger.util';

/** Limite mensal da categoria (semanal vira ×dias/7; anual ÷12), com ajustes do mês. */
export const monthlyBudget = (
  cfg: FinanceCfg,
  month: string,
  cat: FinanceCategory,
): number => {
  const override = cfg.budgetByMonth?.[month]?.[cat.id];
  if (override !== undefined) return override;
  const base = cat.budgetCents ?? 0;
  switch (cat.budgetPeriod) {
    case 'week':
      return Math.round((base * daysInMonth(month)) / 7);
    case 'year':
      return Math.round(base / 12);
    default:
      return base;
  }
};

export interface BudgetLine {
  cat: FinanceCategory;
  budget: number;
  spent: number;
  /** Envelope: sobra do mês anterior que entra neste mês (nunca negativa). */
  carry: number;
  /** budget + carry - spent. */
  available: number;
  pct: number;
  /** Maior aviso já atingido (50/75/90/100) ou null. */
  alert: number | null;
}

const ALERTS_DEFAULT: number[] = [];

export const alertReached = (pct: number, levels: number[]): number | null => {
  const hit = [...levels].sort((a, b) => b - a).find((l) => pct >= l);
  return hit ?? null;
};

/** Sobra acumulada (só positiva) dos meses anteriores, até 12 meses para trás. */
const carryInto = (
  cfg: FinanceCfg,
  month: string,
  cat: FinanceCategory,
  txs: FinanceTx[],
): number => {
  let carry = 0;
  // Só conta meses a partir do primeiro lançamento: antes disso o orçamento não existia na prática.
  const first = txs.reduce(
    (min, t) => (t.date.slice(0, 7) < min ? t.date.slice(0, 7) : min),
    month,
  );
  for (let k = 12; k >= 1; k--) {
    const m = addMonths(month, -k);
    if (m < first) continue;
    const spent = byCategory(realTxsOfMonth(txs, m))[cat.id] ?? 0;
    carry = Math.max(0, monthlyBudget(cfg, m, cat) + carry - spent);
  }
  return carry;
};

export const budgetLines = (
  cfg: FinanceCfg,
  month: string,
  txs: FinanceTx[],
): BudgetLine[] => {
  const spentBy = byCategory(realTxsOfMonth(txs, month));
  const useCarry = cfg.budget?.method === 'envelope';
  const levels = cfg.budget?.alertAt ?? ALERTS_DEFAULT;
  return cfg.categories
    .filter((c) => !c.isIncome && (monthlyBudget(cfg, month, c) > 0 || spentBy[c.id]))
    .map((cat) => {
      const budget = monthlyBudget(cfg, month, cat);
      const spent = spentBy[cat.id] ?? 0;
      const carry = useCarry ? carryInto(cfg, month, cat, txs) : 0;
      const limit = budget + carry;
      const pct = limit > 0 ? Math.round((spent * 100) / limit) : spent > 0 ? 999 : 0;
      return {
        cat,
        budget,
        spent,
        carry,
        available: limit - spent,
        pct,
        alert: alertReached(pct, levels),
      };
    });
};

/** Base zero: renda esperada menos tudo que já tem destino. Negativo = destinou demais. */
export const unassignedCents = (
  cfg: FinanceCfg,
  month: string,
  incomeCents: number,
): number =>
  incomeCents -
  cfg.categories
    .filter((c) => !c.isIncome)
    .reduce((s, c) => s + monthlyBudget(cfg, month, c), 0);

export const DEFAULT_503020 = { needs: 50, wants: 30, saving: 20 };

export interface GroupLine {
  group: BudgetGroup;
  targetCents: number;
  spentCents: number;
}

/** 50/30/20 com percentuais editáveis; categoria sem grupo conta como desejo. */
export const rule503020 = (
  cfg: FinanceCfg,
  month: string,
  incomeCents: number,
  txs: FinanceTx[],
): GroupLine[] => {
  const pc = cfg.budget?.percents ?? DEFAULT_503020;
  const spentBy = byCategory(realTxsOfMonth(txs, month));
  const total = (g: BudgetGroup): number =>
    cfg.categories
      .filter((c) => !c.isIncome && (c.group ?? 'wants') === g)
      .reduce((s, c) => s + (spentBy[c.id] ?? 0), 0);
  return (['needs', 'wants', 'saving'] as BudgetGroup[]).map((group) => ({
    group,
    targetCents: Math.round((incomeCents * pc[group]) / 100),
    spentCents: total(group),
  }));
};

export type BudgetMoveResult =
  | { ok: true; cfg: FinanceCfg }
  | { ok: false; reason: string };

/** Move valor entre categorias só neste mês; o total do orçamento não muda. */
export const moveBudget = (
  cfg: FinanceCfg,
  month: string,
  fromId: string,
  toId: string,
  cents: number,
): BudgetMoveResult => {
  const from = cfg.categories.find((c) => c.id === fromId);
  const to = cfg.categories.find((c) => c.id === toId);
  if (!from || !to || fromId === toId || cents <= 0) {
    return {
      ok: false,
      reason: 'Escolha duas categorias diferentes e um valor maior que zero.',
    };
  }
  const fromBudget = monthlyBudget(cfg, month, from);
  if (cents > fromBudget) {
    return {
      ok: false,
      reason: 'A categoria de origem não tem esse valor no orçamento.',
    };
  }
  const cur = { ...(cfg.budgetByMonth?.[month] ?? {}) };
  cur[fromId] = fromBudget - cents;
  cur[toId] = monthlyBudget(cfg, month, to) + cents;
  return {
    ok: true,
    cfg: { ...cfg, budgetByMonth: { ...(cfg.budgetByMonth ?? {}), [month]: cur } },
  };
};

/** Copia os limites efetivos de um mês para outro (modelo de orçamento). */
export const copyBudget = (
  cfg: FinanceCfg,
  fromMonth: string,
  toMonth: string,
): FinanceCfg => {
  const copy: Record<string, number> = {};
  for (const c of cfg.categories) {
    if (!c.isIncome) copy[c.id] = monthlyBudget(cfg, fromMonth, c);
  }
  return {
    ...cfg,
    budgetByMonth: { ...(cfg.budgetByMonth ?? {}), [toMonth]: copy },
  };
};

export const incomeOf = (txs: FinanceTx[], month: string): number =>
  sumKind(realTxsOfMonth(txs, month), 'in');
