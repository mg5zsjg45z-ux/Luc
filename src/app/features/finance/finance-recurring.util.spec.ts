import { FinanceRecurring, FinanceTx } from './finance.model';
import {
  amountOn,
  annualCost,
  dueToAutoPost,
  findDuplicateSeries,
  monthlyCost,
  monthOccurrences,
  nextCharge,
  occurrencesInMonth,
  recurringOccurrenceId,
  withEditedAmount,
  withPriceChange,
} from './finance-recurring.util';

const rec = (p: Partial<FinanceRecurring> = {}): FinanceRecurring => ({
  id: 'r1',
  desc: 'Internet',
  amountCents: 10_000,
  kind: 'out',
  categoryId: 'casa',
  accountId: 'pix',
  day: 10,
  isActive: true,
  ...p,
});
const tx = (p: Partial<FinanceTx>): FinanceTx => ({
  id: Math.random().toString(),
  date: '2026-03-10',
  desc: 'x',
  amountCents: 1,
  kind: 'out',
  categoryId: 'casa',
  accountId: 'pix',
  ...p,
});

describe('recorrências', () => {
  it('mensal ajusta dia 31 em fevereiro, inclusive ano bissexto', () => {
    expect(occurrencesInMonth(rec({ day: 31 }), '2026-02')).toEqual(['2026-02-28']);
    expect(occurrencesInMonth(rec({ day: 31 }), '2028-02')).toEqual(['2028-02-29']);
  });

  it('semanal e quinzenal contam a partir do início', () => {
    const w = rec({ every: 'week', startDate: '2026-03-02' });
    expect(occurrencesInMonth(w, '2026-03')).toEqual([
      '2026-03-02',
      '2026-03-09',
      '2026-03-16',
      '2026-03-23',
      '2026-03-30',
    ]);
    expect(occurrencesInMonth(w, '2026-04')[0]).toBe('2026-04-06');
    const b = rec({ every: 'biweek', startDate: '2026-03-02' });
    expect(occurrencesInMonth(b, '2026-03')).toEqual([
      '2026-03-02',
      '2026-03-16',
      '2026-03-30',
    ]);
  });

  it('trimestral, semestral e anual caem nos meses certos', () => {
    const q = rec({ every: 'quarter', startDate: '2026-01-10' });
    expect(occurrencesInMonth(q, '2026-04')).toEqual(['2026-04-10']);
    expect(occurrencesInMonth(q, '2026-05')).toEqual([]);
    const y = rec({ every: 'year', startDate: '2025-06-10' });
    expect(occurrencesInMonth(y, '2026-06')).toEqual(['2026-06-10']);
    expect(occurrencesInMonth(y, '2026-07')).toEqual([]);
    expect(occurrencesInMonth(y, '2025-05')).toEqual([]);
  });

  it('pausada não vence e cancelada para na data', () => {
    expect(occurrencesInMonth(rec({ paused: true }), '2026-03')).toEqual([]);
    const c = rec({ canceledOn: '2026-03-31' });
    expect(occurrencesInMonth(c, '2026-03')).toEqual(['2026-03-10']);
    expect(occurrencesInMonth(c, '2026-04')).toEqual([]);
  });

  it('processar duas vezes não duplica lançamentos', () => {
    const r = rec({ autoPost: true });
    const first = dueToAutoPost([r], '2026-03', [], '2026-03-15');
    expect(first.length).toBe(1);
    const posted = tx({ recurringId: 'r1', date: first[0].date });
    expect(dueToAutoPost([r], '2026-03', [posted], '2026-03-15')).toEqual([]);
  });

  it('dia que chegou não significa pago: sem autoPost fica pendente', () => {
    const r = rec({ autoPost: false });
    expect(dueToAutoPost([r], '2026-03', [], '2026-03-15')).toEqual([]);
    expect(monthOccurrences([r], '2026-03', [])[0].paid).toBe(false);
    expect(
      monthOccurrences([r], '2026-03', [tx({ recurringId: 'r1', date: '2026-03-10' })])[0]
        .paid,
    ).toBe(true);
  });

  it('séries antigas (sem autoPost) continuam lançando sozinhas', () => {
    expect(dueToAutoPost([rec()], '2026-03', [], '2026-03-10').length).toBe(1);
  });

  it('custo mensal e anual equivalentes', () => {
    expect(monthlyCost(rec({ every: 'year', amountCents: 120_000 }))).toBe(10_000);
    expect(annualCost(rec({ every: 'month', amountCents: 5000 }))).toBe(60_000);
    expect(monthlyCost(rec({ every: 'quarter', amountCents: 3000 }))).toBe(1000);
  });

  it('próxima cobrança', () => {
    expect(nextCharge(rec(), '2026-03-11')).toBe('2026-04-10');
    expect(nextCharge(rec({ paused: true }), '2026-03-11')).toBeNull();
  });

  it('reajuste guarda histórico e o passado mantém o valor antigo', () => {
    const r = withPriceChange(rec({ startDate: '2026-01-10' }), 12_000, '2026-04-10');
    expect(amountOn(r, '2026-03-10')).toBe(10_000);
    expect(amountOn(r, '2026-04-10')).toBe(12_000);
    expect(r.priceHistory?.length).toBe(2);
  });

  it('detecta cobrança possivelmente duplicada', () => {
    const a = rec({ id: 'a', desc: 'Netflix', amountCents: 5590 });
    const b = rec({ id: 'b', desc: 'netflix', amountCents: 5590 });
    expect(findDuplicateSeries([a, b, rec({ id: 'c' })])).toEqual([['a', 'b']]);
  });

  it('lançamento que mudou de data continua valendo para o vencimento dele', () => {
    const moved = tx({
      id: recurringOccurrenceId('r1', '2026-03-10'),
      recurringId: 'r1',
      date: '2026-04-02',
    });
    expect(dueToAutoPost([rec()], '2026-03', [moved], '2026-04-30')).toEqual([]);
    expect(dueToAutoPost([rec()], '2026-04', [moved], '2026-04-30').length).toBe(1);
  });

  it('trocar o dia da conta não lança o mesmo mês de novo', () => {
    const paid = tx({ recurringId: 'r1', date: '2026-03-10' });
    expect(dueToAutoPost([rec({ day: 15 })], '2026-03', [paid], '2026-03-31')).toEqual(
      [],
    );
  });

  it('semanal continua contando cada data', () => {
    const w = rec({ every: 'week', startDate: '2026-03-02' });
    const paid = tx({ recurringId: 'r1', date: '2026-03-02' });
    expect(
      dueToAutoPost([w], '2026-03', [paid], '2026-03-10').map((o) => o.date),
    ).toEqual(['2026-03-09']);
  });

  it('lançamento apagado pelo usuário não volta sozinho', () => {
    const deleted = new Set([recurringOccurrenceId('r1', '2026-03-10')]);
    expect(dueToAutoPost([rec()], '2026-03', [], '2026-03-31', deleted)).toEqual([]);
    expect(dueToAutoPost([rec()], '2026-04', [], '2026-04-30', deleted).length).toBe(1);
  });

  it('corrigir o valor depois de um reajuste vale a partir de hoje', () => {
    const r = withPriceChange(rec({ startDate: '2026-01-10' }), 12_000, '2026-04-10');
    const e = withEditedAmount(r, 13_000, '2026-05-01');
    expect(e.amountCents).toBe(13_000);
    expect(amountOn(e, '2026-04-10')).toBe(12_000);
    expect(amountOn(e, '2026-05-10')).toBe(13_000);
    // Reajuste já marcado para o futuro: corrige esse reajuste.
    const f = withEditedAmount(r, 13_000, '2026-04-01');
    expect(amountOn(f, '2026-03-10')).toBe(10_000);
    expect(amountOn(f, '2026-04-10')).toBe(13_000);
    expect(withEditedAmount(rec(), 500, '2026-04-01').priceHistory).toBeUndefined();
  });

  it('dois reajustes no mesmo dia: vale o último', () => {
    const r = withPriceChange(
      withPriceChange(rec(), 12_000, '2026-04-10'),
      9_000,
      '2026-04-10',
    );
    expect(r.priceHistory?.length).toBe(2);
    expect(amountOn(r, '2026-04-10')).toBe(9_000);
  });
});
