import {
  billMonthFor,
  canSpendToday,
  cardBill,
  forecastMonth,
  guessCategory,
  parseMoneyToCents,
  parseQuickInput,
  shiftDateMonths,
  splitInstallments,
} from './finance-calc.util';
import { csvToRows, txsToCsv } from './finance-csv.util';
import { DEFAULT_FINANCE_CFG, FinanceAccount, FinanceTx } from './finance.model';

const tx = (p: Partial<FinanceTx>): FinanceTx => ({
  id: Math.random().toString(36),
  date: '2026-12-03',
  desc: 'x',
  amountCents: 1000,
  kind: 'out',
  categoryId: 'outros',
  accountId: 'pix',
  ...p,
});

describe('finance calc', () => {
  it('parses BRL amounts', () => {
    expect(parseMoneyToCents('32')).toBe(3200);
    expect(parseMoneyToCents('32,50')).toBe(3250);
    expect(parseMoneyToCents('1.234,56')).toBe(123456);
    expect(parseMoneyToCents('1.234')).toBe(123400);
    expect(parseMoneyToCents('12.5')).toBe(1250);
    expect(parseMoneyToCents('R$ 10')).toBe(1000);
    expect(parseMoneyToCents('abc')).toBeNull();
  });

  it('parses quick input', () => {
    expect(parseQuickInput('32 mercado')).toEqual({
      amountCents: 3200,
      desc: 'mercado',
      kind: 'out',
      installments: 1,
    });
    expect(parseQuickInput('+4200 salário')?.kind).toBe('in');
    expect(parseQuickInput('900 geladeira 10x')).toEqual({
      amountCents: 90000,
      desc: 'geladeira',
      kind: 'out',
      installments: 10,
    });
    expect(parseQuickInput('mercado')).toBeNull();
  });

  it('guesses category by keyword, learned word and kind', () => {
    const cats = DEFAULT_FINANCE_CFG.categories;
    expect(guessCategory('Supermercado', 'out', cats, {})).toBe('mercado');
    expect(guessCategory('uber casa', 'out', cats, {})).toBe('transporte');
    expect(guessCategory('xyz', 'out', cats, {})).toBe('outros');
    expect(guessCategory('xyz', 'in', cats, {})).toBe('renda');
    expect(guessCategory('xyz loja', 'out', cats, { xyz: 'lazer' })).toBe('lazer');
  });

  it('splits installments keeping the total', () => {
    expect(splitInstallments(1000, 3)).toEqual([334, 333, 333]);
    expect(shiftDateMonths('2026-01-31', 1)).toBe('2026-02-28');
  });

  it('puts card purchases in the right bill', () => {
    const card: FinanceAccount = {
      id: 'c',
      name: 'Nubank',
      type: 'card',
      closingDay: 20,
      dueDay: 27,
    };
    expect(billMonthFor('2026-12-10', card)).toBe('2026-12');
    expect(billMonthFor('2026-12-21', card)).toBe('2027-01');
    const card2: FinanceAccount = { ...card, closingDay: 3, dueDay: 10 };
    expect(billMonthFor('2026-12-02', card2)).toBe('2026-12');
    expect(billMonthFor('2026-12-04', card2)).toBe('2027-01');
    const bill = cardBill(
      card,
      '2026-12',
      [tx({ accountId: 'c', date: '2026-12-10', amountCents: 500 })],
      '2026-12-03',
    );
    expect(bill.totalCents).toBe(500);
    expect(bill.dueDate).toBe('2026-12-27');
    expect(bill.isClosed).toBeFalse();
    expect(bill.pendingCents).toBe(500);
    // depois de quitar, nada pendente (mesma regra da Agenda e de Contas)
    const paid = cardBill(
      card,
      '2026-12',
      [
        tx({ accountId: 'c', date: '2026-12-10', amountCents: 500 }),
        tx({
          kind: 'transfer',
          accountId: 'pix',
          toAccountId: 'c',
          date: '2026-12-26',
          amountCents: 500,
        }),
      ],
      '2026-12-26',
    );
    expect(paid.paidCents).toBe(500);
    expect(paid.pendingCents).toBe(0);
  });

  it('computes how much can be spent today', () => {
    const r = canSpendToday(310000, 100000, 10000, '2026-12-03');
    expect(r.daysLeft).toBe(29);
    expect(r.leftCents).toBe(200000);
    expect(r.perDayCents).toBe(Math.floor(200000 / 29));
    expect(canSpendToday(100, 500, 0, '2026-12-03').perDayCents).toBe(0);
  });

  it('forecasts next month from fixed, installments and average', () => {
    const all = [
      tx({ date: '2026-11-05', amountCents: 30000, categoryId: 'mercado' }),
      tx({ date: '2026-10-05', amountCents: 10000, categoryId: 'mercado' }),
      tx({ date: '2026-11-01', amountCents: 400000, kind: 'in', categoryId: 'renda' }),
      tx({
        date: '2027-01-05',
        amountCents: 9000,
        installment: { n: 2, total: 3, groupId: 'g' },
      }),
    ];
    const f = forecastMonth(
      '2027-01',
      all,
      [
        {
          id: 'r',
          desc: 'Aluguel',
          amountCents: 150000,
          kind: 'out',
          categoryId: 'casa',
          accountId: 'pix',
          day: 5,
          isActive: true,
        },
      ],
      undefined,
    );
    expect(f.fixedOutCents).toBe(150000);
    expect(f.installmentsCents).toBe(9000);
    // dez/nov/out: só nov e out têm dados → média de mercado 20000
    expect(f.variableCents).toBe(20000);
    expect(f.totalOutCents).toBe(179000);
    expect(f.incomeCents).toBe(200000);
  });
});

describe('finance csv (Numbers)', () => {
  it('round-trips export and import', () => {
    const cfg = {
      ...DEFAULT_FINANCE_CFG,
      people: [{ id: 'p', name: 'Esposa', color: '#f00' }],
    };
    const csv = txsToCsv(
      [tx({ id: 'abc', desc: 'Mercado; feira', amountCents: 3250, personId: 'p' })],
      cfg,
    );
    expect(csv.startsWith('﻿Data;')).toBeTrue();
    expect(csv).toContain('"Mercado; feira";32,50;Saída');
    const { rows, skipped } = csvToRows(csv);
    expect(skipped).toBe(0);
    expect(rows[0]).toEqual(
      jasmine.objectContaining({
        id: 'abc',
        date: '2026-12-03',
        desc: 'Mercado; feira',
        amountCents: 3250,
        kind: 'out',
        person: 'Esposa',
      }),
    );
  });

  it('reads comma separated sheets with Brazilian dates', () => {
    const { rows } = csvToRows(
      'Data,Descrição,Valor,Tipo\n03/12/2026,Salário,4200,Entrada\n',
    );
    expect(rows[0]).toEqual(
      jasmine.objectContaining({ date: '2026-12-03', amountCents: 420000, kind: 'in' }),
    );
  });

  it('meses só com parcelas já lançadas não diluem a previsão', () => {
    const past = [tx({ date: '2026-11-03', amountCents: 30000 })];
    const alone = forecastMonth('2026-12', past, [], undefined);
    const parcel = tx({
      date: '2026-10-03',
      amountCents: 100,
      installment: { groupId: 'g', n: 1, total: 2 },
    });
    const both = forecastMonth('2026-12', [...past, parcel], [], undefined);
    expect(both).toEqual(alone);
  });
});
