import { canSpendToday, forecastMonth } from './finance-calc.util';
import {
  cardQuestion,
  debtForecast,
  debtMonthPlan,
  debtNetWorth,
  findPaymentMatches,
  recurringQuestion,
} from './finance-debt-links.util';
import { netWorthSeries } from './finance-compare.util';
import { previewStatement } from './finance-statement.util';
import {
  FinanceAccount,
  FinanceDebt,
  FinanceRecurring,
  FinanceTx,
} from './finance.model';

const debt = (o: Partial<FinanceDebt> = {}): FinanceDebt => ({
  id: 'd',
  name: 'Empréstimo carro',
  balanceCents: 500000,
  monthlyRatePct: 0,
  paymentCents: 50000,
  ...o,
});
const tx = (o: Partial<FinanceTx> = {}): FinanceTx => ({
  id: 't',
  date: '2026-12-05',
  desc: 'Pagamento',
  amountCents: 50000,
  kind: 'out',
  categoryId: 'outros',
  accountId: 'pix',
  ...o,
});
const bill = (o: Partial<FinanceRecurring> = {}): FinanceRecurring => ({
  id: 'r',
  desc: 'Parcela do carro',
  amountCents: 50000,
  kind: 'out',
  categoryId: 'casa',
  accountId: 'pix',
  day: 10,
  isActive: true,
  ...o,
});
const pix: FinanceAccount = {
  id: 'pix',
  name: 'Conta',
  type: 'pix',
  initialBalanceCents: 1000000,
};
const card: FinanceAccount = { id: 'nu', name: 'Nubank', type: 'card' };
const accounts = [pix, card];
const cardBuy = tx({ id: 'c', accountId: 'nu', amountCents: 200000, desc: 'Compra' });

describe('patrimônio com dívidas', () => {
  it('desconta a dívida cadastrada', () => {
    const r = debtNetWorth([debt()], accounts, []);
    expect(r.totalCents).toBe(500000);
    expect(r.lines[0].deductedCents).toBe(500000);
  });

  it('não desconta de novo a fatura que já está nas contas', () => {
    const d = debt({ name: 'Rotativo', balanceCents: 300000, cardId: 'nu' });
    expect(debtNetWorth([d], accounts, [cardBuy]).totalCents).toBe(100000);
  });

  it('pergunta quando a dívida parece ser a fatura e não desconta até responder', () => {
    const d = debt({ name: 'Fatura Nubank', balanceCents: 200000 });
    expect(cardQuestion(d, accounts, [cardBuy])?.id).toBe('nu');
    expect(debtNetWorth([d], accounts, [cardBuy]).totalCents).toBe(0);
    expect(debtNetWorth([{ ...d, cardId: '' }], accounts, [cardBuy]).totalCents).toBe(
      200000,
    );
  });

  it('o gráfico desconta o saldo que a dívida tinha em cada mês', () => {
    const d = debt({
      balanceCents: 400000,
      payments: [{ date: '2026-12-05', amountCents: 100000 }],
    });
    const s = netWorthSeries(accounts, [], '2026-12', 2, [d]);
    expect(s.map((p) => p.cents)).toEqual([500000, 600000]);
  });
});

describe('lançamento do pagamento', () => {
  it('encontra o lançamento já feito à mão ou importado', () => {
    const found = findPaymentMatches([tx()], [debt()], debt(), '2026-12-08', 50000);
    expect(found.map((t) => t.id)).toEqual(['t']);
  });

  it('ignora outro valor, data distante, ajuste e o que já é de outro pagamento', () => {
    const used = debt({
      id: 'x',
      payments: [{ date: '2026-12-05', amountCents: 50000, txId: 'used' }],
    });
    const txs = [
      tx({ id: 'valor', amountCents: 49999 }),
      tx({ id: 'longe', date: '2026-10-05' }),
      tx({ id: 'ajuste', isAdjustment: true }),
      tx({ id: 'used' }),
      tx({ id: 'entrada', kind: 'in' }),
    ];
    expect(findPaymentMatches(txs, [used], debt(), '2026-12-08', 50000)).toEqual([]);
  });

  it('extrato importado depois não repete o lançamento criado pelo pagamento', () => {
    const made = tx({ id: 'made', desc: 'Parcela Empréstimo carro' });
    const row = {
      date: '2026-12-07',
      desc: 'DEB AUT BANCO',
      amountCents: 50000,
      kind: 'out' as const,
    };
    const other = { ...row, desc: 'OUTRA COBRANCA' };
    const r = previewStatement([row, other], [made], new Set(['made']));
    expect(r.map((x) => x.duplicate)).toEqual([true, false]);
    expect(r[0].debtPayment).toBeTrue();
  });
});

describe('parcelas reservadas no mês', () => {
  const plan = (
    d: FinanceDebt,
    txs: FinanceTx[] = [],
    recurring: FinanceRecurring[] = [],
  ): number => debtMonthPlan([d], recurring, txs, '2026-12').reserveCents;

  it('reserva a parcela', () => {
    expect(plan(debt())).toBe(50000);
    expect(canSpendToday(200000, 0, plan(debt()), '2026-12-23').leftCents).toBe(150000);
  });

  it('não passa do que falta para quitar', () => {
    expect(plan(debt({ balanceCents: 20000 }))).toBe(20000);
    expect(plan(debt({ balanceCents: 0 }))).toBe(0);
  });

  it('parcela que é conta fixa é reservada uma vez só', () => {
    expect(plan(debt({ recurringId: 'r' }), [], [bill()])).toBe(0);
    expect(plan(debt(), [], [bill()])).toBe(0);
    expect(plan(debt({ recurringId: '' }), [], [bill()])).toBe(50000);
  });

  it('reserva a diferença quando a parcela é maior que a conta fixa', () => {
    const smaller = bill({ amountCents: 40000 });
    expect(plan(debt({ recurringId: 'r' }), [], [smaller])).toBe(10000);
  });

  it('só o valor igual não basta: reserva e pergunta', () => {
    const gym = bill({ desc: 'Academia' });
    expect(recurringQuestion(debt(), [gym], '2026-12')?.sure).toBeFalse();
    expect(plan(debt(), [], [gym])).toBe(50000);
  });

  it('pagamento com lançamento já está no gasto', () => {
    const d = debt({
      balanceCents: 450000,
      payments: [{ date: '2026-12-05', amountCents: 50000, txId: 't' }],
    });
    expect(plan(d, [tx()])).toBe(0);
  });

  it('pagamento sem lançamento continua reservado', () => {
    const d = debt({
      balanceCents: 450000,
      payments: [{ date: '2026-12-05', amountCents: 50000 }],
    });
    expect(plan(d)).toBe(50000);
  });

  it('parcela lançada à mão, com o nome da dívida, não é reservada de novo', () => {
    expect(plan(debt(), [tx({ desc: 'parcela carro' })])).toBe(0);
  });
});

describe('previsão dos próximos meses', () => {
  it('soma as parcelas e para quando quita', () => {
    const d = debt({ balanceCents: 120000 });
    const at = (m: string): number => debtForecast([d], [], [], m, '2026-12').totalCents;
    expect(at('2027-01')).toBe(50000);
    expect(at('2027-02')).toBe(20000);
    expect(at('2027-03')).toBe(0);
  });

  it('entra no total e não conta de novo na média do resto', () => {
    const made = tx({ id: 'made', date: '2026-11-05' });
    const d = debt({
      payments: [{ date: '2026-11-05', amountCents: 50000, txId: 'made' }],
    });
    const plan = debtForecast([d], [], [made], '2027-01', '2026-12');
    const fc = forecastMonth('2027-01', [made], [], undefined, plan);
    expect(fc.debtsCents).toBe(50000);
    expect(fc.variableCents).toBe(0);
    expect(fc.totalOutCents).toBe(50000);
  });
});
