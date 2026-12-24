/**
 * Plano de dívidas: vencimentos, ordem de pagamento, negociação, fases e
 * revisão do mês. Só calcula; nenhuma função altera lançamentos.
 */

import {
  FinanceAccount,
  FinanceDebt,
  FinanceRecurring,
  FinanceTx,
} from './finance.model';
import { addMonths, dateInMonth, monthOf, sumKind } from './finance-calc.util';
import { netWorthCents, realTxsOfMonth } from './finance-ledger.util';
import { interestDue, payoff } from './finance-debts.util';
import { debtBalanceAt, debtNetWorth, fixedFor } from './finance-debt-links.util';

const MONTH_NAMES = 'jan fev mar abr mai jun jul ago set out nov dez'.split(' ');
/** "2027-09" → "set/27". */
export const monthShort = (month: string): string =>
  `${MONTH_NAMES[Number(month.slice(5, 7)) - 1]}/${month.slice(2, 4)}`;

const DAY_MS = 86_400_000;
const daysBetween = (a: string, b: string): number =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY_MS);

// ---- vencimento e situação ---------------------------------------------------

export type DebtStatus = 'ok' | 'late' | 'negotiated' | 'paid';

export interface DebtState {
  status: DebtStatus;
  lateDays: number;
  nextDue: string | null;
  /** Parcelas restantes: a informada ou a calculada; null se nunca quita. */
  left: number | null;
}

/** Pagamento até estes dias antes de um vencimento é dele, mesmo com o anterior em aberto. */
const NEAR_DUE_DAYS = 7;

/**
 * Já foi paga a parcela que vence em `due`? Cada pagamento cobre uma parcela só:
 * o que entra depois de um vencimento em aberto quita primeiro esse atraso, a
 * não ser que já esteja perto do vencimento seguinte.
 */
const cyclePaid = (
  d: FinanceDebt,
  txs: FinanceTx[],
  due: string,
  today: string,
): boolean => {
  const dueDay = d.dueDay as number;
  const linked = new Set((d.payments ?? []).map((p) => p.txId));
  const paid = [
    ...(d.payments ?? []),
    // parcela que é conta fixa: o lançamento dela conta como pagamento
    ...txs
      .filter((t) => d.recurringId && t.recurringId === d.recurringId)
      .filter((t) => !linked.has(t.id))
      .map((t) => ({ date: t.date, amountCents: d.paymentCents })),
  ]
    .filter((p) => p.date <= today)
    .sort((a, b) => a.date.localeCompare(b.date));
  const covered = new Map<string, number>();
  const add = (date: string, cents: number): void => {
    covered.set(date, (covered.get(date) ?? 0) + cents);
  };
  for (const p of paid) {
    const month = monthOf(p.date);
    const sameMonth = dateInMonth(month, dueDay);
    const next =
      p.date <= sameMonth ? sameMonth : dateInMonth(addMonths(month, 1), dueDay);
    const prev = dateInMonth(addMonths(monthOf(next), -1), dueDay);
    const isTracked = prev >= (d.dueSince ?? today);
    const missing = isTracked
      ? Math.max(0, d.paymentCents - (covered.get(prev) ?? 0))
      : 0;
    const late =
      daysBetween(p.date, next) > NEAR_DUE_DAYS ? Math.min(missing, p.amountCents) : 0;
    add(prev, late);
    add(next, p.amountCents - late);
  }
  return covered.has(due) && (covered.get(due) as number) >= d.paymentCents;
};

export const debtState = (
  d: FinanceDebt,
  recurring: FinanceRecurring[],
  txs: FinanceTx[],
  today: string,
): DebtState => {
  const left = !d.balanceCents
    ? 0
    : (d.installmentsLeft ??
      payoff(d.balanceCents, d.monthlyRatePct, d.paymentCents).months);
  if (!d.balanceCents) return { status: 'paid', lateDays: 0, nextDue: null, left };
  let nextDue: string | null = null;
  let lateDays = 0;
  if (d.dueDay) {
    const month = monthOf(today);
    const thisDue = dateInMonth(month, d.dueDay);
    const lastDue =
      thisDue < today ? thisDue : dateInMonth(addMonths(month, -1), d.dueDay);
    const upcoming =
      thisDue >= today ? thisDue : dateInMonth(addMonths(month, 1), d.dueDay);
    const isUpcomingPaid = cyclePaid(d, txs, upcoming, today);
    // Com a parcela seguinte já paga, a dívida está em dia; a que ficou para
    // trás continua aparecendo na agenda.
    if (
      lastDue >= (d.dueSince ?? today) &&
      !isUpcomingPaid &&
      !cyclePaid(d, txs, lastDue, today)
    ) {
      lateDays = daysBetween(lastDue, today);
    }
    nextDue = isUpcomingPaid
      ? dateInMonth(addMonths(monthOf(upcoming), 1), d.dueDay)
      : upcoming;
  }
  const status: DebtStatus =
    lateDays || d.status === 'late'
      ? 'late'
      : d.status === 'negotiated'
        ? 'negotiated'
        : 'ok';
  return { status, lateDays, nextDue, left };
};

export interface DebtDue {
  debtId: string;
  key: string;
  date: string;
  label: string;
  amountCents: number;
  paid: boolean;
  overdue: boolean;
}

/**
 * Parcelas que vencem no mês, para a agenda (as que são conta fixa já aparecem).
 * No mês atual entra também a do mês anterior que ficou sem pagamento.
 */
export const debtDues = (
  debts: FinanceDebt[],
  recurring: FinanceRecurring[],
  txs: FinanceTx[],
  month: string,
  today: string,
): DebtDue[] => {
  const dueIn = (d: FinanceDebt, m: string): DebtDue[] => {
    if (!d.dueDay || fixedFor(d, recurring, m)) return [];
    const date = dateInMonth(m, d.dueDay);
    if (date < (d.dueSince ?? today)) return [];
    const paid = cyclePaid(d, txs, date, today);
    if (!d.balanceCents && !paid) return [];
    return [
      {
        debtId: d.id,
        key: `debt|${d.id}|${m}`,
        date,
        label: `Parcela ${d.name}`,
        amountCents: paid ? d.paymentCents : Math.min(d.paymentCents, d.balanceCents),
        paid,
        overdue: !paid && date < today,
      },
    ];
  };
  return debts.flatMap((d) => [
    ...(month === monthOf(today)
      ? dueIn(d, addMonths(month, -1)).filter((x) => x.overdue)
      : []),
    ...dueIn(d, month),
  ]);
};

// ---- plano para zerar --------------------------------------------------------

export type PlanStrategy = 'avalanche' | 'snowball';

export interface PlanRow {
  month: string;
  items: {
    id: string;
    interestCents: number;
    paidCents: number;
    balanceCents: number;
  }[];
}

export interface PayoffPlan {
  /** Meses até quitar tudo, contando o atual; null se nunca quita. */
  months: number | null;
  endMonth: string | null;
  totalInterestCents: number;
  /** Juros a menos que pagando sem o extra. */
  savedInterestCents: number;
  /** Ordem de prioridade do dinheiro que sobra das parcelas. */
  order: FinanceDebt[];
  /** Quanto ainda pagar em cada dívida neste mês. */
  thisMonth: Record<string, number>;
  /** Mês em que cada dívida termina. */
  endOf: Record<string, string>;
  /** Valor total reservado por mês. */
  budgetCents: number;
  rows: PlanRow[];
}

const paidIn = (d: FinanceDebt, month: string): number =>
  (d.payments ?? [])
    .filter((p) => monthOf(p.date) === month)
    .reduce((s, p) => s + p.amountCents, 0);

/** Parcelas de dívidas quitadas que o usuário mandou somar à próxima. */
export const freedCents = (debts: FinanceDebt[]): number =>
  debts
    .filter((d) => !d.balanceCents && d.freedTo === 'next')
    .reduce((s, d) => s + d.paymentCents, 0);

const simulate = (
  debts: FinanceDebt[],
  extraCents: number,
  strategy: PlanStrategy,
  month: string,
): Omit<PayoffPlan, 'savedInterestCents'> => {
  const live = debts
    .filter((d) => d.balanceCents > 0)
    .map((d) => ({ d, bal: d.balanceCents }));
  const order = [...live]
    .sort((a, b) =>
      strategy === 'snowball'
        ? a.bal - b.bal || b.d.monthlyRatePct - a.d.monthlyRatePct
        : b.d.monthlyRatePct - a.d.monthlyRatePct || a.bal - b.bal,
    )
    .map((x) => x.d);
  const budgetCents =
    live.reduce((s, x) => s + x.d.paymentCents, 0) +
    freedCents(debts) +
    Math.max(0, extraCents);
  const thisMonth: Record<string, number> = {};
  const endOf: Record<string, string> = {};
  const rows: PlanRow[] = [];
  let totalInterestCents = 0;
  let i = 0;
  const result = (never: boolean): Omit<PayoffPlan, 'savedInterestCents'> => ({
    months: never ? null : rows.length,
    endMonth: never || !rows.length ? null : rows[rows.length - 1].month,
    totalInterestCents,
    order,
    thisMonth,
    endOf,
    budgetCents,
    rows,
  });
  while (live.some((x) => x.bal > 0)) {
    if (i >= 600) return result(true);
    const m = addMonths(month, i);
    const items = new Map<string, PlanRow['items'][number]>();
    let monthInterest = 0;
    for (const x of live) {
      if (x.bal <= 0) continue;
      // no mês atual os juros podem já estar no saldo
      const interestCents =
        i === 0 && x.d.interestMonth
          ? interestDue(x.d, m)
          : Math.round((x.bal * x.d.monthlyRatePct) / 100);
      x.bal += interestCents;
      monthInterest += interestCents;
      items.set(x.d.id, { id: x.d.id, interestCents, paidCents: 0, balanceCents: 0 });
    }
    totalInterestCents += monthInterest;
    const already = i === 0 ? live.reduce((s, x) => s + paidIn(x.d, m), 0) : 0;
    let money = Math.max(0, budgetCents - already);
    const pay = (x: (typeof live)[number], cents: number): void => {
      const v = Math.min(cents, x.bal, money);
      if (v <= 0) return;
      x.bal -= v;
      money -= v;
      items.get(x.d.id)!.paidCents += v;
    };
    for (const x of live) {
      pay(x, x.d.paymentCents - (i === 0 ? paidIn(x.d, m) : 0));
    }
    for (const d of order) pay(live.find((x) => x.d.id === d.id)!, money);
    for (const x of live) {
      const item = items.get(x.d.id);
      if (!item) continue;
      item.balanceCents = x.bal;
      if (i === 0) thisMonth[x.d.id] = item.paidCents;
      if (x.bal <= 0) endOf[x.d.id] = m;
    }
    rows.push({ month: m, items: [...items.values()] });
    i++;
    // o dinheiro do mês inteiro não cobre nem os juros: a dívida só cresce
    if (budgetCents <= monthInterest && live.some((x) => x.bal > 0)) return result(true);
  }
  return result(false);
};

export const debtPlanFor = (
  debts: FinanceDebt[],
  opts: { extraCents?: number; strategy?: PlanStrategy },
  month: string,
): PayoffPlan => {
  const strategy = opts.strategy ?? 'avalanche';
  const plan = simulate(debts, opts.extraCents ?? 0, strategy, month);
  const base = opts.extraCents ? simulate(debts, 0, strategy, month) : plan;
  return {
    ...plan,
    savedInterestCents:
      plan.months === null || base.months === null
        ? 0
        : base.totalInterestCents - plan.totalInterestCents,
  };
};

// ---- negociação --------------------------------------------------------------

export interface Deal {
  downCents: number;
  count: number;
  installmentCents: number;
}

export const compareDeal = (
  d: FinanceDebt,
  deal: Deal,
  month: string,
): {
  currentTotalCents: number | null;
  currentMonths: number | null;
  proposalTotalCents: number;
} => {
  const now = simulate([d], 0, 'avalanche', month);
  const paid = now.rows.reduce((s, r) => s + (r.items[0]?.paidCents ?? 0), 0);
  return {
    currentTotalCents: now.months === null ? null : paid,
    currentMonths: now.months,
    proposalTotalCents: dealTotal(deal),
  };
};

const dealTotal = (deal: Deal): number => {
  const installments = deal.count * deal.installmentCents;
  return deal.downCents + installments;
};

/** Troca os termos da dívida pelos do acordo, guardando os anteriores. */
export const acceptDeal = (d: FinanceDebt, deal: Deal): FinanceDebt => {
  const next: FinanceDebt = {
    ...d,
    balanceCents: dealTotal(deal),
    monthlyRatePct: 0,
    paymentCents: deal.installmentCents,
    installmentsLeft: deal.count + (deal.downCents ? 1 : 0),
    status: 'negotiated',
    previous: {
      balanceCents: d.balanceCents,
      monthlyRatePct: d.monthlyRatePct,
      paymentCents: d.paymentCents,
      paymentsCount: d.payments?.length ?? 0,
      ...(d.interestMonth ? { interestMonth: d.interestMonth } : {}),
      ...(d.installmentsLeft !== undefined
        ? { installmentsLeft: d.installmentsLeft }
        : {}),
      ...(d.status ? { status: d.status } : {}),
    },
  };
  delete next.interestMonth;
  return next;
};

/** Volta ao que era antes do acordo; null se já houve pagamento depois dele. */
export const undoDeal = (d: FinanceDebt): FinanceDebt | null => {
  const previous = d.previous;
  if (!previous || (d.payments?.length ?? 0) !== previous.paymentsCount) return null;
  const restored: FinanceDebt = {
    ...d,
    balanceCents: previous.balanceCents,
    monthlyRatePct: previous.monthlyRatePct,
    paymentCents: previous.paymentCents,
  };
  delete restored.previous;
  delete restored.installmentsLeft;
  delete restored.status;
  delete restored.interestMonth;
  if (previous.interestMonth) restored.interestMonth = previous.interestMonth;
  if (previous.installmentsLeft !== undefined) {
    restored.installmentsLeft = previous.installmentsLeft;
  }
  if (previous.status) restored.status = previous.status;
  return restored;
};

// ---- fases -------------------------------------------------------------------

export const phaseView = (
  debts: FinanceDebt[],
  expensiveRatePct: number,
  reserveMonths: number,
  monthlyCostCents: number,
  savedCents: number,
): {
  phase: 1 | 2 | 3;
  expensiveCents: number;
  reserveTargetCents: number;
} => {
  const expensiveCents = debts
    .filter((d) => d.balanceCents && d.monthlyRatePct >= expensiveRatePct)
    .reduce((s, d) => s + d.balanceCents, 0);
  const reserveTargetCents = reserveMonths * monthlyCostCents;
  const phase = expensiveCents
    ? 1
    : !reserveTargetCents || savedCents < reserveTargetCents
      ? 2
      : 3;
  return { phase, expensiveCents, reserveTargetCents };
};

// ---- revisão do mês ----------------------------------------------------------

export interface MonthSnapshot {
  month: string;
  incomeCents: number;
  spentCents: number;
  debtCents: number;
  interestCents: number;
  netWorthCents: number;
}

export const monthReview = (
  debts: FinanceDebt[],
  accounts: FinanceAccount[],
  txs: FinanceTx[],
  month: string,
  today: string,
): { current: MonthSnapshot; previous: MonthSnapshot } => {
  const snapshot = (m: string): MonthSnapshot => {
    const last = dateInMonth(m, 31);
    const upTo = last < today ? last : today;
    const list = realTxsOfMonth(txs, m).filter((t) => t.date <= upTo);
    return {
      month: m,
      incomeCents: sumKind(list, 'in'),
      spentCents: sumKind(list, 'out'),
      debtCents: debts.reduce((s, d) => s + debtBalanceAt(d, upTo), 0),
      interestCents: debts
        .flatMap((d) => d.payments ?? [])
        .filter((p) => monthOf(p.date) === m)
        .reduce((s, p) => s + (p.interestCents ?? 0), 0),
      netWorthCents:
        netWorthCents(accounts, txs, upTo) -
        debtNetWorth(debts, accounts, txs, upTo).totalCents,
    };
  };
  return { current: snapshot(month), previous: snapshot(addMonths(month, -1)) };
};
