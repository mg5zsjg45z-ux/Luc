import { FinanceTx } from './finance.model';

/** Divisão válida: 2+ partes inteiras positivas que somam exatamente o valor. */
export const validSplits = (
  t: FinanceTx,
): { categoryId: string; amountCents: number }[] | null => {
  const sp = t.splits;
  if (!Array.isArray(sp) || sp.length < 2 || t.kind === 'transfer') return null;
  let sum = 0;
  for (const p of sp) {
    if (
      !p ||
      typeof p.categoryId !== 'string' ||
      !Number.isInteger(p.amountCents) ||
      p.amountCents <= 0
    ) {
      return null;
    }
    sum += p.amountCents;
  }
  return sum === t.amountCents ? sp : null;
};

/** Partes de categoria do lançamento: a divisão, se houver, senão uma parte só. */
export const categoryParts = (
  t: FinanceTx,
): { categoryId: string; amountCents: number }[] =>
  validSplits(t) ?? [{ categoryId: t.categoryId, amountCents: t.amountCents }];
