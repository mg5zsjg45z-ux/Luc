import { DEFAULT_FINANCE_CFG, FinanceCfg } from './finance.model';
import { migrateCfg } from './finance-migrate.util';
import {
  applyCfgWrites,
  buildCfg,
  CfgRecords,
  cfgItemRecordId,
  cfgKeyRecordId,
  cfgValueRecordId,
  diffCfg,
  emptyCfgRecords,
  parseCfgRecordId,
} from './finance-cfg-records.util';

const legacy: FinanceCfg = {
  ...DEFAULT_FINANCE_CFG,
  tags: [
    { id: 't1', name: 'Viagem', color: '#fff' },
    { id: 't2', name: 'Casa', color: '#000' },
  ],
  learned: { ifood: 'comer-fora' },
  budgetByMonth: { '2026-12': { mercado: 50000 } },
  expectedIncomeCents: 500000,
};

const withLegacy = (): CfgRecords => ({ legacy, overlays: new Map() });

/** Grava `next` nos registros e devolve o que foi gravado. */
const save = (r: CfgRecords, next: FinanceCfg): ReturnType<typeof diffCfg> => {
  const w = diffCfg(r, next);
  applyCfgWrites(r, w);
  return w;
};

/** Simula a sincronização: junta os registros dos dois aparelhos (sem conflito de registro). */
const merge = (base: CfgRecords, ...devices: CfgRecords[]): CfgRecords => {
  const out: CfgRecords = { legacy: base.legacy, overlays: new Map(base.overlays) };
  for (const d of devices) {
    for (const [id, v] of d.overlays)
      if (base.overlays.get(id) !== v) out.overlays.set(id, v);
    for (const id of base.overlays.keys())
      if (!d.overlays.has(id)) out.overlays.delete(id);
  }
  return out;
};

const clone = (r: CfgRecords): CfgRecords => ({
  legacy: r.legacy,
  overlays: new Map(r.overlays),
});

describe('finance-cfg-records', () => {
  it('sem registros, monta a configuração padrão', () => {
    expect(buildCfg(emptyCfgRecords())).toEqual(migrateCfg({}));
  });

  it('o registro antigo é a base e é lido como antes', () => {
    expect(buildCfg(withLegacy())).toEqual(migrateCfg(legacy));
  });

  it('salvar sem mudança não grava nada', () => {
    const r = withLegacy();
    expect(diffCfg(r, buildCfg(r))).toEqual({ persist: [], remove: [] });
  });

  it('criar uma tag grava só a tag nova, nunca o registro antigo', () => {
    const r = withLegacy();
    const cfg = buildCfg(r);
    const w = save(r, {
      ...cfg,
      tags: [...cfg.tags, { id: 't3', name: 'Lucas', color: '#123' }],
    });
    expect(w.remove).toEqual([]);
    expect(w.persist.map(([id]) => id)).toEqual([cfgItemRecordId('tags', 't3')]);
    expect(buildCfg(r).tags.map((t) => t.id)).toEqual(['t1', 't2', 't3']);
  });

  it('apagar item da base grava remoção; apagar item próprio apaga o registro', () => {
    const r = withLegacy();
    let cfg = buildCfg(r);
    save(r, { ...cfg, tags: [...cfg.tags, { id: 't3', name: 'N', color: '#1' }] });
    cfg = buildCfg(r);
    const w = save(r, { ...cfg, tags: cfg.tags.filter((t) => t.id === 't2') });
    expect(w.persist).toEqual([
      [cfgItemRecordId('tags', 't1'), JSON.stringify({ deleted: true })],
    ]);
    expect(w.remove).toEqual([cfgItemRecordId('tags', 't3')]);
    expect(buildCfg(r).tags.map((t) => t.id)).toEqual(['t2']);
  });

  it('dois aparelhos mexendo em peças diferentes não perdem nada', () => {
    const start = withLegacy();
    const a = clone(start);
    const b = clone(start);
    const ca = buildCfg(a);
    save(a, {
      ...ca,
      categories: [
        ...ca.categories,
        { id: 'pet', name: 'Pet', emoji: '🐶', keywords: [] },
      ],
      learned: { ...ca.learned, uber: 'transporte' },
    });
    const cb = buildCfg(b);
    save(b, {
      ...cb,
      tags: [...cb.tags, { id: 't9', name: 'Festa', color: '#f00' }],
      people: [{ id: 'p1', name: 'Esposa', color: '#0f0' }],
      learned: { ...cb.learned, pizza: 'comer-fora' },
      budgetByMonth: { '2026-12': { mercado: 50000, casa: 90000 } },
    });
    const all = buildCfg(merge(start, a, b));
    expect(all.categories.some((c) => c.id === 'pet')).toBeTrue();
    expect(all.tags.map((t) => t.id)).toEqual(['t1', 't2', 't9']);
    expect(all.people.map((p) => p.id)).toEqual(['p1']);
    expect(all.learned).toEqual({
      ifood: 'comer-fora',
      uber: 'transporte',
      pizza: 'comer-fora',
    });
    expect(all.budgetByMonth).toEqual({ '2026-12': { mercado: 50000, casa: 90000 } });
  });

  it('dois aparelhos criando itens no fim da lista ficam com os dois', () => {
    const start = withLegacy();
    const a = clone(start);
    const b = clone(start);
    const ca = buildCfg(a);
    save(a, { ...ca, tags: [...ca.tags, { id: 'xa', name: 'A', color: '#1' }] });
    const cb = buildCfg(b);
    save(b, { ...cb, tags: [...cb.tags, { id: 'xb', name: 'B', color: '#2' }] });
    const ids = buildCfg(merge(start, a, b)).tags.map((t) => t.id);
    expect(ids.slice(0, 2)).toEqual(['t1', 't2']);
    expect([...ids.slice(2)].sort()).toEqual(['xa', 'xb']);
  });

  it('reordenar grava só o item que saiu do lugar', () => {
    const r: CfgRecords = {
      legacy: {
        ...legacy,
        rules: ['r1', 'r2', 'r3', 'r4'].map((id) => ({ id, contains: id })),
      },
      overlays: new Map(),
    };
    const cfg = buildCfg(r);
    const rules = cfg.rules!;
    // r4 vai para o topo.
    const w = save(r, { ...cfg, rules: [rules[3], rules[0], rules[1], rules[2]] });
    expect(w.persist.map(([id]) => id)).toEqual([cfgItemRecordId('rules', 'r4')]);
    expect(buildCfg(r).rules!.map((x) => x.id)).toEqual(['r4', 'r1', 'r2', 'r3']);
    // r2 desce uma posição, várias vezes seguidas.
    for (let i = 0; i < 60; i++) {
      const c = buildCfg(r).rules!;
      const idx = c.findIndex((x) => x.id === 'r2');
      const next = [...c];
      next.splice(idx, 1);
      next.splice(idx === c.length - 1 ? 0 : idx + 1, 0, c[idx]);
      save(r, { ...buildCfg(r), rules: next });
      expect(buildCfg(r).rules!.map((x) => x.id)).toEqual(next.map((x) => x.id));
    }
  });

  it('editar um item grava só ele', () => {
    const r = withLegacy();
    const cfg = buildCfg(r);
    const w = save(r, {
      ...cfg,
      tags: cfg.tags.map((t) => (t.id === 't2' ? { ...t, name: 'Lar' } : t)),
    });
    expect(w.persist.map(([id]) => id)).toEqual([cfgItemRecordId('tags', 't2')]);
    expect(buildCfg(r).tags[1].name).toBe('Lar');
  });

  it('campos simples e chaves de mapa têm registro próprio, com remoção', () => {
    const r = withLegacy();
    const cfg = buildCfg(r);
    const { expectedIncomeCents, ...rest } = cfg;
    expect(expectedIncomeCents).toBe(500000);
    const w = save(r, { ...rest, learned: {} });
    expect(w.persist).toEqual(
      jasmine.arrayWithExactContents([
        [cfgKeyRecordId('learned', ['ifood']), JSON.stringify({ deleted: true })],
        [cfgValueRecordId('expectedIncomeCents'), JSON.stringify({ deleted: true })],
      ]),
    );
    const out = buildCfg(r);
    expect(out.expectedIncomeCents).toBeUndefined();
    expect(out.learned).toEqual({});
  });

  it('remoção vinda de outro aparelho some e a base volta a valer', () => {
    const r = withLegacy();
    const cfg = buildCfg(r);
    save(r, { ...cfg, expectedIncomeCents: 1 });
    expect(buildCfg(r).expectedIncomeCents).toBe(1);
    r.overlays.delete(cfgValueRecordId('expectedIncomeCents'));
    expect(buildCfg(r).expectedIncomeCents).toBe(500000);
  });

  it('a configuração montada depois de salvar é a que foi pedida', () => {
    const r = withLegacy();
    const cfg = buildCfg(r);
    const next: FinanceCfg = {
      ...cfg,
      accounts: [{ id: 'nu', name: 'Nubank', type: 'card' }, ...cfg.accounts.slice(1)],
      dashboard: [{ id: 'saldo' }, { id: 'metas', hidden: true }],
      budget: { method: 'envelope' },
      goals: [{ id: 'g1', name: 'Viagem', targetCents: 100, moves: [] }],
    };
    save(r, next);
    expect(buildCfg(r)).toEqual(migrateCfg(next));
  });

  it('ids com ":" e caracteres especiais continuam lidos', () => {
    const id = cfgItemRecordId('tags', 'a:b/ç');
    expect(parseCfgRecordId(id)).toEqual({
      kind: 'item',
      field: 'tags',
      itemId: 'a:b/ç',
    });
    expect(parseCfgRecordId(cfgKeyRecordId('budgetByMonth', ['2026-12', 'x:y']))).toEqual(
      { kind: 'key', field: 'budgetByMonth', path: ['2026-12', 'x:y'] },
    );
    expect(parseCfgRecordId('luc-finance:cfg')).toBeNull();
    expect(parseCfgRecordId('luc-finance:cfg:item:inexistente:1')).toBeNull();
    expect(parseCfgRecordId('luc-finance:cfg:value:tags')).toBeNull();
  });
});
