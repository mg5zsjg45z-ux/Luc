import {
  payDebt,
  payoff,
  prepay,
  simulateStrategy,
  validDebts,
} from './finance-debts.util';
import { FinanceDebt } from './finance.model';

const debt = (o: Partial<FinanceDebt>): FinanceDebt => ({
  id: 'd',
  name: 'Cartão',
  balanceCents: 100000,
  monthlyRatePct: 0,
  paymentCents: 10000,
  ...o,
});

describe('finance-debts.util', () => {
  it('ignora dívidas inválidas', () => {
    const bad = [
      debt({ balanceCents: -1 }),
      debt({ monthlyRatePct: NaN }),
      null,
      debt({}),
    ];
    expect(validDebts(bad as FinanceDebt[]).length).toBe(1);
  });

  it('sem juros: saldo / parcela', () => {
    expect(payoff(100000, 0, 10000)).toEqual({ months: 10, totalInterestCents: 0 });
  });

  it('com juros: mais meses e juros totais', () => {
    const r = payoff(100000, 2, 10000);
    expect(r.months).toBe(12);
    expect(r.totalInterestCents).toBeGreaterThan(10000);
    expect(r.totalInterestCents).toBeLessThan(15000);
  });

  it('parcela que não cobre os juros nunca quita', () => {
    expect(payoff(100000, 10, 10000).months).toBeNull();
  });

  it('bola de neve quita a menor primeiro; avalanche a de maior juro', () => {
    const debts = [
      debt({
        id: 'grande-cara',
        balanceCents: 300000,
        monthlyRatePct: 8,
        paymentCents: 30000,
      }),
      debt({
        id: 'pequena-barata',
        balanceCents: 50000,
        monthlyRatePct: 1,
        paymentCents: 5000,
      }),
    ];
    const snow = simulateStrategy(debts, 20000, 'snowball');
    const ava = simulateStrategy(debts, 20000, 'avalanche');
    expect(snow.order[0]).toBe('pequena-barata');
    expect(ava.order[0]).toBe('grande-cara');
    expect(ava.totalInterestCents).toBeLessThanOrEqual(snow.totalInterestCents);
    expect(snow.months).not.toBeNull();
  });

  it('valor extra encurta o prazo', () => {
    const d = [debt({ monthlyRatePct: 3 })];
    const a = simulateStrategy(d, 0, 'avalanche').months as number;
    const b = simulateStrategy(d, 10000, 'avalanche').months as number;
    expect(b).toBeLessThan(a);
  });

  it('impagável retorna null', () => {
    expect(
      simulateStrategy([debt({ monthlyRatePct: 20 })], 0, 'snowball').months,
    ).toBeNull();
  });

  it('pagamento abate o saldo sem passar de zero', () => {
    const p = payDebt(debt({ balanceCents: 5000 }), '2026-12-04', 8000);
    expect(p.balanceCents).toBe(0);
    expect(p.payments).toEqual([{ date: '2026-12-04', amountCents: 5000 }]);
    expect(payDebt(p, '2026-12-05', 100)).toBe(p);
  });
});

describe('prepay', () => {
  const car: FinanceDebt = {
    id: 'd',
    name: 'Carro',
    balanceCents: 1_000_000,
    monthlyRatePct: 2,
    paymentCents: 100_000,
  };

  it('antecipar mantendo a parcela encurta o prazo e economiza juros', () => {
    const base = payoff(car.balanceCents, car.monthlyRatePct, car.paymentCents);
    const r = prepay(car, 300_000, 'term');
    expect(r.paymentCents).toBe(100_000);
    expect(r.months as number).toBeLessThan(base.months as number);
    expect(r.savedInterestCents).toBeGreaterThan(0);
    expect(r.savedMonths).toBe((base.months as number) - (r.months as number));
  });

  it('antecipar mantendo o prazo reduz a parcela sem alongar', () => {
    const base = payoff(car.balanceCents, car.monthlyRatePct, car.paymentCents);
    const r = prepay(car, 300_000, 'payment');
    expect(r.paymentCents).toBeLessThan(100_000);
    expect(r.months as number).toBeLessThanOrEqual(base.months as number);
    expect(r.savedInterestCents).toBeGreaterThan(0);
  });

  it('valor maior que o saldo quita tudo', () => {
    const r = prepay(car, 9_999_999, 'term');
    expect(r.months).toBe(0);
    expect(r.totalInterestCents).toBe(0);
  });

  it('antecipação zero não muda nada', () => {
    const r = prepay(car, 0, 'term');
    expect(r.savedInterestCents).toBe(0);
    expect(r.savedMonths).toBe(0);
  });
});
