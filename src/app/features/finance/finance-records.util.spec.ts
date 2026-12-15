import { FinanceTx } from './finance.model';
import {
  buildTxByMonth,
  decodeEntry,
  emptyFinanceRecords,
  encodeEntry,
  encodeEntryTombstone,
  entryRecordId,
  legacyTxIds,
  parseFinanceRecordId,
} from './finance-records.util';

const tx = (id: string, date: string, desc = id): FinanceTx => ({
  id,
  date,
  desc,
  amountCents: 1000,
  kind: 'out',
  categoryId: 'mercado',
  accountId: 'pix',
});

describe('finance-records.util', () => {
  it('codifica o id do lançamento na chave e lê de volta', () => {
    const id = entryRecordId('a:b/c');
    expect(id).toBe('luc-finance:entry:a%3Ab%2Fc');
    expect(parseFinanceRecordId(id)).toEqual({ kind: 'entry', txId: 'a:b/c' });
    expect(parseFinanceRecordId('luc-finance:tx:2026-12')).toEqual({
      kind: 'legacy',
      month: '2026-12',
    });
    expect(parseFinanceRecordId('luc-finance:cfg')).toBeNull();
    expect(parseFinanceRecordId('luc-finance:tx:2026')).toBeNull();
    expect(parseFinanceRecordId('luc-finance:entry:%E0%A4%A')).toBeNull();
    expect(parseFinanceRecordId('luc-finance:entry:')).toBeNull();
  });

  it('lê lançamento e remoção, e descarta registro inválido ou de outro id', () => {
    const a = tx('a', '2026-12-01');
    expect(decodeEntry('a', JSON.parse(encodeEntry(a)))).toEqual({ kind: 'tx', tx: a });
    expect(decodeEntry('a', JSON.parse(encodeEntryTombstone()))).toEqual({
      kind: 'deleted',
    });
    expect(decodeEntry('b', JSON.parse(encodeEntry(a)))).toBeUndefined();
    expect(decodeEntry('a', { tx: { id: 'a' } })).toBeUndefined();
    expect(decodeEntry('a', null)).toBeUndefined();
  });

  it('registro próprio vale mais que a base, inclusive mudando de mês', () => {
    const records = emptyFinanceRecords();
    records.legacy.set('2026-12', [
      tx('a', '2026-12-01'),
      tx('b', '2026-12-02'),
      tx('c', '2026-12-03'),
    ]);
    records.entries.set('b', tx('b', '2027-01-10', 'b editado'));
    records.entries.set('n', tx('n', '2026-12-02', 'novo'));
    records.deleted.add('c');
    const byMonth = buildTxByMonth(records);
    expect(byMonth['2026-12'].map((t) => t.desc)).toEqual(['a', 'novo']);
    expect(byMonth['2027-01'].map((t) => t.desc)).toEqual(['b editado']);
    expect(legacyTxIds(records).has('c')).toBeTrue();
    expect(legacyTxIds(records).has('n')).toBeFalse();
  });

  it('mantém a base intacta e ordena igual em qualquer aparelho', () => {
    const records = emptyFinanceRecords();
    const list = [tx('c', '2026-11-03'), tx('b', '2026-11-01'), tx('a', '2026-11-03')];
    records.legacy.set('2026-11', list);
    expect(buildTxByMonth(records)['2026-11'].map((t) => t.id)).toEqual(['b', 'a', 'c']);
    expect(list.map((t) => t.id)).toEqual(['c', 'b', 'a']);
  });
});
