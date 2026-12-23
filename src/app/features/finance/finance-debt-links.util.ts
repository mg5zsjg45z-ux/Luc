/**
 * Ligação das dívidas com o resto das Finanças: contas, lançamentos e contas
 * fixas. Nada aqui altera lançamentos; só lê, calcula e aponta o que perguntar.
 */

import {
  FinanceAccount,
  FinanceDebt,
  FinanceRecurring,
  FinanceTx,
} from './finance.model';
import { addMonths, monthOf, normalizeWord } from './finance-calc.util';
import { accountBalance } from './finance-ledger.util';
import { interestDue } from './finance-debts.util';
import { monthOccurrences } from './finance-recurring.util';

/** Palavras comuns demais para dizer que dois nomes são a mesma coisa. */
const GENERIC = new Set(
  'parcela pagamento divida fatura cartao credito emprestimo financiamento banco conta para com'.split(
    ' ',
  ),
);

const words = (s: string): string[] =>
  normalizeWord(s)
    .split(' ')
    .filter((w) => w.length >= 3 && !GENERIC.has(w));

export const similarName = (a: string, b: string): boolean => {
  if (normalizeWord(a) === normalizeWord(b)) return true;
  const other = new Set(words(b));
  return words(a).some((w) => other.has(w));
};

// ---- patrimônio ------------------------------------------------------------

/** Quanto se deve no cartão até `upTo` (saldo negativo), 0 se arquivado. */
const cardOwed = (card: FinanceAccount, txs: FinanceTx[], upTo?: string): number =>
  card.archived ? 0 : Math.max(0, -accountBalance(card, txs, upTo));

/** Cartão que esta dívida parece repetir, enquanto o usuário não responde. */
export const cardQuestion = (
  d: FinanceDebt,
  accounts: FinanceAccount[],
  txs: FinanceTx[],
  upTo?: string,
): FinanceAccount | null => {
  if (d.cardId !== undefined || !d.balanceCents) return null;
  const owing = accounts.filter((a) => a.type === 'card' && cardOwed(a, txs, upTo) > 0);
  return (
    owing.find((a) => similarName(d.name, a.name)) ??
    owing.find((a) => cardOwed(a, txs, upTo) === d.balanceCents) ??
    (/cartao|fatura/.test(normalizeWord(d.name)) ? (owing[0] ?? null) : null)
  );
};

/** Saldo da dívida no fim de `date`: desfaz os pagamentos feitos depois. */
export const debtBalanceAt = (d: FinanceDebt, date: string): number =>
  Math.max(
    0,
    (d.payments ?? [])
      .filter((p) => p.date > date)
      .reduce((s, p) => s + p.amountCents - (p.interestCents ?? 0), d.balanceCents),
  );

export interface DebtNetLine {
  debt: FinanceDebt;
  balanceCents: number;
  /** Parte que já está no saldo negativo do cartão e não é descontada de novo. */
  inCardCents: number;
  /** O que sai do patrimônio além das contas. */
  deductedCents: number;
  /** Preenchido quando falta o usuário dizer se é a fatura deste cartão. */
  ask: FinanceAccount | null;
}

export const debtNetWorth = (
  debts: FinanceDebt[],
  accounts: FinanceAccount[],
  txs: FinanceTx[],
  upTo?: string,
): { totalCents: number; lines: DebtNetLine[] } => {
  const free = new Map(
    accounts.filter((a) => a.type === 'card').map((a) => [a.id, cardOwed(a, txs, upTo)]),
  );
  const lines: DebtNetLine[] = [];
  for (const d of debts) {
    const balanceCents = upTo ? debtBalanceAt(d, upTo) : d.balanceCents;
    if (!balanceCents) continue;
    const ask = cardQuestion(d, accounts, txs);
    let inCardCents = 0;
    if (d.cardId) {
      inCardCents = Math.min(balanceCents, free.get(d.cardId) ?? 0);
      free.set(d.cardId, (free.get(d.cardId) ?? 0) - inCardCents);
    }
    lines.push({
      debt: d,
      balanceCents,
      inCardCents,
      deductedCents: ask ? 0 : balanceCents - inCardCents,
      ask,
    });
  }
  return { totalCents: lines.reduce((s, l) => s + l.deductedCents, 0), lines };
};

// ---- lançamento do pagamento -----------------------------------------------

export const linkedTxIds = (debts: FinanceDebt[]): Set<string> =>
  new Set(
    debts.flatMap((d) => (d.payments ?? []).flatMap((p) => (p.txId ? [p.txId] : []))),
  );

export const createdTxIds = (debts: FinanceDebt[]): Set<string> =>
  new Set(
    debts.flatMap((d) =>
      (d.payments ?? []).flatMap((p) => (p.txId && p.txCreated ? [p.txId] : [])),
    ),
  );

const dayDiff = (a: string, b: string): number =>
  Math.abs(Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000;

/**
 * Lançamentos que podem ser este pagamento: mesmo valor, no mesmo mês ou a até
 * 10 dias, ainda não ligados a outro pagamento. O usuário confirma qual é.
 */
export const findPaymentMatches = (
  txs: FinanceTx[],
  debts: FinanceDebt[],
  d: FinanceDebt,
  date: string,
  amountCents: number,
): FinanceTx[] => {
  const used = linkedTxIds(debts);
  return txs
    .filter(
      (t) =>
        !used.has(t.id) &&
        !t.isAdjustment &&
        t.amountCents === amountCents &&
        (t.kind === 'out' ||
          (t.kind === 'transfer' && !!d.cardId && t.toAccountId === d.cardId)) &&
        (monthOf(t.date) === monthOf(date) || dayDiff(t.date, date) <= 10),
    )
    .sort((a, b) => dayDiff(a.date, date) - dayDiff(b.date, date))
    .slice(0, 5);
};

// ---- parcelas do mês -------------------------------------------------------

export interface RecurringQuestion {
  r: FinanceRecurring;
  /** Valor e nome batem: conta como a mesma até o usuário responder. */
  sure: boolean;
}

/** Conta fixa do mês que pode ser a parcela, enquanto o usuário não responde. */
export const recurringQuestion = (
  d: FinanceDebt,
  recurring: FinanceRecurring[],
  month: string,
): RecurringQuestion | null => {
  if (d.recurringId !== undefined || !d.balanceCents) return null;
  const inMonth = monthOccurrences(recurring, month, [])
    .filter((o) => o.r.kind === 'out')
    .map((o) => ({
      r: o.r,
      amount: o.amountCents === d.paymentCents,
      name: similarName(d.name, o.r.desc),
    }));
  const both = inMonth.find((x) => x.amount && x.name);
  if (both) return { r: both.r, sure: true };
  const one = inMonth.find((x) => x.amount || x.name);
  return one ? { r: one.r, sure: false } : null;
};

export interface DebtMonthLine {
  debt: FinanceDebt;
  /** Parcela do mês (ou o que já foi pago, se foi mais). */
  totalCents: number;
  /** Parte que já aparece no gasto do mês ou nas contas fixas. */
  countedCents: number;
  reserveCents: number;
  /** Nome da conta fixa ou do lançamento que já cobre a parcela. */
  coveredBy?: string;
}

export interface DebtPlan {
  lines: DebtMonthLine[];
  /** Total das parcelas que ainda precisa ser separado. */
  totalCents: number;
  reserveCents: number;
  /** Lançamentos que são parcelas: ficam fora da média de gastos. */
  excludeTxIds: Set<string>;
}

const planOf = (
  lines: DebtMonthLine[],
  excludeTxIds: Set<string>,
  totalCents: number,
): DebtPlan => ({
  lines,
  totalCents,
  reserveCents: lines.reduce((s, l) => s + l.reserveCents, 0),
  excludeTxIds,
});

/** Lançamentos ligados a pagamentos e os com valor e nome de uma parcela. */
const installmentTxIds = (debts: FinanceDebt[], txs: FinanceTx[]): Set<string> => {
  const ids = linkedTxIds(debts);
  for (const t of txs) {
    if (t.kind !== 'out' || t.recurringId) continue;
    if (
      debts.some((d) => d.paymentCents === t.amountCents && similarName(d.name, t.desc))
    ) {
      ids.add(t.id);
    }
  }
  return ids;
};

export const fixedFor = (
  d: FinanceDebt,
  recurring: FinanceRecurring[],
  month: string,
): { desc: string; cents: number } | null => {
  const q = recurringQuestion(d, recurring, month);
  const id = d.recurringId || (q?.sure ? q.r.id : '');
  if (!id) return null;
  const occ = monthOccurrences(recurring, month, []).filter((o) => o.r.id === id);
  return occ.length
    ? { desc: occ[0].r.desc, cents: occ.reduce((s, o) => s + o.amountCents, 0) }
    : null;
};

/**
 * Quanto separar das dívidas no mês corrente: parcela menos o que já está no
 * gasto (lançamentos) ou nas contas fixas, para não contar duas vezes.
 */
export const debtMonthPlan = (
  debts: FinanceDebt[],
  recurring: FinanceRecurring[],
  txs: FinanceTx[],
  month: string,
): DebtPlan => {
  const byId = new Map(txs.map((t) => [t.id, t]));
  const used = linkedTxIds(debts);
  const lines: DebtMonthLine[] = [];
  let totalOutCents = 0;
  for (const d of debts) {
    const paid = (d.payments ?? []).filter((p) => monthOf(p.date) === month);
    const paidCents = paid.reduce((s, p) => s + p.amountCents, 0);
    const due = d.balanceCents
      ? Math.min(d.paymentCents, d.balanceCents + interestDue(d, month))
      : 0;
    const totalCents = Math.max(due, paidCents);
    if (!totalCents) continue;
    let countedCents = 0;
    let coveredBy: string | undefined;
    for (const p of paid) {
      const t = p.txId ? byId.get(p.txId) : undefined;
      if (t?.kind === 'out') countedCents += t.amountCents;
    }
    const fixed = fixedFor(d, recurring, month);
    if (fixed) {
      countedCents = Math.max(countedCents, fixed.cents);
      coveredBy = fixed.desc;
    } else if (countedCents < totalCents) {
      const manual = txs.find(
        (t) =>
          !used.has(t.id) &&
          !t.recurringId &&
          t.kind === 'out' &&
          monthOf(t.date) === month &&
          t.amountCents === d.paymentCents &&
          similarName(d.name, t.desc),
      );
      // Um pagamento sem lançamento e este lançamento são o mesmo dinheiro.
      if (manual) {
        used.add(manual.id);
        countedCents += manual.amountCents;
        coveredBy = manual.desc;
      }
    }
    totalOutCents += Math.max(0, totalCents - (fixed?.cents ?? 0));
    lines.push({
      debt: d,
      totalCents,
      countedCents: Math.min(countedCents, totalCents),
      reserveCents: Math.max(0, totalCents - countedCents),
      ...(coveredBy ? { coveredBy } : {}),
    });
  }
  return planOf(lines, installmentTxIds(debts, txs), totalOutCents);
};

/**
 * Parcelas de um mês futuro: segue cada dívida pagando a parcela desde o mês
 * atual, com os juros, até quitar.
 */
export const debtForecast = (
  debts: FinanceDebt[],
  recurring: FinanceRecurring[],
  txs: FinanceTx[],
  month: string,
  currentMonth: string,
): DebtPlan => {
  const lines: DebtMonthLine[] = [];
  for (const d of debts) {
    let bal = d.balanceCents;
    let installment = 0;
    let seen = d.interestMonth;
    const paidNow = (d.payments ?? [])
      .filter((p) => monthOf(p.date) === currentMonth)
      .reduce((s, p) => s + p.amountCents, 0);
    for (let m = currentMonth, i = 0; m <= month && i < 600; m = addMonths(m, 1), i++) {
      bal += interestDue({ ...d, balanceCents: bal, interestMonth: seen }, m);
      if (seen && m > seen) seen = m;
      const already = m === currentMonth ? paidNow : 0;
      installment = Math.min(Math.max(0, d.paymentCents - already), bal);
      bal -= installment;
    }
    if (!installment) continue;
    const fixed = fixedFor(d, recurring, month);
    lines.push({
      debt: d,
      totalCents: installment,
      countedCents: Math.min(installment, fixed?.cents ?? 0),
      reserveCents: Math.max(0, installment - (fixed?.cents ?? 0)),
      ...(fixed ? { coveredBy: fixed.desc } : {}),
    });
  }
  return planOf(
    lines,
    installmentTxIds(debts, txs),
    lines.reduce((sum, l) => sum + l.reserveCents, 0),
  );
};
