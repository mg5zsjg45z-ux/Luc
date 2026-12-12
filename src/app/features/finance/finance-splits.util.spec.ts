import { FinanceTx } from './finance.model';
import { byCategory } from './finance-calc.util';
import { compareCategories } from './finance-compare.util';
import { categoryUsage } from './finance-ledger.util';
import { categoryParts, validSplits } from './finance-splits.util';
import { applyBulk, matchesFilter } from './finance-filter.util';

const tx = (p: Partial<FinanceTx> = {}): FinanceTx => ({
  id: 't1',
  date: '2026-12-05',
  desc: 'Farmácia',
  amountCents: 24000,
  kind: 'out',
  categoryId: 'saude',
  accountId: 'pix',
  splits: [
    { categoryId: 'saude', amountCents: 16000 },
    { categoryId: 'casa', amountCents: 8000 },
  ],
  ...p,
});

describe('finance-splits.util', () => {
  it('divisão válida soma o valor; senão volta à categoria única', () => {
    expect(validSplits(tx())).not.toBeNull();
    const bad = tx({ amountCents: 25000 });
    expect(validSplits(bad)).toBeNull();
    expect(categoryParts(bad)).toEqual([{ categoryId: 'saude', amountCents: 25000 }]);
    expect(validSplits(tx({ kind: 'transfer' }))).toBeNull();
    expect(
      validSplits(tx({ splits: [{ categoryId: 'a', amountCents: 24000 }] })),
    ).toBeNull();
  });

  it('relatórios somam cada parte na sua categoria', () => {
    expect(byCategory([tx()])).toEqual({ saude: 16000, casa: 8000 });
    const rows = compareCategories([tx()], '2026-12');
    expect(rows.map((r) => [r.categoryId, r.current])).toEqual([
      ['saude', 16000],
      ['casa', 8000],
    ]);
  });

  it('categoria usada só numa parte conta como em uso', () => {
    expect(categoryUsage('casa', [tx()], [])).toBe(1);
  });

  it('filtro por categoria acha lançamento dividido; lote por categoria desfaz a divisão', () => {
    expect(matchesFilter(tx(), { categoryId: 'casa' }, (id) => id)).toBe(true);
    const [n] = applyBulk([tx()], new Set(['t1']), { categoryId: 'lazer' });
    expect(n.splits).toBeUndefined();
    expect(n.categoryId).toBe('lazer');
  });
});
