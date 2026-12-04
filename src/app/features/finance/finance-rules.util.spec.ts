import {
  activeRules,
  applyRules,
  ruleCategory,
  ruleMatches,
  rulesPreview,
} from './finance-rules.util';
import { FinanceRule, FinanceTx } from './finance.model';

const tx = (o: Partial<FinanceTx> = {}): FinanceTx => ({
  id: 'a',
  date: '2026-12-01',
  desc: 'UBER *TRIP São Paulo',
  amountCents: 2450,
  kind: 'out',
  categoryId: 'outros',
  accountId: 'pix',
  ...o,
});
const rule = (o: Partial<FinanceRule>): FinanceRule => ({
  id: 'r',
  contains: 'uber',
  ...o,
});

describe('finance-rules.util', () => {
  it('ignora regra desligada, vazia, sem ação ou dado corrompido', () => {
    const rules = [
      rule({ enabled: false, setCategoryId: 'x' }),
      rule({ contains: '  ', setCategoryId: 'x' }),
      rule({}),
      null as unknown as FinanceRule,
      rule({ setCategoryId: 'transporte' }),
    ];
    expect(activeRules(rules).length).toBe(1);
    expect(activeRules('x' as unknown as FinanceRule[])).toEqual([]);
  });

  it('casa sem diferenciar maiúsculas e acentos, todas as palavras', () => {
    expect(ruleMatches(rule({ contains: 'uber sao' }), tx())).toBeTrue();
    expect(ruleMatches(rule({ contains: 'uber rio' }), tx())).toBeFalse();
  });

  it('respeita tipo e faixa de valor e nunca mexe em transferência', () => {
    expect(ruleMatches(rule({ kind: 'in' }), tx())).toBeFalse();
    expect(ruleMatches(rule({ minCents: 2450, maxCents: 2450 }), tx())).toBeTrue();
    expect(ruleMatches(rule({ maxCents: 2000 }), tx())).toBeFalse();
    expect(ruleMatches(rule({}), tx({ kind: 'transfer' }))).toBeFalse();
  });

  it('primeira regra com categoria vence; tags somam sem repetir', () => {
    const rules = [
      rule({ id: '1', setCategoryId: 'transporte', addTagId: 't1' }),
      rule({ id: '2', setCategoryId: 'lazer', addTagId: 't2', setPersonId: 'p' }),
      rule({ id: '3', contains: 'trip', addTagId: 't1' }),
    ];
    const out = applyRules(tx({ tagIds: ['t1'] }), rules);
    expect(out.categoryId).toBe('transporte');
    expect(out.personId).toBe('p');
    expect(out.tagIds).toEqual(['t1', 't2']);
    expect(ruleCategory(rules, tx())).toBe('transporte');
  });

  it('sem regra que bate devolve o mesmo objeto', () => {
    const t = tx({ desc: 'padaria' });
    expect(applyRules(t, [rule({ setCategoryId: 'x' })])).toBe(t);
  });

  it('prévia lista só o que muda', () => {
    const list = [
      tx(),
      tx({ id: 'b', desc: 'padaria' }),
      tx({ id: 'c', categoryId: 'transporte' }),
    ];
    const out = rulesPreview(list, [rule({ setCategoryId: 'transporte' })]);
    expect(out.map((t) => t.id)).toEqual(['a']);
  });
});
