import { FinanceDebt } from './finance.model';

/** Limite de simulação: 50 anos. */
const MAX_MONTHS = 600;

export const validDebts = (debts: FinanceDebt[] | undefined): FinanceDebt[] =>
  (Array.isArray(debts) ? debts : []).filter(
    (d) =>
      !!d &&
      typeof d.id === 'string' &&
      typeof d.name === 'string' &&
      Number.isInteger(d.balanceCents) &&
      d.balanceCents >= 0 &&
      Number.isInteger(d.paymentCents) &&
      d.paymentCents >= 0 &&
      typeof d.monthlyRatePct === 'number' &&
      Number.isFinite(d.monthlyRatePct) &&
      d.monthlyRatePct >= 0 &&
      d.monthlyRatePct <= 100,
  );

const interestOf = (balanceCents: number, ratePct: number): number =>
  Math.round((balanceCents * ratePct) / 100);

export interface PayoffResult {
  /** Meses até quitar; null se a parcela não cobre os juros. */
  months: number | null;
  totalInterestCents: number;
}

/** Quitação de uma dívida pagando um valor fixo por mês. */
export const payoff = (
  balanceCents: number,
  ratePct: number,
  paymentCents: number,
): PayoffResult => {
  let bal = balanceCents;
  let interest = 0;
  let months = 0;
  while (bal > 0) {
    const i = interestOf(bal, ratePct);
    if (paymentCents <= i) return { months: null, totalInterestCents: interest };
    if (months >= MAX_MONTHS) return { months: null, totalInterestCents: interest };
    interest += i;
    bal = bal + i - paymentCents;
    months++;
  }
  return { months, totalInterestCents: interest };
};

export type DebtStrategy = 'snowball' | 'avalanche';

export interface StrategyResult {
  months: number | null;
  totalInterestCents: number;
  /** Ids na ordem em que são quitadas. */
  order: string[];
}

/**
 * Simula pagar todas as dívidas: cada uma recebe a parcela; o valor extra (e as
 * parcelas das já quitadas) vai para a prioridade: menor saldo (bola de neve) ou
 * maior juro (avalanche).
 */
export const simulateStrategy = (
  debts: FinanceDebt[],
  extraCents: number,
  strategy: DebtStrategy,
): StrategyResult => {
  const live = validDebts(debts)
    .filter((d) => d.balanceCents > 0)
    .map((d) => ({ ...d, bal: d.balanceCents }));
  const budget = live.reduce((s, d) => s + d.paymentCents, 0) + Math.max(0, extraCents);
  const order: string[] = [];
  let interest = 0;
  let months = 0;
  while (live.some((d) => d.bal > 0)) {
    if (months >= MAX_MONTHS)
      return { months: null, totalInterestCents: interest, order };
    months++;
    let monthInterest = 0;
    for (const d of live) {
      if (d.bal > 0) {
        const i = interestOf(d.bal, d.monthlyRatePct);
        monthInterest += i;
        d.bal += i;
      }
    }
    interest += monthInterest;
    // O total pago não cobre nem os juros: a dívida só cresce.
    if (budget <= monthInterest)
      return { months: null, totalInterestCents: interest, order };
    let money = budget;
    // parcelas mínimas
    for (const d of live) {
      if (d.bal <= 0) continue;
      const pay = Math.min(d.paymentCents, d.bal, money);
      d.bal -= pay;
      money -= pay;
    }
    // sobra para a prioridade
    const targets = live
      .filter((d) => d.bal > 0)
      .sort((a, b) =>
        strategy === 'snowball'
          ? a.bal - b.bal || b.monthlyRatePct - a.monthlyRatePct
          : b.monthlyRatePct - a.monthlyRatePct || a.bal - b.bal,
      );
    for (const d of targets) {
      if (money <= 0) break;
      const pay = Math.min(d.bal, money);
      d.bal -= pay;
      money -= pay;
    }
    for (const d of live) {
      if (d.bal <= 0 && !order.includes(d.id)) order.push(d.id);
    }
  }
  return { months, totalInterestCents: interest, order };
};

/** Registra pagamento: abate do saldo (sem ficar negativo) e guarda no histórico. */
export const payDebt = (
  d: FinanceDebt,
  date: string,
  amountCents: number,
): FinanceDebt => {
  const amt = Math.min(Math.abs(amountCents), d.balanceCents);
  if (!amt) return d;
  return {
    ...d,
    balanceCents: d.balanceCents - amt,
    payments: [
      ...(Array.isArray(d.payments) ? d.payments : []),
      { date, amountCents: amt },
    ],
  };
};

export type PrepayMode = 'term' | 'payment';

export interface PrepayResult {
  /** Meses até quitar depois da antecipação; null se nunca quita. */
  months: number | null;
  /** Parcela mensal depois da antecipação (centavos). */
  paymentCents: number;
  totalInterestCents: number;
  /** Juros economizados em relação a não antecipar (pode ser negativo só se a dívida original nunca quita). */
  savedInterestCents: number;
  /** Meses a menos em relação a não antecipar. */
  savedMonths: number | null;
}

/**
 * Antecipação (amortização extra) de uma dívida: abate `lumpCents` do saldo agora.
 * `term`: mantém a parcela e encurta o prazo. `payment`: mantém o prazo restante e
 * reduz a parcela. Juros em centavos inteiros, como em `payoff`.
 */
export const prepay = (
  debt: FinanceDebt,
  lumpCents: number,
  mode: PrepayMode,
): PrepayResult => {
  const base = payoff(debt.balanceCents, debt.monthlyRatePct, debt.paymentCents);
  const lump = Math.max(0, Math.min(Math.round(lumpCents), debt.balanceCents));
  const newBalance = debt.balanceCents - lump;
  if (newBalance === 0) {
    return {
      months: 0,
      paymentCents: 0,
      totalInterestCents: 0,
      savedInterestCents: base.totalInterestCents,
      savedMonths: base.months,
    };
  }
  let paymentCents = debt.paymentCents;
  if (mode === 'payment' && base.months !== null) {
    // menor parcela que ainda quita no mesmo prazo restante (busca binária, sempre inteira)
    let lo = 1;
    let hi = debt.paymentCents;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      const r = payoff(newBalance, debt.monthlyRatePct, mid);
      if (r.months !== null && r.months <= base.months) hi = mid;
      else lo = mid + 1;
    }
    paymentCents = lo;
  }
  const after = payoff(newBalance, debt.monthlyRatePct, paymentCents);
  return {
    months: after.months,
    paymentCents,
    totalInterestCents: after.totalInterestCents,
    savedInterestCents: base.totalInterestCents - after.totalInterestCents,
    savedMonths:
      base.months !== null && after.months !== null ? base.months - after.months : null,
  };
};
