import { DEFAULT_FINANCE_CFG, FinanceCfg, FinanceTx } from './finance.model';
import {
  alertReached,
  budgetLines,
  copyBudget,
  monthlyBudget,
  moveBudget,
  rule503020,
  unassignedCents,
} from './finance-budget.util';

const cfgWith = (
  extra: Partial<FinanceCfg> = {},
  budgets: Record<string, number> = {},
): FinanceCfg => ({
  ...DEFAULT_FINANCE_CFG,
  categories: DEFAULT_FINANCE_CFG.categories.map((c) =>
    budgets[c.id] ? { ...c, budgetCents: budgets[c.id] } : c,
  ),
  ...extra,
});
const tx = (
  date: string,
  cents: number,
  cat: string,
  extra: Partial<FinanceTx> = {},
): FinanceTx => ({
  id: `${date}${cat}${cents}`,
  date,
  desc: 'x',
  amountCents: cents,
  kind: 'out',
  categoryId: cat,
  accountId: 'pix',
  ...extra,
});

describe('orçamentos', () => {
  it('semanal e anual viram mensal', () => {
    const c = cfgWith();
    const cat = { ...c.categories[0], budgetCents: 7000, budgetPeriod: 'week' as const };
    expect(monthlyBudget(c, '2026-02', cat)).toBe(28_000); // 28 dias = 4 semanas
    expect(
      monthlyBudget(c, '2026-02', { ...cat, budgetCents: 120_000, budgetPeriod: 'year' }),
    ).toBe(10_000);
  });

  it('avisos opcionais em 50/75/90/100', () => {
    expect(alertReached(80, [50, 75, 90, 100])).toBe(75);
    expect(alertReached(49, [50, 75])).toBeNull();
    expect(alertReached(100, [])).toBeNull();
  });

  it('transferência e ajuste não contam como gasto no orçamento', () => {
    const c = cfgWith({ budget: { method: 'traditional' } }, { mercado: 10_000 });
    const txs = [
      tx('2026-03-02', 4000, 'mercado'),
      tx('2026-03-03', 999, 'mercado', { kind: 'transfer', toAccountId: 'cash' }),
    ];
    const line = budgetLines(c, '2026-03', txs).find((l) => l.cat.id === 'mercado');
    expect(line?.spent).toBe(4000);
    expect(line?.available).toBe(6000);
  });

  it('envelope leva a sobra do mês anterior, sem levar dívida', () => {
    const c = cfgWith({ budget: { method: 'envelope' } }, { mercado: 10_000 });
    const txs = [tx('2026-02-10', 7000, 'mercado'), tx('2026-01-10', 15_000, 'mercado')];
    const mar = budgetLines(c, '2026-03', txs).find((l) => l.cat.id === 'mercado');
    // jan estourou (carry 0), fev sobrou 3000 → março tem 10000 + 3000
    expect(mar?.carry).toBe(3000);
    expect(mar?.available).toBe(13_000);
  });

  it('base zero mostra o que ainda não tem destino', () => {
    const c = cfgWith({}, { mercado: 30_000, casa: 50_000 });
    expect(unassignedCents(c, '2026-03', 100_000)).toBe(20_000);
    expect(unassignedCents(c, '2026-03', 70_000)).toBe(-10_000);
  });

  it('50/30/20 editável', () => {
    const c = cfgWith({
      budget: { method: 'rule503020', percents: { needs: 60, wants: 30, saving: 10 } },
    });
    const lines = rule503020(c, '2026-03', 100_000, [tx('2026-03-01', 500, 'mercado')]);
    expect(lines.map((l) => l.targetCents)).toEqual([60_000, 30_000, 10_000]);
    expect(lines[1].spentCents).toBe(500); // sem grupo = desejo
  });

  it('mover valor mantém o total e recusa mais do que existe', () => {
    const c = cfgWith({}, { mercado: 30_000, casa: 50_000 });
    const r = moveBudget(c, '2026-03', 'mercado', 'casa', 10_000);
    expect(r.ok).toBe(true);
    if (r.ok) {
      const total = ['mercado', 'casa'].reduce(
        (s, id) =>
          s + monthlyBudget(r.cfg, '2026-03', r.cfg.categories.find((x) => x.id === id)!),
        0,
      );
      expect(total).toBe(80_000);
      expect(
        monthlyBudget(c, '2026-03', c.categories.find((x) => x.id === 'mercado')!),
      ).toBe(30_000);
    }
    expect(moveBudget(c, '2026-03', 'mercado', 'casa', 99_999).ok).toBe(false);
  });

  it('copiar orçamento leva os limites do mês', () => {
    const c = cfgWith({}, { mercado: 30_000 });
    const copy = copyBudget(c, '2026-03', '2026-04');
    expect(copy.budgetByMonth?.['2026-04']?.['mercado']).toBe(30_000);
  });
});
