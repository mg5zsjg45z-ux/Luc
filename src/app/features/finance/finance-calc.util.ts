import {
  FALLBACK_IN_CATEGORY,
  FALLBACK_OUT_CATEGORY,
  FinanceAccount,
  FinanceCategory,
  FinanceKind,
  FinanceRecurring,
  FinanceTx,
} from './finance.model';
import { categoryParts } from './finance-splits.util';
import { monthOccurrences } from './finance-recurring.util';

// ---- datas ---------------------------------------------------------------

export const monthOf = (date: string): string => date.slice(0, 7);

export const daysInMonth = (month: string): number => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

export const addMonths = (month: string, delta: number): string => {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

/** Mesmo dia em outro mês; se o dia não existir (31 em fevereiro), usa o último. */
export const dateInMonth = (month: string, day: number): string =>
  `${month}-${String(Math.min(Math.max(1, day), daysInMonth(month))).padStart(2, '0')}`;

export const shiftDateMonths = (date: string, delta: number): string =>
  dateInMonth(addMonths(monthOf(date), delta), Number(date.slice(8, 10)));

// ---- dinheiro ------------------------------------------------------------

/** "32", "32,50", "1.234,56", "1234.5" → centavos. */
export const parseMoneyToCents = (raw: string): number | null => {
  let s = raw
    .trim()
    .replace(/^r\$\s*/i, '')
    .replace(/\s/g, '');
  if (!s) return null;
  const lastComma = s.lastIndexOf(',');
  const lastDot = s.lastIndexOf('.');
  if (lastComma > -1 && lastComma > lastDot) {
    s = s.replace(/\./g, '').replace(',', '.');
  } else if (lastDot > -1 && lastComma > -1) {
    s = s.replace(/,/g, '');
  } else if (lastDot > -1 && /^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');
  }
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  return Math.round(Number(s) * 100);
};

export const formatBRL = (cents: number): string =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

// ---- lançamento rápido -----------------------------------------------------

export const normalizeWord = (w: string): string =>
  w
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9 ]/g, '')
    .trim();

export interface QuickParse {
  amountCents: number;
  desc: string;
  kind: FinanceKind;
  installments: number;
}

/**
 * Entende "32 mercado", "mercado 32,50", "+4200 salário" (entrada)
 * e "300 geladeira 10x" (parcelado).
 */
export const parseQuickInput = (raw: string): QuickParse | null => {
  let text = raw.trim();
  if (!text) return null;
  let kind: FinanceKind = 'out';
  if (text.startsWith('+')) {
    kind = 'in';
    text = text.slice(1).trim();
  }
  let installments = 1;
  text = text.replace(/\b(\d{1,2})\s*x\b/i, (_m, n: string) => {
    installments = Math.max(1, Number(n));
    return ' ';
  });
  const tokens = text.split(/\s+/).filter(Boolean);
  const idx = tokens.findIndex((t) => parseMoneyToCents(t) !== null);
  if (idx === -1) return null;
  const amountCents = Math.abs(parseMoneyToCents(tokens[idx]) as number);
  if (!amountCents) return null;
  const desc = tokens
    .filter((_, i) => i !== idx)
    .join(' ')
    .trim();
  return { amountCents, desc, kind, installments };
};

export const guessCategory = (
  desc: string,
  kind: FinanceKind,
  categories: FinanceCategory[],
  learned: Record<string, string>,
): string => {
  const words = normalizeWord(desc).split(' ').filter(Boolean);
  const valid = categories.filter((c) => !!c.isIncome === (kind === 'in'));
  const isValid = (id: string): boolean => valid.some((c) => c.id === id);
  const phrase = words.join(' ');
  if (learned[phrase] && isValid(learned[phrase])) return learned[phrase];
  for (const w of words) {
    if (learned[w] && isValid(learned[w])) return learned[w];
  }
  for (const c of valid) {
    const keys = c.keywords.map(normalizeWord);
    if (words.some((w) => keys.includes(w)) || keys.some((k) => k && phrase.includes(k)))
      return c.id;
    if (words.includes(normalizeWord(c.name))) return c.id;
  }
  const fallback = kind === 'in' ? FALLBACK_IN_CATEGORY : FALLBACK_OUT_CATEGORY;
  return isValid(fallback) ? fallback : (valid[0]?.id ?? fallback);
};

/** Divide o total em parcelas; a diferença de centavos vai na primeira. */
export const splitInstallments = (totalCents: number, n: number): number[] => {
  const base = Math.floor(totalCents / n);
  const out = Array.from({ length: n }, () => base);
  const used = base * n;
  out[0] += totalCents - used;
  return out;
};

// ---- cartão ----------------------------------------------------------------

/**
 * Mês da fatura em que a compra entra (mês do vencimento).
 * Compra depois do dia de fechamento vai para a fatura seguinte.
 */
export const billMonthFor = (date: string, card: FinanceAccount): string => {
  const closing = card.closingDay ?? 31;
  const due = card.dueDay ?? closing;
  const day = Number(date.slice(8, 10));
  let closingMonth = monthOf(date);
  if (day > Math.min(closing, daysInMonth(closingMonth))) {
    closingMonth = addMonths(closingMonth, 1);
  }
  return due <= closing ? addMonths(closingMonth, 1) : closingMonth;
};

export interface CardBill {
  card: FinanceAccount;
  month: string;
  dueDate: string;
  closingDate: string;
  totalCents: number;
  /** Quanto já foi pago por transferência para o cartão no mês do vencimento. */
  paidCents: number;
  /** O que ainda falta pagar: nunca negativo. É este valor que a tela oferece pagar. */
  pendingCents: number;
  isClosed: boolean;
}

export const cardBill = (
  card: FinanceAccount,
  month: string,
  txs: FinanceTx[],
  today: string,
): CardBill => {
  const totalCents = txs
    .filter(
      (t) =>
        t.accountId === card.id &&
        t.kind !== 'transfer' &&
        billMonthFor(t.date, card) === month,
    )
    .reduce((s, t) => s + (t.kind === 'out' ? t.amountCents : -t.amountCents), 0);
  const closing = card.closingDay ?? 31;
  const due = card.dueDay ?? closing;
  const closingMonth = due <= closing ? addMonths(month, -1) : month;
  const closingDate = dateInMonth(closingMonth, closing);
  const dueDate = dateInMonth(month, due);
  // Uma única regra de "valor pendente" para a Agenda e para Contas.
  const paidCents = txs
    .filter(
      (t) =>
        t.kind === 'transfer' &&
        t.toAccountId === card.id &&
        // Pagamento novo diz qual fatura quitou; os antigos valem no mês do vencimento.
        (t.payBillMonth
          ? t.payBillMonth === month
          : monthOf(t.date) === monthOf(dueDate)),
    )
    .reduce((s, t) => s + t.amountCents, 0);
  return {
    card,
    month,
    dueDate,
    closingDate,
    totalCents,
    paidCents,
    pendingCents: Math.max(0, totalCents - paidCents),
    isClosed: today > closingDate,
  };
};

// ---- resumo do mês -------------------------------------------------------

export const sumKind = (txs: FinanceTx[], kind: FinanceKind): number =>
  txs
    .filter((t) => t.kind === kind && !t.isAdjustment)
    .reduce((s, t) => s + t.amountCents, 0);

export const byCategory = (txs: FinanceTx[]): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const t of txs) {
    if (t.kind !== 'out' || t.isAdjustment) continue;
    for (const part of categoryParts(t)) {
      out[part.categoryId] = (out[part.categoryId] ?? 0) + part.amountCents;
    }
  }
  return out;
};

export const byLabel = (
  txs: FinanceTx[],
  pick: (t: FinanceTx) => string[],
): Record<string, number> => {
  const out: Record<string, number> = {};
  for (const t of txs) {
    if (t.kind !== 'out') continue;
    for (const id of pick(t)) out[id] = (out[id] ?? 0) + t.amountCents;
  }
  return out;
};

/** Contas fixas ativas que ainda não foram lançadas no mês. */
export const pendingRecurring = (
  recurring: FinanceRecurring[],
  month: string,
  txs: FinanceTx[],
): FinanceRecurring[] =>
  recurring.filter(
    (r) =>
      r.isActive && !txs.some((t) => t.recurringId === r.id && monthOf(t.date) === month),
  );

/**
 * Quanto ainda dá para gastar por dia até o fim do mês.
 * planned = orçamento total (ou renda esperada); contas fixas que ainda vão
 * cair já são descontadas.
 */
export const canSpendToday = (
  plannedCents: number,
  spentCents: number,
  pendingFixedCents: number,
  today: string,
): { perDayCents: number; leftCents: number; daysLeft: number } => {
  const month = monthOf(today);
  const daysLeft = daysInMonth(month) - Number(today.slice(8, 10)) + 1;
  const leftCents = plannedCents - spentCents - pendingFixedCents;
  return {
    leftCents,
    daysLeft,
    perDayCents: leftCents > 0 ? Math.floor(leftCents / daysLeft) : 0,
  };
};

export interface MonthForecast {
  month: string;
  fixedOutCents: number;
  installmentsCents: number;
  variableCents: number;
  /** Parcelas de dívidas que não são contas fixas. */
  debtsCents: number;
  totalOutCents: number;
  incomeCents: number;
  byCategory: Record<string, number>;
}

/**
 * Previsão de um mês: contas fixas + parcelas já lançadas nele + média dos
 * últimos 3 meses (com dados) de cada categoria, sem contar fixas e parcelas.
 */
export const forecastMonth = (
  month: string,
  allTxs: FinanceTx[],
  recurring: FinanceRecurring[],
  expectedIncomeCents: number | undefined,
  debts?: { totalCents: number; excludeTxIds: ReadonlySet<string> },
): MonthForecast => {
  const inMonth = allTxs.filter((t) => monthOf(t.date) === month);
  const installments = inMonth.filter((t) => t.installment && t.kind === 'out');
  const installmentsCents = installments.reduce((s, t) => s + t.amountCents, 0);
  const occ = monthOccurrences(recurring, month, []);
  const fixedOut = occ.filter((o) => o.r.kind === 'out');
  const fixedOutCents = fixedOut.reduce((s, o) => s + o.amountCents, 0);

  const prevMonths = [1, 2, 3]
    .map((k) => addMonths(month, -k))
    // Um mês futuro que só tem parcelas já lançadas não diz quanto se costuma gastar.
    .filter((m) => allTxs.some((t) => monthOf(t.date) === m && !t.installment));
  const cat: Record<string, number> = {};
  for (const m of prevMonths) {
    const variable = allTxs.filter(
      (t) =>
        monthOf(t.date) === m &&
        !t.recurringId &&
        !t.installment &&
        !debts?.excludeTxIds.has(t.id),
    );
    for (const [id, v] of Object.entries(byCategory(variable))) {
      cat[id] = (cat[id] ?? 0) + v;
    }
  }
  let variableCents = 0;
  for (const id of Object.keys(cat)) {
    cat[id] = Math.round(cat[id] / prevMonths.length);
    variableCents += cat[id];
  }
  for (const t of installments)
    cat[t.categoryId] = (cat[t.categoryId] ?? 0) + t.amountCents;
  for (const o of fixedOut) {
    cat[o.r.categoryId] = (cat[o.r.categoryId] ?? 0) + o.amountCents;
  }

  const avgIncome = prevMonths.length
    ? Math.round(
        prevMonths.reduce(
          (s, m) =>
            s +
            sumKind(
              allTxs.filter((t) => monthOf(t.date) === m),
              'in',
            ),
          0,
        ) / prevMonths.length,
      )
    : occ.filter((o) => o.r.kind === 'in').reduce((s, o) => s + o.amountCents, 0);

  const debtsCents = debts?.totalCents ?? 0;
  return {
    month,
    fixedOutCents,
    installmentsCents,
    variableCents,
    debtsCents,
    totalOutCents: fixedOutCents + installmentsCents + variableCents + debtsCents,
    incomeCents: expectedIncomeCents ?? avgIncome,
    byCategory: cat,
  };
};

// ---- transferência rápida --------------------------------------------------

/**
 * "transferir 500 Nubank para Itaú" → origem, destino e valor. Só aceita
 * quando as duas contas existem e são diferentes; senão devolve `error`
 * (nunca adivinha valor ou conta). Devolve null se não for uma transferência.
 */
export const parseTransferInput = (
  raw: string,
  accounts: FinanceAccount[],
):
  | { amountCents: number; fromId: string; toId: string }
  | { error: 'valor' | 'conta' }
  | null => {
  const m = /^\s*transferir\s+(\S+)\s+(.+?)\s+para\s+(.+?)\s*$/i.exec(raw);
  if (!m) return null;
  const amountCents = parseMoneyToCents(m[1]);
  if (!amountCents || amountCents <= 0) return { error: 'valor' };
  const find = (name: string): FinanceAccount | undefined =>
    accounts.find((a) => !a.archived && normalizeWord(a.name) === normalizeWord(name));
  const from = find(m[2]);
  const to = find(m[3]);
  if (!from || !to || from.id === to.id) return { error: 'conta' };
  return { amountCents, fromId: from.id, toId: to.id };
};
