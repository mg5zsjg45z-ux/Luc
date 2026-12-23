import {
  needsCurrentBalance,
  payDebt,
  setDebtBalance,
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

describe('payDebt com juros', () => {
  const loan = debt({ monthlyRatePct: 2, interestMonth: '2026-11' });

  it('separa os juros do mês do que abate a dívida', () => {
    const p = payDebt(loan, '2026-12-04', 10000);
    expect(p.balanceCents).toBe(92000); // 1000 + 20 de juros - 100
    expect(p.interestMonth).toBe('2026-12');
    expect(p.payments).toEqual([
      { date: '2026-12-04', amountCents: 10000, interestCents: 2000 },
    ]);
  });

  it('o segundo pagamento do mesmo mês não cobra juros de novo', () => {
    const p = payDebt(payDebt(loan, '2026-12-04', 10000), '2026-12-20', 10000);
    expect(p.balanceCents).toBe(82000);
    expect(p.payments?.[1]).toEqual({
      date: '2026-12-20',
      amountCents: 10000,
      interestCents: 0,
    });
  });

  it('meses sem pagamento acumulam juros compostos, uma vez cada', () => {
    const p = payDebt(loan, '2027-01-04', 10000);
    expect(p.payments?.[0].interestCents).toBe(4040); // dez: 20,00 + jan: 20,40
    expect(p.balanceCents).toBe(94040);
  });

  it('pagamento menor que os juros faz o saldo subir', () => {
    expect(payDebt(loan, '2026-12-04', 500).balanceCents).toBe(101500);
  });

  it('quitar inclui os juros do mês', () => {
    const p = payDebt(loan, '2026-12-04', 999999);
    expect(p.balanceCents).toBe(0);
    expect(p.payments?.[0].amountCents).toBe(102000);
  });

  it('dívida antiga não é recalculada: pede o saldo atual antes', () => {
    const old = debt({ monthlyRatePct: 2 });
    expect(needsCurrentBalance(old)).toBe(true);
    expect(payDebt(old, '2026-12-04', 10000)).toBe(old);
    expect(needsCurrentBalance(debt({ monthlyRatePct: 0 }))).toBe(false);
  });

  it('informar o saldo atual libera o pagamento, com os juros deste mês', () => {
    const d = setDebtBalance(debt({ monthlyRatePct: 2 }), 50000, '2026-12-23', false);
    expect(needsCurrentBalance(d)).toBe(false);
    expect(payDebt(d, '2026-12-23', 10000).balanceCents).toBe(41000);
  });

  it('não cobra de novo se o saldo informado já tem os juros do mês', () => {
    const d = setDebtBalance(loan, 50000, '2026-12-23', true);
    expect(payDebt(d, '2026-12-23', 10000).balanceCents).toBe(40000);
  });

  it('corrigir o saldo depois de pagar no mês não cobra os juros outra vez', () => {
    const paid = payDebt(loan, '2026-12-04', 10000);
    const fixed = setDebtBalance(paid, 91000, '2026-12-10', false);
    expect(payDebt(fixed, '2026-12-11', 1000).balanceCents).toBe(90000);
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
