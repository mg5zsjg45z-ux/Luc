import { normalizeWord } from './finance-calc.util';
import { FinanceRule, FinanceTx } from './finance.model';

type RuleTarget = Pick<FinanceTx, 'desc' | 'kind' | 'amountCents'>;

/** Regras válidas e ligadas; tolera configuração antiga ou corrompida. */
export const activeRules = (rules: FinanceRule[] | undefined): FinanceRule[] =>
  (Array.isArray(rules) ? rules : []).filter(
    (r) =>
      !!r &&
      r.enabled !== false &&
      typeof r.contains === 'string' &&
      normalizeWord(r.contains).trim() !== '' &&
      !!(r.setCategoryId || r.addTagId || r.setPersonId),
  );

export const ruleMatches = (r: FinanceRule, t: RuleTarget): boolean => {
  if (t.kind === 'transfer') return false;
  if (r.kind && r.kind !== t.kind) return false;
  if (r.minCents != null && t.amountCents < r.minCents) return false;
  if (r.maxCents != null && t.amountCents > r.maxCents) return false;
  const hay = ` ${normalizeWord(t.desc)} `;
  return normalizeWord(r.contains)
    .split(' ')
    .filter(Boolean)
    .every((w) => hay.includes(w));
};

/** Categoria da primeira regra que bate e define categoria, se houver. */
export const ruleCategory = (
  rules: FinanceRule[] | undefined,
  t: RuleTarget,
): string | undefined =>
  activeRules(rules).find((r) => r.setCategoryId && ruleMatches(r, t))?.setCategoryId;

/**
 * Aplica as regras: categoria e pessoa da primeira regra que define cada uma
 * (a ordem é a prioridade); tags de todas as regras que batem, sem repetir.
 */
export const applyRules = (
  tx: FinanceTx,
  rules: FinanceRule[] | undefined,
): FinanceTx => {
  const hits = activeRules(rules).filter((r) => ruleMatches(r, tx));
  if (!hits.length) return tx;
  const out: FinanceTx = { ...tx };
  const cat = hits.find((r) => r.setCategoryId)?.setCategoryId;
  if (cat) out.categoryId = cat;
  const person = hits.find((r) => r.setPersonId)?.setPersonId;
  if (person) out.personId = person;
  const tags = hits.map((r) => r.addTagId).filter((x): x is string => !!x);
  if (tags.length) out.tagIds = [...new Set([...(tx.tagIds ?? []), ...tags])];
  return out;
};

/** Lançamentos existentes que mudariam com as regras (já alterados). */
export const rulesPreview = (
  txs: FinanceTx[],
  rules: FinanceRule[] | undefined,
): FinanceTx[] =>
  txs
    .map((t) => [t, applyRules(t, rules)] as const)
    .filter(([a, b]) => JSON.stringify(a) !== JSON.stringify(b))
    .map(([, b]) => b);
