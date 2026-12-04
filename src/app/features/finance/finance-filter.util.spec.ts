import { applyBulk, isFilterEmpty, matchesFilter } from './finance-filter.util';
import { FinanceTx } from './finance.model';

const tx = (o: Partial<FinanceTx>): FinanceTx => ({
  id: 'a',
  date: '2026-12-01',
  desc: 'Padaria São João',
  amountCents: 1500,
  kind: 'out',
  categoryId: 'mercado',
  accountId: 'pix',
  ...o,
});

describe('finance-filter.util', () => {
  it('filtro vazio aceita tudo', () => {
    expect(isFilterEmpty({ text: '  ', kind: '', minCents: null })).toBeTrue();
    expect(matchesFilter(tx({}), {})).toBeTrue();
  });

  it('busca texto sem acento e pelo nome da categoria', () => {
    expect(matchesFilter(tx({}), { text: 'sao joao' })).toBeTrue();
    expect(matchesFilter(tx({}), { text: 'feira' })).toBeFalse();
    expect(
      matchesFilter(tx({}), { text: 'mercado padaria' }, () => 'Mercado'),
    ).toBeTrue();
  });

  it('filtra por tipo, categoria, conta, pessoa e tag', () => {
    const t = tx({ personId: 'p1', tagIds: ['t1'] });
    expect(matchesFilter(t, { kind: 'in' })).toBeFalse();
    expect(matchesFilter(t, { categoryId: 'casa' })).toBeFalse();
    expect(
      matchesFilter(t, { accountId: 'pix', personId: 'p1', tagId: 't1' }),
    ).toBeTrue();
    expect(matchesFilter(t, { tagId: 't2' })).toBeFalse();
  });

  it('conta também acha a transferência pelo destino', () => {
    const t = tx({ kind: 'transfer', accountId: 'pix', toAccountId: 'cart' });
    expect(matchesFilter(t, { accountId: 'cart' })).toBeTrue();
  });

  it('faixa de valor inclui as pontas', () => {
    expect(matchesFilter(tx({}), { minCents: 1500, maxCents: 1500 })).toBeTrue();
    expect(matchesFilter(tx({}), { minCents: 1501 })).toBeFalse();
    expect(matchesFilter(tx({}), { maxCents: 1499 })).toBeFalse();
  });

  it('lote muda só os selecionados e devolve só o que mudou', () => {
    const list = [tx({ id: 'a' }), tx({ id: 'b' }), tx({ id: 'c', categoryId: 'casa' })];
    const out = applyBulk(list, new Set(['a', 'c']), { categoryId: 'casa' });
    expect(out.map((t) => t.id)).toEqual(['a']);
    expect(out[0].categoryId).toBe('casa');
    expect(list[0].categoryId).toBe('mercado');
  });

  it('lote põe e tira tag sem repetir', () => {
    const list = [tx({ id: 'a', tagIds: ['t1'] }), tx({ id: 'b' })];
    const ids = new Set(['a', 'b']);
    const add = applyBulk(list, ids, { addTagId: 't1' });
    expect(add.map((t) => t.tagIds)).toEqual([['t1']]);
    const rm = applyBulk(list, ids, { removeTagId: 't1' });
    expect(rm[0].tagIds).toEqual([]);
  });

  it('lote não estraga transferências', () => {
    const t = tx({ id: 'x', kind: 'transfer', accountId: 'pix', toAccountId: 'cart' });
    const out = applyBulk([t], new Set(['x']), {
      categoryId: 'casa',
      personId: 'p1',
      accountId: 'cart',
    });
    expect(out).toEqual([]);
  });

  it('lote tira a pessoa com null', () => {
    const out = applyBulk([tx({ personId: 'p1' })], new Set(['a']), { personId: null });
    expect(out[0].personId).toBeUndefined();
  });
});
