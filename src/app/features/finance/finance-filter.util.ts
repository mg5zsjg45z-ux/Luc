import { normalizeWord } from './finance-calc.util';
import { categoryParts } from './finance-splits.util';
import { FinanceTx, FinanceTxKind } from './finance.model';

/** Filtros da lista de lançamentos; campo vazio = não filtra. */
export interface TxFilter {
  text?: string;
  kind?: FinanceTxKind | '';
  categoryId?: string;
  accountId?: string;
  personId?: string;
  tagId?: string;
  minCents?: number | null;
  maxCents?: number | null;
}

export const isFilterEmpty = (f: TxFilter): boolean =>
  !f.text?.trim() &&
  !f.kind &&
  !f.categoryId &&
  !f.accountId &&
  !f.personId &&
  !f.tagId &&
  f.minCents == null &&
  f.maxCents == null;

/** Busca sem diferenciar maiúsculas e acentos, no texto e no nome da categoria. */
export const matchesFilter = (
  tx: FinanceTx,
  f: TxFilter,
  categoryName: (id: string) => string = () => '',
): boolean => {
  if (f.kind && tx.kind !== f.kind) return false;
  if (f.categoryId && !categoryParts(tx).some((p) => p.categoryId === f.categoryId)) {
    return false;
  }
  if (f.accountId && tx.accountId !== f.accountId && tx.toAccountId !== f.accountId) {
    return false;
  }
  if (f.personId && tx.personId !== f.personId) return false;
  if (f.tagId && !(tx.tagIds ?? []).includes(f.tagId)) return false;
  if (f.minCents != null && tx.amountCents < f.minCents) return false;
  if (f.maxCents != null && tx.amountCents > f.maxCents) return false;
  const words = normalizeWord(f.text ?? '')
    .split(' ')
    .filter(Boolean);
  if (words.length) {
    const cats = categoryParts(tx)
      .map((p) => categoryName(p.categoryId))
      .join(' ');
    const hay = normalizeWord(`${tx.desc} ${cats}`);
    if (!words.every((w) => hay.includes(w))) return false;
  }
  return true;
};

/** Mudança aplicada a vários lançamentos de uma vez. */
export interface BulkPatch {
  categoryId?: string;
  accountId?: string;
  /** null = tirar a pessoa. */
  personId?: string | null;
  addTagId?: string;
  removeTagId?: string;
}

/**
 * Devolve só os lançamentos que mudam, já alterados. Transferências não
 * recebem categoria nem pessoa, e a conta de destino nunca vira igual à de origem.
 */
export const applyBulk = (
  txs: FinanceTx[],
  ids: ReadonlySet<string>,
  p: BulkPatch,
): FinanceTx[] => {
  const out: FinanceTx[] = [];
  for (const t of txs) {
    if (!ids.has(t.id)) continue;
    const n: FinanceTx = { ...t };
    const isTransfer = t.kind === 'transfer';
    if (p.categoryId && !isTransfer) {
      n.categoryId = p.categoryId;
      delete n.splits;
    }
    if (p.accountId && !(isTransfer && t.toAccountId === p.accountId)) {
      n.accountId = p.accountId;
    }
    if (p.personId !== undefined && !isTransfer) {
      if (p.personId) n.personId = p.personId;
      else delete n.personId;
    }
    if (p.addTagId || p.removeTagId) {
      let tags = (t.tagIds ?? []).filter((x) => x !== p.removeTagId);
      if (p.addTagId && !tags.includes(p.addTagId)) tags = [...tags, p.addTagId];
      n.tagIds = tags;
    }
    if (JSON.stringify(n) !== JSON.stringify(t)) out.push(n);
  }
  return out;
};
