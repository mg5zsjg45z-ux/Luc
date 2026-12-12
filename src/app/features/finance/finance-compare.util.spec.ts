import { FinanceAccount, FinanceTx } from './finance.model';
import { compareCategories, netWorthSeries } from './finance-compare.util';

const tx = (p: Partial<FinanceTx>): FinanceTx => ({
  id: Math.random().toString(),
  date: '2026-12-05',
  desc: 'x',
  amountCents: 1000,
  kind: 'out',
  categoryId: 'mercado',
  accountId: 'pix',
  ...p,
});
const acc: FinanceAccount = { id: 'pix', name: 'Pix', type: 'pix' };

describe('finance-compare.util', () => {
  it('compara categorias entre o mês e o anterior, ignorando entradas e transferências', () => {
    const rows = compareCategories(
      [
        tx({ amountCents: 3000 }),
        tx({ date: '2026-11-10', amountCents: 2000 }),
        tx({ categoryId: 'casa', amountCents: 500 }),
        tx({ kind: 'in', amountCents: 9999 }),
        tx({ kind: 'transfer', toAccountId: 'cash', amountCents: 7000 }),
      ],
      '2026-12',
    );
    expect(rows.map((r) => r.categoryId)).toEqual(['mercado', 'casa']);
    expect(rows[0]).toEqual({
      categoryId: 'mercado',
      current: 3000,
      previous: 2000,
      delta: 1000,
    });
    expect(rows[1].previous).toBe(0);
  });

  it('série de patrimônio acumula até o fim de cada mês', () => {
    const s = netWorthSeries(
      [acc],
      [
        tx({ kind: 'in', date: '2026-10-15', amountCents: 5000 }),
        tx({ kind: 'out', date: '2026-12-02', amountCents: 1200 }),
      ],
      '2026-12',
      3,
    );
    expect(s).toEqual([
      { month: '2026-10', cents: 5000 },
      { month: '2026-11', cents: 5000 },
      { month: '2026-12', cents: 3800 },
    ]);
  });
});
