import { addMonths } from './finance-calc.util';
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

const monthDiff = (from: string, to: string): number => {
  const years = Number(to.slice(0, 4)) - Number(from.slice(0, 4));
  const yearMonths = years * 12;
  return yearMonths + Number(to.slice(5, 7)) - Number(from.slice(5, 7));
};

/** Dívida com juros salva antes da separação juros/amortização. */
export const needsCurrentBalance = (d: FinanceDebt): boolean =>
  d.monthlyRatePct > 0 && d.balanceCents > 0 && !d.interestMonth;

/**
 * Juros ainda não somados ao saldo até `month`: cada mês entra uma única vez
 * (compostos quando ficou mais de um mês sem pagamento).
 */
export const interestDue = (d: FinanceDebt, month: string): number => {
  if (!d.interestMonth) return 0;
  const months = Math.min(MAX_MONTHS, monthDiff(d.interestMonth, month));
  let bal = d.balanceCents;
  for (let i = 0; i < months; i++) bal += interestOf(bal, d.monthlyRatePct);
  return bal - d.balanceCents;
};

/**
 * Registra pagamento: soma os juros devidos, abate o valor pago (sem passar da
 * dívida) e guarda no histórico quanto foi juros. Não faz nada numa dívida
 * antiga com juros cujo saldo atual ainda não foi informado.
 */
export const payDebt = (
  d: FinanceDebt,
  date: string,
  amountCents: number,
  link?: { txId: string; txCreated: boolean },
): FinanceDebt => {
  if (!d.balanceCents || needsCurrentBalance(d)) return d;
  const month = date.slice(0, 7);
  const interestCents = d.monthlyRatePct > 0 ? interestDue(d, month) : 0;
  const amt = Math.min(Math.abs(amountCents), d.balanceCents + interestCents);
  if (!amt) return d;
  return {
    ...d,
    balanceCents: d.balanceCents + interestCents - amt,
    ...(d.installmentsLeft && amt >= d.paymentCents
      ? { installmentsLeft: d.installmentsLeft - 1 }
      : {}),
    ...(d.monthlyRatePct > 0 && month > (d.interestMonth as string)
      ? { interestMonth: month }
      : {}),
    payments: [
      ...(Array.isArray(d.payments) ? d.payments : []),
      {
        date,
        amountCents: amt,
        ...(d.monthlyRatePct > 0 ? { interestCents } : {}),
        ...(link ?? {}),
      },
    ],
  };
};

/**
 * Desfaz um pagamento. Se a dívida não mudou desde então, volta como era; se
 * mudou, devolve só o que o pagamento abateu e tira ele do histórico.
 */
export const undoDebtPayment = (
  now: FinanceDebt,
  before: FinanceDebt,
  after: FinanceDebt,
): FinanceDebt => {
  if (JSON.stringify(now) === JSON.stringify(after)) return before;
  const paid = JSON.stringify(after.payments?.at(-1));
  const i = (now.payments ?? []).findIndex((p) => JSON.stringify(p) === paid);
  if (i < 0) return now;
  return {
    ...now,
    balanceCents: now.balanceCents + before.balanceCents - after.balanceCents,
    ...(now.installmentsLeft !== undefined &&
    before.installmentsLeft !== after.installmentsLeft
      ? { installmentsLeft: now.installmentsLeft + 1 }
      : {}),
    payments: (now.payments ?? []).filter((_, j) => j !== i),
  };
};

/**
 * Saldo informado pelo usuário. Os juros do mês só são dados como já incluídos
 * se ele disser, ou se já houve pagamento (ou cobrança) neste mês.
 */
export const setDebtBalance = (
  d: FinanceDebt,
  balanceCents: number,
  today: string,
  includesInterest: boolean,
): FinanceDebt => {
  if (!d.monthlyRatePct) return { ...d, balanceCents };
  const month = today.slice(0, 7);
  const charged =
    includesInterest ||
    d.interestMonth === month ||
    !!d.payments?.some((p) => p.date.slice(0, 7) === month);
  return {
    ...d,
    balanceCents,
    interestMonth: charged ? month : addMonths(month, -1),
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
