import {
  acceptDeal,
  compareDeal,
  debtDues,
  debtPlanFor,
  debtState,
  monthReview,
  phaseView,
  undoDeal,
} from './finance-plan.util';
import { payDebt } from './finance-debts.util';
import { FinanceAccount, FinanceDebt, FinanceTx } from './finance.model';

const debt = (o: Partial<FinanceDebt> = {}): FinanceDebt => ({
  id: 'a',
  name: 'Cartão',
  balanceCents: 300000,
  monthlyRatePct: 10,
  paymentCents: 50000,
  interestMonth: '2026-11',
  ...o,
});
const cheap = debt({
  id: 'b',
  name: 'Loja',
  balanceCents: 100000,
  monthlyRatePct: 0,
  paymentCents: 20000,
});

describe('vencimento e situação', () => {
  const d = debt({ dueDay: 10, dueSince: '2026-11-01' });

  it('passou o vencimento sem pagamento: atrasada', () => {
    const s = debtState(d, [], [], '2026-12-23');
    expect([s.status, s.lateDays]).toEqual(['late', 13]);
  });

  it('paga no ciclo: em dia, próximo vencimento no mês seguinte', () => {
    const paid = { ...d, payments: [{ date: '2026-12-08', amountCents: 50000 }] };
    const s = debtState(paid, [], [], '2026-12-09');
    expect([s.status, s.nextDue]).toEqual(['ok', '2027-01-10']);
  });

  it('um pagamento atrasado quita só a parcela atrasada', () => {
    const paid = { ...d, payments: [{ date: '2026-12-20', amountCents: 50000 }] };
    const late = { ...paid, dueSince: '2026-12-01' };
    const s = debtState(late, [], [], '2026-12-23');
    expect([s.status, s.nextDue]).toEqual(['ok', '2027-01-10']);
    // Em janeiro a parcela de 10/01 ainda está em aberto.
    expect(debtState(late, [], [], '2027-01-15').status).toBe('late');
  });

  it('dia de vencimento recém-cadastrado não acusa atraso do passado', () => {
    const s = debtState({ ...d, dueSince: '2026-12-23' }, [], [], '2026-12-23');
    expect([s.status, s.nextDue]).toEqual(['ok', '2027-01-10']);
  });

  it('negociada é marcada por você', () => {
    const s = debtState({ ...cheap, status: 'negotiated' }, [], [], '2026-12-23');
    expect(s.status).toBe('negotiated');
  });

  it('conta as parcelas restantes e desconta a cada parcela paga', () => {
    expect(debtState(cheap, [], [], '2026-12-23').left).toBe(5);
    const p = payDebt({ ...cheap, installmentsLeft: 8 }, '2026-12-23', 20000);
    expect(p.installmentsLeft).toBe(7);
  });

  it('a parcela do mês anterior sem pagamento continua avisando', () => {
    const list = debtDues([d], [], [], '2026-12', '2026-12-23');
    expect(list.map((x) => x.date)).toEqual(['2026-11-10', '2026-12-10']);
  });

  it('aparece na agenda do mês, menos quando a conta fixa já mostra', () => {
    const recent = { ...d, dueSince: '2026-12-01' };
    const list = debtDues([recent], [], [], '2026-12', '2026-12-23');
    expect(list.map((x) => [x.date, x.amountCents, x.overdue])).toEqual([
      ['2026-12-10', 50000, true],
    ]);
    const bill = {
      id: 'r',
      desc: 'Cartão',
      amountCents: 50000,
      kind: 'out' as const,
      categoryId: 'casa',
      accountId: 'pix',
      day: 10,
      isActive: true,
    };
    expect(
      debtDues([{ ...recent, recurringId: 'r' }], [bill], [], '2026-12', '2026-12-23'),
    ).toEqual([]);
  });
});

describe('plano para zerar', () => {
  const debts = [cheap, debt()];

  it('paga a de maior juro primeiro e diz quanto pagar neste mês', () => {
    const p = debtPlanFor(debts, { extraCents: 30000 }, '2026-12');
    expect(p.order.map((x) => x.id)).toEqual(['a', 'b']);
    expect(p.thisMonth).toEqual({ a: 80000, b: 20000 });
  });

  it('bola de neve começa pela menor', () => {
    const p = debtPlanFor(debts, { strategy: 'snowball' }, '2026-12');
    expect(p.order.map((x) => x.id)).toEqual(['b', 'a']);
  });

  it('o extra antecipa o fim e economiza juros', () => {
    const base = debtPlanFor(debts, {}, '2026-12');
    const more = debtPlanFor(debts, { extraCents: 30000 }, '2026-12');
    expect(more.months as number).toBeLessThan(base.months as number);
    expect(more.savedInterestCents).toBe(
      base.totalInterestCents - more.totalInterestCents,
    );
    expect(more.savedInterestCents).toBeGreaterThan(0);
  });

  it('mostra a conta de cada mês e ela fecha', () => {
    const p = debtPlanFor([debt()], {}, '2026-12');
    const first = p.rows[0].items[0];
    expect(first).toEqual({
      id: 'a',
      interestCents: 30000,
      paidCents: 50000,
      balanceCents: 280000,
    });
    expect(p.endMonth).toBe(p.rows[p.rows.length - 1].month);
  });

  it('não cobra de novo os juros do mês nem pede a parcela já paga', () => {
    const paid = payDebt(debt(), '2026-12-05', 50000);
    const p = debtPlanFor([paid], {}, '2026-12');
    expect(p.rows[0].items[0].interestCents).toBe(0);
    expect(p.thisMonth['a']).toBe(0);
  });

  it('parcela liberada vai para a próxima quando você escolhe', () => {
    const done = { ...cheap, balanceCents: 0, freedTo: 'next' as const };
    const p = debtPlanFor([done, debt()], {}, '2026-12');
    expect(p.thisMonth['a']).toBe(70000);
  });

  it('parcela que não cobre os juros nunca quita', () => {
    expect(debtPlanFor([debt({ paymentCents: 1000 })], {}, '2026-12').months).toBeNull();
  });
});

describe('negociação', () => {
  const deal = { downCents: 0, count: 10, installmentCents: 42000 };

  it('compara o total pago', () => {
    const c = compareDeal(debt(), deal, '2026-12');
    expect(c.proposalTotalCents).toBe(420000);
    expect(c.currentTotalCents as number).toBeGreaterThan(300000);
    expect(c.currentMonths as number).toBeGreaterThan(6);
  });

  it('aceitar guarda o que era antes e dá para desfazer', () => {
    const d = acceptDeal(debt(), deal);
    expect([d.balanceCents, d.monthlyRatePct, d.paymentCents, d.status]).toEqual([
      420000,
      0,
      42000,
      'negotiated',
    ]);
    expect(undoDeal(d)).toEqual(debt());
    expect(undoDeal(payDebt(d, '2026-12-23', 42000))).toBeNull();
  });
});

describe('fases', () => {
  it('dívida cara primeiro, depois reserva, depois investimentos', () => {
    const view = (debts: FinanceDebt[], saved: number): number =>
      phaseView(debts, 2, 6, 300000, saved).phase;
    expect(view([debt(), cheap], 0)).toBe(1);
    expect(view([cheap], 0)).toBe(2);
    expect(view([cheap], 1800000)).toBe(3);
  });
});

describe('revisão do mês', () => {
  it('compara com o mês anterior', () => {
    const pix: FinanceAccount = { id: 'pix', name: 'Conta', type: 'pix' };
    const tx = (id: string, date: string, kind: 'in' | 'out', c: number): FinanceTx => ({
      id,
      date,
      desc: id,
      amountCents: c,
      kind,
      categoryId: 'x',
      accountId: 'pix',
    });
    const d = debt({
      balanceCents: 280000,
      payments: [{ date: '2026-12-05', amountCents: 50000, interestCents: 30000 }],
    });
    const r = monthReview(
      [d],
      [pix],
      [tx('s', '2026-11-05', 'in', 500000), tx('m', '2026-12-05', 'out', 50000)],
      '2026-12',
      '2026-12-23',
    );
    expect(r.previous.debtCents).toBe(300000);
    expect(r.current.debtCents).toBe(280000);
    expect(r.current.interestCents).toBe(30000);
    expect(r.previous.netWorthCents).toBe(200000);
    expect(r.current.netWorthCents).toBe(170000);
  });
});
