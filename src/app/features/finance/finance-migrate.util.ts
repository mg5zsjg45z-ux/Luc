import {
  DEFAULT_FINANCE_CFG,
  FINANCE_SCHEMA_VERSION,
  FinanceCfg,
  FinanceTx,
} from './finance.model';

/**
 * Migrações retrocompatíveis: nunca apagam campos nem lançamentos. Dados da
 * versão 1 (PR 33) não têm `schemaVersion`; todos os campos novos são opcionais.
 */
export const migrateCfg = (json: unknown): FinanceCfg => {
  const src = (json && typeof json === 'object' ? json : {}) as Partial<FinanceCfg>;
  const arr = <T>(v: T[] | undefined, d: T[]): T[] => (Array.isArray(v) ? v : d);
  return {
    ...DEFAULT_FINANCE_CFG,
    ...src,
    accounts: arr(src.accounts, DEFAULT_FINANCE_CFG.accounts),
    categories: arr(src.categories, DEFAULT_FINANCE_CFG.categories),
    people: arr(src.people, []),
    tags: arr(src.tags, []),
    recurring: arr(src.recurring, []),
    learned: src.learned && typeof src.learned === 'object' ? src.learned : {},
    schemaVersion: Math.max(src.schemaVersion ?? 1, FINANCE_SCHEMA_VERSION),
  };
};

export const isFinanceTx = (t: unknown): t is FinanceTx => {
  const x = t as Partial<FinanceTx> | null;
  return (
    !!x &&
    typeof x.id === 'string' &&
    typeof x.date === 'string' &&
    /^\d{4}-\d{2}-\d{2}$/.test(x.date) &&
    typeof x.amountCents === 'number' &&
    Number.isInteger(x.amountCents) &&
    (x.kind === 'in' || x.kind === 'out' || x.kind === 'transfer')
  );
};

/** Descarta só entradas malformadas (nunca as válidas) ao ler um mês. */
export const sanitizeMonthTxs = (json: unknown): FinanceTx[] => {
  const list = (json as { txs?: unknown } | null)?.txs;
  return Array.isArray(list) ? list.filter(isFinanceTx) : [];
};
