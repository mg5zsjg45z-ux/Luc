import { migrateCfg, sanitizeMonthTxs } from './finance-migrate.util';
import { DEFAULT_FINANCE_CFG, FINANCE_SCHEMA_VERSION } from './finance.model';
import { accountIcon, categoryIcon } from './finance-icons.util';

describe('finance-migrate.util', () => {
  describe('migrateCfg', () => {
    it('usa o padrão para entrada vazia ou inválida', () => {
      for (const bad of [null, undefined, 'x', 42]) {
        const cfg = migrateCfg(bad);
        expect(cfg.accounts).toEqual(DEFAULT_FINANCE_CFG.accounts);
        expect(cfg.categories).toEqual(DEFAULT_FINANCE_CFG.categories);
        expect(cfg.people).toEqual([]);
        expect(cfg.schemaVersion).toBe(FINANCE_SCHEMA_VERSION);
      }
    });

    it('mantém os dados existentes e campos desconhecidos (nunca apaga)', () => {
      const old = {
        accounts: [{ id: 'a', name: 'Conta', type: 'pix' }],
        categories: [{ id: 'c', name: 'Cat', emoji: '🛒', keywords: [] }],
        people: [{ id: 'p', name: 'Eu', color: '#fff' }],
        expectedIncomeCents: 100000,
        campoNovoDeOutraVersao: 123,
      };
      const cfg = migrateCfg(old) as unknown as Record<string, unknown>;
      expect(cfg['accounts']).toEqual(old.accounts);
      expect(cfg['categories']).toEqual(old.categories);
      expect(cfg['people']).toEqual(old.people);
      expect(cfg['expectedIncomeCents']).toBe(100000);
      expect(cfg['campoNovoDeOutraVersao']).toBe(123);
    });

    it('troca listas inválidas pelo padrão sem lançar erro', () => {
      const cfg = migrateCfg({ accounts: 'x', tags: {}, recurring: null, learned: 5 });
      expect(cfg.accounts).toEqual(DEFAULT_FINANCE_CFG.accounts);
      expect(cfg.tags).toEqual([]);
      expect(cfg.recurring).toEqual([]);
      expect(cfg.learned).toEqual({});
    });

    it('nunca rebaixa a versão do esquema', () => {
      expect(
        migrateCfg({ schemaVersion: FINANCE_SCHEMA_VERSION + 5 }).schemaVersion,
      ).toBe(FINANCE_SCHEMA_VERSION + 5);
    });
  });

  describe('sanitizeMonthTxs', () => {
    const ok = { id: 'a', date: '2026-03-01', amountCents: 100, kind: 'out' };

    it('mantém lançamentos válidos e descarta só os malformados', () => {
      const res = sanitizeMonthTxs({
        txs: [
          ok,
          { ...ok, id: 'b', kind: 'transfer' },
          { ...ok, id: 'c', date: '01/03/2026' },
          { ...ok, id: 'd', amountCents: 1.5 },
          { ...ok, id: 'e', kind: 'outro' },
          { ...ok, id: 5 },
          null,
        ],
      });
      expect(res.map((t) => t.id)).toEqual(['a', 'b']);
    });

    it('devolve vazio quando não há lista', () => {
      expect(sanitizeMonthTxs(null)).toEqual([]);
      expect(sanitizeMonthTxs({ txs: 'x' })).toEqual([]);
    });
  });

  describe('ícones', () => {
    it('usa o ícone próprio, depois o padrão do id, depois "label"', () => {
      expect(categoryIcon({ id: 'mercado', icon: ' pets ' })).toBe('pets');
      expect(categoryIcon({ id: 'mercado' })).toBe('shopping_cart');
      expect(categoryIcon({ id: 'desconhecida' })).toBe('label');
    });

    it('escolhe o ícone da conta pelo tipo', () => {
      expect(accountIcon('card')).toBe('credit_card');
      expect(accountIcon('cash')).toBe('payments');
      expect(accountIcon('pix')).toBe('account_balance');
    });
  });
});
