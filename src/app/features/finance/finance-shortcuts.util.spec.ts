import { FinanceAccount, FinanceCategory, FinanceTx } from './finance.model';
import {
  addFavorite,
  addSavedFilter,
  favoriteFromTx,
  filterToSaved,
  savedToFilter,
  validFavorites,
} from './finance-shortcuts.util';

const accounts: FinanceAccount[] = [
  { id: 'pix', name: 'Pix', type: 'pix' },
  { id: 'old', name: 'Velha', type: 'pix', archived: true },
];
const cats = [
  { id: 'mercado', name: 'Mercado', emoji: '', keywords: [] },
] as FinanceCategory[];
const tx = (p: Partial<FinanceTx> = {}): FinanceTx => ({
  id: 't',
  date: '2026-12-01',
  desc: 'Aluguel',
  amountCents: 120000,
  kind: 'out',
  categoryId: 'mercado',
  accountId: 'pix',
  ...p,
});

describe('finance-shortcuts.util', () => {
  it('favorito vem do lançamento e não duplica', () => {
    const f = favoriteFromTx(tx(), 'f1')!;
    expect(f.amountCents).toBe(120000);
    const once = addFavorite([], f);
    expect(addFavorite(once, { ...f, id: 'f2' }).length).toBe(1);
    expect(favoriteFromTx(tx({ kind: 'transfer' }), 'x')).toBeNull();
  });

  it('descarta favoritos de conta arquivada ou categoria apagada', () => {
    const f = favoriteFromTx(tx(), 'f1')!;
    expect(validFavorites([f], accounts, cats).length).toBe(1);
    expect(validFavorites([{ ...f, accountId: 'old' }], accounts, cats).length).toBe(0);
    expect(validFavorites([{ ...f, categoryId: 'x' }], accounts, cats).length).toBe(0);
    expect(validFavorites(undefined, accounts, cats)).toEqual([]);
  });

  it('filtro salvo volta igual ao original e o mesmo nome substitui', () => {
    const s = filterToSaved(
      { text: ' pad ', minCents: 500, kind: 'out' },
      's1',
      'Padaria',
    );
    expect(savedToFilter(s)).toEqual({ text: 'pad', minCents: 500, kind: 'out' });
    const list = addSavedFilter([s], filterToSaved({ text: 'novo' }, 's2', 'Padaria'));
    expect(list.length).toBe(1);
    expect(list[0].text).toBe('novo');
  });
});
