import { FinanceAccount, FinanceCategory, FinanceTx } from './finance.model';
import { monthOf } from './finance-calc.util';
import { categoryParts } from './finance-splits.util';

/**
 * Livro-razão: saldos, patrimônio e conciliação. Tudo em centavos inteiros.
 * Regra central: transferência (inclusive pagamento de fatura) só move dinheiro
 * entre contas próprias, então nunca altera o patrimônio nem vira despesa.
 */

/** Efeito de um lançamento no saldo de uma conta específica. */
export const txEffectOn = (t: FinanceTx, accountId: string): number => {
  if (t.kind === 'transfer') {
    if (t.accountId === accountId) return -t.amountCents;
    if (t.toAccountId === accountId) return t.amountCents;
    return 0;
  }
  if (t.accountId !== accountId) return 0;
  return t.kind === 'in' ? t.amountCents : -t.amountCents;
};

/**
 * Saldo da conta até `upTo` (inclusive). Cartão fica negativo: é o que se deve.
 * Lançamentos anteriores à data do saldo inicial já estão dentro dele.
 */
export const accountBalance = (
  account: FinanceAccount,
  txs: FinanceTx[],
  upTo?: string,
): number => {
  const since = account.initialBalanceDate;
  let sum = account.initialBalanceCents ?? 0;
  for (const t of txs) {
    if (upTo && t.date > upTo) continue;
    if (since && t.date < since) continue;
    sum += txEffectOn(t, account.id);
  }
  return sum;
};

/** Patrimônio líquido das contas: soma de todos os saldos (cartões entram como dívida). */
export const netWorthCents = (
  accounts: FinanceAccount[],
  txs: FinanceTx[],
  upTo?: string,
): number => {
  const active = accounts.filter((a) => !a.archived);
  const byAccount = new Map<string, FinanceTx[]>(active.map((a) => [a.id, []]));
  for (const t of txs) {
    byAccount.get(t.accountId)?.push(t);
    if (t.kind === 'transfer' && t.toAccountId && t.toAccountId !== t.accountId) {
      byAccount.get(t.toAccountId)?.push(t);
    }
  }
  return active.reduce(
    (s, a) => s + accountBalance(a, byAccount.get(a.id) ?? [], upTo),
    0,
  );
};

/** Limite disponível = limite - fatura em aberto (saldo negativo do cartão). */
export const cardAvailableLimit = (
  card: FinanceAccount,
  txs: FinanceTx[],
): number | null =>
  card.limitCents === undefined
    ? null
    : card.limitCents + Math.min(0, accountBalance(card, txs));

/** Diferença entre o saldo real informado e o saldo calculado pelo Luc. */
export const reconciliationDelta = (
  account: FinanceAccount,
  txs: FinanceTx[],
  realBalanceCents: number,
  upTo?: string,
): number => realBalanceCents - accountBalance(account, txs, upTo);

/**
 * Divide um valor entre pesos (ex.: categorias/pessoas) sem perder nem criar
 * centavos: a soma das partes é sempre exatamente `totalCents`.
 */
export const splitByWeights = (totalCents: number, weights: number[]): number[] => {
  const sum = weights.reduce((s, w) => s + w, 0);
  if (!weights.length || sum <= 0) return weights.map(() => 0);
  const parts = weights.map((w) => Math.floor((totalCents * w) / sum));
  let rest = totalCents - parts.reduce((s, p) => s + p, 0);
  for (let i = 0; rest > 0; i = (i + 1) % parts.length) {
    if (weights[i] > 0) {
      parts[i]++;
      rest--;
    }
  }
  return parts;
};

/** Quantos lançamentos e fixas usam a categoria (para exigir reclassificação). */
export const categoryUsage = (
  categoryId: string,
  txs: FinanceTx[],
  recurring: { categoryId: string }[],
): number =>
  txs.filter((t) => categoryParts(t).some((p) => p.categoryId === categoryId)).length +
  recurring.filter((r) => r.categoryId === categoryId).length;

export const canDeleteCategory = (
  categoryId: string,
  categories: FinanceCategory[],
  txs: FinanceTx[],
  recurring: { categoryId: string }[],
): boolean =>
  categories.some((c) => c.id === categoryId) &&
  categoryUsage(categoryId, txs, recurring) === 0;

/** Impressão digital para detectar a mesma linha de extrato importada duas vezes. */
export const txFingerprint = (
  t: Pick<FinanceTx, 'date' | 'amountCents' | 'desc' | 'kind'>,
): string =>
  [t.date, t.kind, t.amountCents, t.desc.trim().toLowerCase().replace(/\s+/g, ' ')].join(
    '|',
  );

/** Lançamentos do mês que contam como receita/despesa (sem transferências). */
export const realTxsOfMonth = (txs: FinanceTx[], month: string): FinanceTx[] =>
  txs.filter((t) => t.kind !== 'transfer' && monthOf(t.date) === month);
