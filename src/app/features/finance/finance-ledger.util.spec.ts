import { FinanceAccount, FinanceTx } from './finance.model';
import {
  accountBalance,
  canDeleteCategory,
  cardAvailableLimit,
  netWorthCents,
  reconciliationDelta,
  splitByWeights,
  txFingerprint,
} from './finance-ledger.util';
import {
  billMonthFor,
  byCategory,
  cardBill,
  parseTransferInput,
  splitInstallments,
  sumKind,
} from './finance-calc.util';
import { migrateCfg, sanitizeMonthTxs } from './finance-migrate.util';
import { csvToRows, neutralizeFormula, txsToCsv } from './finance-csv.util';
import { DEFAULT_FINANCE_CFG } from './finance.model';
import { lockoutMs } from './finance-lock.service';

const bank: FinanceAccount = {
  id: 'b',
  name: 'Itaú',
  type: 'pix',
  initialBalanceCents: 100_000,
  initialBalanceDate: '2026-01-01',
};
const card: FinanceAccount = {
  id: 'c',
  name: 'Nubank',
  type: 'card',
  limitCents: 500_000,
  closingDay: 5,
  dueDay: 12,
};
const tx = (p: Partial<FinanceTx>): FinanceTx => ({
  id: Math.random().toString(),
  date: '2026-02-10',
  desc: 'x',
  amountCents: 100,
  kind: 'out',
  categoryId: 'outros',
  accountId: 'b',
  ...p,
});

describe('finance ledger', () => {
  it('R$ 100 em 3 parcelas soma exatamente R$ 100', () => {
    const parts = splitInstallments(10_000, 3);
    expect(parts.reduce((a, b) => a + b, 0)).toBe(10_000);
    expect(splitInstallments(1, 3).reduce((a, b) => a + b, 0)).toBe(1);
  });

  it('divisão por pesos preserva o total', () => {
    const p = splitByWeights(10_001, [1, 1, 1]);
    expect(p.reduce((a, b) => a + b, 0)).toBe(10_001);
    expect(splitByWeights(100, [])).toEqual([]);
    expect(splitByWeights(1, [0, 1, 1])).toEqual([0, 1, 0]);
    expect(splitByWeights(5, [0, 1, 0, 1])).toEqual([0, 3, 0, 2]);
  });

  it('transferência entre contas próprias não altera o patrimônio', () => {
    const other: FinanceAccount = { id: 'o', name: 'Carteira', type: 'cash' };
    const accounts = [bank, other];
    const before = netWorthCents(accounts, []);
    const t = tx({
      kind: 'transfer',
      accountId: 'b',
      toAccountId: 'o',
      amountCents: 5000,
    });
    expect(netWorthCents(accounts, [t])).toBe(before);
    expect(accountBalance(bank, [t])).toBe(95_000);
    expect(accountBalance(other, [t])).toBe(5000);
  });

  it('patrimônio equivale à soma dos saldos individuais em cada data', () => {
    const archived: FinanceAccount = {
      id: 'old',
      name: 'Antiga',
      type: 'pix',
      archived: true,
    };
    const accounts = [bank, card, archived];
    const entries = [
      tx({ date: '2025-12-31', amountCents: 999 }),
      tx({ date: '2026-02-03', accountId: 'c', amountCents: 5000 }),
      tx({ kind: 'transfer', toAccountId: 'c', amountCents: 2000 }),
      tx({ kind: 'transfer', toAccountId: 'old', amountCents: 1000 }),
      tx({ date: '2026-03-01', kind: 'in', amountCents: 3000 }),
    ];
    for (const date of ['2025-12-31', '2026-02-10', '2026-03-01']) {
      const expected = accounts
        .filter((a) => !a.archived)
        .reduce((total, a) => total + accountBalance(a, entries, date), 0);
      expect(netWorthCents(accounts, entries, date)).toBe(expected);
    }
  });

  it('pagar a fatura não duplica a despesa', () => {
    const accounts = [bank, card];
    const purchase = tx({ accountId: 'c', amountCents: 20_000, date: '2026-02-03' });
    const afterPurchase = netWorthCents(accounts, [purchase]);
    const pay = tx({
      kind: 'transfer',
      accountId: 'b',
      toAccountId: 'c',
      amountCents: 20_000,
      date: '2026-02-12',
    });
    // a compra já reduziu o patrimônio; o pagamento não reduz de novo
    expect(netWorthCents(accounts, [purchase, pay])).toBe(afterPurchase);
    expect(accountBalance(card, [purchase, pay])).toBe(0);
    expect(cardAvailableLimit(card, [purchase])).toBe(480_000);
    expect(cardAvailableLimit(card, [purchase, pay])).toBe(500_000);
  });

  it('conciliação mostra a diferença para o saldo real', () => {
    expect(reconciliationDelta(bank, [tx({ amountCents: 2000 })], 97_500)).toBe(-500);
  });

  it('lançamento anterior ao saldo inicial não conta', () => {
    expect(accountBalance(bank, [tx({ date: '2025-12-31', amountCents: 999 })])).toBe(
      100_000,
    );
  });

  it('categoria usada não pode ser excluída', () => {
    const cats = DEFAULT_FINANCE_CFG.categories;
    expect(canDeleteCategory('outros', cats, [tx({})], [])).toBe(false);
    expect(canDeleteCategory('outros', cats, [], [])).toBe(true);
  });

  it('mesma linha de extrato gera a mesma impressão digital', () => {
    const a = txFingerprint({
      date: '2026-02-01',
      amountCents: 5,
      desc: ' Pão  ',
      kind: 'out',
    });
    const b = txFingerprint({
      date: '2026-02-01',
      amountCents: 5,
      desc: 'pão',
      kind: 'out',
    });
    expect(a).toBe(b);
  });
});

describe('finance transfer input', () => {
  const accs = [bank, { id: 'n', name: 'Nubank', type: 'pix' } as FinanceAccount];
  it('entende transferir 500 Nubank para Itaú', () => {
    expect(parseTransferInput('transferir 500 Nubank para Itaú', accs)).toEqual({
      amountCents: 50_000,
      fromId: 'n',
      toId: 'b',
    });
  });
  it('não adivinha conta nem valor', () => {
    expect(parseTransferInput('transferir 500 Foo para Itaú', accs)).toEqual({
      error: 'conta',
    });
    expect(parseTransferInput('transferir abc Nubank para Itaú', accs)).toEqual({
      error: 'valor',
    });
    expect(parseTransferInput('85,90 mercado', accs)).toBeNull();
  });
});

describe('finance migration', () => {
  it('dados da v1 são preservados', () => {
    const v1 = {
      accounts: [{ id: 'x', name: 'Velha', type: 'pix' as const }],
      categories: [],
      learned: { a: 'b' },
    };
    const m = migrateCfg(v1);
    expect(m.accounts).toEqual(v1.accounts);
    expect(m.learned).toEqual({ a: 'b' });
    expect(m.schemaVersion).toBe(2);
    expect(m.people).toEqual([]);
  });
  it('descarta só entradas malformadas', () => {
    const good = tx({ id: 'ok' });
    const out = sanitizeMonthTxs({
      txs: [good, { id: 1 }, null, { ...good, id: 'f', amountCents: 1.5 }],
    });
    expect(out.map((t) => t.id)).toEqual(['ok']);
  });
});

describe('finance csv security', () => {
  it('neutraliza fórmulas e restaura na importação', () => {
    expect(neutralizeFormula('=1+1')).toBe("'=1+1");
    const cfg = DEFAULT_FINANCE_CFG;
    const csv = txsToCsv([tx({ desc: '=HYPERLINK("x")' })], cfg);
    expect(csv).not.toMatch(/;=HYPERLINK/);
    expect(csvToRows(csv).rows[0].desc).toBe('=HYPERLINK("x")');
  });
  it('exportação não inclui transferências', () => {
    const csv = txsToCsv(
      [tx({ kind: 'transfer', toAccountId: 'o' })],
      DEFAULT_FINANCE_CFG,
    );
    expect(csvToRows(csv).rows.length).toBe(0);
  });
});

describe('finance pin lockout', () => {
  it('trava por tempo crescente depois de 3 erros', () => {
    expect(lockoutMs(2)).toBe(0);
    expect(lockoutMs(3)).toBe(5000);
    expect(lockoutMs(4)).toBe(10_000);
    expect(lockoutMs(99)).toBe(15 * 60_000);
  });
});

describe('finance adjustments and card bills', () => {
  it('ajuste de saldo não conta como receita nem despesa', () => {
    const adj = tx({ kind: 'out', isAdjustment: true, amountCents: 700 });
    expect(sumKind([adj, tx({ amountCents: 300 })], 'out')).toBe(300);
    expect(byCategory([adj])).toEqual({});
    expect(accountBalance(bank, [adj])).toBe(99_300);
  });
  it('pagamento de fatura não entra na fatura nem como gasto', () => {
    const purchase = tx({ accountId: 'c', amountCents: 5000, date: '2026-02-03' });
    const pay = tx({
      kind: 'transfer',
      accountId: 'c',
      toAccountId: 'b',
      amountCents: 5000,
    });
    const bill = cardBill(
      card,
      billMonthFor('2026-02-03', card),
      [purchase, pay],
      '2026-03-01',
    );
    expect(bill.totalCents).toBe(5000);
  });
});
