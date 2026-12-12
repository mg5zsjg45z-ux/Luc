/** Simulador de investimentos: juros compostos, em centavos inteiros. Não é recomendação. */

export interface InvestInput {
  initialCents: number;
  monthlyCents: number;
  /** Taxa em % ao ano (ex.: 10.5). */
  annualRatePct: number;
  years: number;
  /** Inflação estimada em % ao ano; 0 = sem correção. */
  inflationPct?: number;
}

export interface InvestResult {
  investedCents: number;
  finalCents: number;
  earningsCents: number;
  /** Valor final em poder de compra de hoje (desconta a inflação). */
  realFinalCents: number;
  /** Saldo no fim de cada ano, para o gráfico. */
  yearly: number[];
}

const MAX_YEARS = 80;

/** Taxa mensal equivalente à anual (juros compostos). */
export const monthlyRate = (annualPct: number): number => {
  const pct = annualPct / 100;
  const yearly = 1 + pct;
  return Math.pow(yearly, 1 / 12) - 1;
};

export const validInvestInput = (i: InvestInput): boolean =>
  Number.isFinite(i.initialCents) &&
  Number.isFinite(i.monthlyCents) &&
  i.initialCents >= 0 &&
  i.monthlyCents >= 0 &&
  Number.isFinite(i.annualRatePct) &&
  i.annualRatePct >= 0 &&
  i.annualRatePct <= 1000 &&
  Number.isFinite(i.years) &&
  i.years > 0 &&
  i.years <= MAX_YEARS;

/** Aporte no início de cada mês; rendimento arredondado por mês. */
export const simulateInvestment = (i: InvestInput): InvestResult | null => {
  if (!validInvestInput(i)) return null;
  const r = monthlyRate(i.annualRatePct);
  const months = Math.round(i.years * 12);
  let bal = Math.round(i.initialCents);
  const yearly: number[] = [];
  for (let m = 1; m <= months; m++) {
    bal += Math.round(i.monthlyCents);
    bal += Math.round(bal * r);
    if (m % 12 === 0) yearly.push(bal);
  }
  const contributed = Math.round(i.monthlyCents) * months;
  const invested = Math.round(i.initialCents) + contributed;
  const infl = i.inflationPct && i.inflationPct > 0 ? i.inflationPct : 0;
  const inflRate = infl / 100;
  const deflator = Math.pow(1 + inflRate, months / 12);
  const real = Math.round(bal / deflator);
  return {
    investedCents: invested,
    finalCents: bal,
    earningsCents: bal - invested,
    realFinalCents: real,
    yearly,
  };
};

/** Aporte mensal necessário para chegar a `targetCents` no prazo; null se dados inválidos. */
export const requiredMonthly = (
  targetCents: number,
  initialCents: number,
  annualRatePct: number,
  years: number,
): number | null => {
  if (
    !(targetCents > 0) ||
    !(initialCents >= 0) ||
    !(annualRatePct >= 0) ||
    annualRatePct > 1000 ||
    !(years > 0) ||
    years > MAX_YEARS
  ) {
    return null;
  }
  const n = Math.round(years * 12);
  const r = monthlyRate(annualRatePct);
  if (r === 0) return Math.max(0, Math.ceil((targetCents - initialCents) / n));
  const g = Math.pow(1 + r, n);
  const grown = initialCents * g;
  const need = targetCents - grown;
  if (need <= 0) return 0;
  // aporte no início do mês: PMT * (1+r) * (g-1)/r
  const denom = (g - 1) * (1 + r);
  return Math.ceil((need * r) / denom);
};
