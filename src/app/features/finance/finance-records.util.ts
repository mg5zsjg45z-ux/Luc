import { FinanceTx } from './finance.model';
import { monthOf } from './finance-calc.util';
import { isFinanceTx, sanitizeMonthTxs } from './finance-migrate.util';

/**
 * Registros dos lançamentos das Finanças no armazenamento sincronizado.
 *
 * Antes, cada mês era um único registro (`luc-finance:tx:AAAA-MM`). A
 * sincronização resolve conflitos por registro, ficando com a gravação mais
 * nova, então dois aparelhos que lançavam no mesmo mês ao mesmo tempo perdiam
 * o lançamento um do outro.
 *
 * Agora cada lançamento tem o seu registro, e edições de lançamentos
 * diferentes nunca se encontram no mesmo registro:
 *   luc-finance:entry:<id do lançamento>   {"tx": lançamento}
 *
 * O registro mensal antigo nunca é regravado nem apagado: ele é a base de
 * leitura daquele mês. Só os lançamentos que mudam ganham registro próprio,
 * que vale mais que a base (inclusive quando o lançamento muda de mês).
 * Apagar um lançamento que existe na base grava uma remoção
 * (`{"deleted": true}`); apagar um que só existe no registro próprio apaga
 * esse registro. Assim nenhum aparelho regrava lançamentos que não mudou.
 */
export const FINANCE_OWNER = 'luc-finance';
export const LEGACY_TX_PREFIX = `${FINANCE_OWNER}:tx:`;
export const ENTRY_PREFIX = `${FINANCE_OWNER}:entry:`;

export interface FinanceRecords {
  /** Meses no formato antigo: AAAA-MM → lançamentos (base só de leitura). */
  legacy: Map<string, FinanceTx[]>;
  /** id do lançamento → lançamento com registro próprio. */
  entries: Map<string, FinanceTx>;
  /** ids de lançamentos da base que foram apagados. */
  deleted: Set<string>;
}

export type FinanceRecordId =
  | { kind: 'legacy'; month: string }
  | { kind: 'entry'; txId: string };

const MONTH_RE = /^\d{4}-\d{2}$/;

export const emptyFinanceRecords = (): FinanceRecords => ({
  legacy: new Map(),
  entries: new Map(),
  deleted: new Set(),
});

/** O id vai codificado: um ":" no id não pode virar parte da chave. */
export const entryRecordId = (txId: string): string =>
  `${ENTRY_PREFIX}${encodeURIComponent(txId)}`;

export const legacyRecordId = (month: string): string => `${LEGACY_TX_PREFIX}${month}`;

export const parseFinanceRecordId = (id: string): FinanceRecordId | null => {
  if (id.startsWith(LEGACY_TX_PREFIX)) {
    const month = id.slice(LEGACY_TX_PREFIX.length);
    return MONTH_RE.test(month) ? { kind: 'legacy', month } : null;
  }
  if (id.startsWith(ENTRY_PREFIX)) {
    try {
      const txId = decodeURIComponent(id.slice(ENTRY_PREFIX.length));
      return txId ? { kind: 'entry', txId } : null;
    } catch {
      return null;
    }
  }
  return null;
};

export const encodeEntry = (tx: FinanceTx): string => JSON.stringify({ tx });

export const encodeEntryTombstone = (): string => JSON.stringify({ deleted: true });

export const decodeEntry = (
  txId: string,
  json: unknown,
): { kind: 'tx'; tx: FinanceTx } | { kind: 'deleted' } | undefined => {
  const r = json as { tx?: unknown; deleted?: unknown } | null;
  if (!r || typeof r !== 'object') return undefined;
  if (r.deleted === true) return { kind: 'deleted' };
  if (!isFinanceTx(r.tx) || r.tx.id !== txId) return undefined;
  return { kind: 'tx', tx: r.tx };
};

export const decodeLegacyMonth = (json: unknown): FinanceTx[] => sanitizeMonthTxs(json);

/** ids que existem em algum mês antigo (apagar um deles precisa de remoção). */
export const legacyTxIds = (records: FinanceRecords): Set<string> => {
  const ids = new Set<string>();
  for (const list of records.legacy.values()) {
    for (const tx of list) ids.add(tx.id);
  }
  return ids;
};

/**
 * Monta os lançamentos por mês. Um registro próprio vale mais que o mesmo
 * lançamento no mês antigo; uma remoção esconde o lançamento da base.
 */
export const buildTxByMonth = (records: FinanceRecords): Record<string, FinanceTx[]> => {
  const out: Record<string, FinanceTx[]> = {};
  for (const [month, list] of records.legacy) {
    for (const tx of list) {
      if (records.entries.has(tx.id) || records.deleted.has(tx.id)) continue;
      (out[month] ??= []).push(tx);
    }
  }
  for (const tx of records.entries.values()) {
    (out[monthOf(tx.date)] ??= []).push(tx);
  }
  for (const list of Object.values(out)) {
    list.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  }
  return out;
};
