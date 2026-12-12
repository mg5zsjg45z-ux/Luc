import { requiredMonthly, simulateInvestment } from './finance-invest.util';

describe('finance-invest.util', () => {
  it('sem rendimento, final = investido', () => {
    const r = simulateInvestment({
      initialCents: 100_000,
      monthlyCents: 10_000,
      annualRatePct: 0,
      years: 1,
    });
    expect(r?.investedCents).toBe(220_000);
    expect(r?.finalCents).toBe(220_000);
    expect(r?.earningsCents).toBe(0);
  });

  it('12% ao ano sobre 1.000 por 1 ano rende cerca de 120', () => {
    const r = simulateInvestment({
      initialCents: 100_000,
      monthlyCents: 0,
      annualRatePct: 12,
      years: 1,
    });
    expect(Math.abs((r?.finalCents ?? 0) - 112_000)).toBeLessThanOrEqual(12);
    expect(r?.yearly.length).toBe(1);
  });

  it('inflação reduz o valor real', () => {
    const r = simulateInvestment({
      initialCents: 100_000,
      monthlyCents: 0,
      annualRatePct: 10,
      years: 5,
      inflationPct: 5,
    });
    expect(r!.realFinalCents).toBeLessThan(r!.finalCents);
  });

  it('entradas inválidas retornam null', () => {
    expect(
      simulateInvestment({
        initialCents: -1,
        monthlyCents: 0,
        annualRatePct: 5,
        years: 1,
      }),
    ).toBeNull();
    expect(requiredMonthly(0, 0, 5, 1)).toBeNull();
  });

  it('aporte necessário leva à meta (ida e volta)', () => {
    const m = requiredMonthly(1_000_000, 0, 10, 5) as number;
    const r = simulateInvestment({
      initialCents: 0,
      monthlyCents: m,
      annualRatePct: 10,
      years: 5,
    });
    expect(r!.finalCents).toBeGreaterThanOrEqual(1_000_000 - 60);
    expect(r!.finalCents).toBeLessThan(1_010_000);
  });

  it('meta já atingida só com o valor inicial pede aporte 0', () => {
    expect(requiredMonthly(100_000, 200_000, 10, 2)).toBe(0);
  });
});
