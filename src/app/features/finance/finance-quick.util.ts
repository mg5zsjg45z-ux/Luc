import { ruleCategory } from './finance-rules.util';
import {
  FinanceAccount,
  FinanceCategory,
  FinanceKind,
  FinanceRule,
} from './finance.model';
import {
  dateInMonth,
  guessCategory,
  monthOf,
  normalizeWord,
  parseMoneyToCents,
} from './finance-calc.util';

/** Palavras que mostram que "pagamento" é de uma conta, e não dinheiro recebido. */
const BILL_WORDS = /\b(fatura|boleto|conta|parcela|cartao|divida|emprestimo)\b/;

/**
 * Lançamento rápido inteligente, 100% local e determinístico.
 * Exemplos: "85,90 mercado ontem", "120 gasolina cartão Nubank",
 * "3500 salário dia 5", "240 farmácia 3x", "90 internet todo dia 10",
 * "150 academia mensal", "200 livro #estudos".
 *
 * Regra de ouro: se houver dúvida (dois valores, conta desconhecida, data
 * impossível) devolve `problems` e NÃO salva; nunca chuta dinheiro.
 */
export interface SmartParse {
  amountCents: number;
  desc: string;
  kind: FinanceKind;
  installments: number;
  date: string;
  accountId?: string;
  categoryId: string;
  tagNames: string[];
  /** Conta fixa a criar ("todo dia 10", "mensal"). */
  recurringDay?: number;
  problems: string[];
}

export interface SmartCtx {
  today: string;
  accounts: FinanceAccount[];
  categories: FinanceCategory[];
  learned: Record<string, string>;
  rules?: FinanceRule[];
}

const isDay = (n: number): boolean => Number.isInteger(n) && n >= 1 && n <= 31;

export const parseSmartInput = (raw: string, ctx: SmartCtx): SmartParse | null => {
  const text = raw.trim();
  if (!text) return null;
  const problems: string[] = [];
  let kind: FinanceKind = 'out';
  let rest = text;
  if (rest.startsWith('+')) {
    kind = 'in';
    rest = rest.slice(1).trim();
  }
  let installments = 1;
  let date = ctx.today;
  let accountId: string | undefined;
  let recurringDay: number | undefined;
  const tagNames: string[] = [];

  const take = (re: RegExp, fn: (m: RegExpExecArray) => void): void => {
    const m = re.exec(rest);
    if (m) {
      fn(m);
      rest = `${rest.slice(0, m.index)} ${rest.slice(m.index + m[0].length)}`;
    }
  };

  take(/(^|\s)#([\p{L}\p{N}_-]+)/u, (m) => tagNames.push(m[2]));
  while (/(^|\s)#[\p{L}\p{N}_-]+/u.test(rest)) {
    take(/(^|\s)#([\p{L}\p{N}_-]+)/u, (m) => tagNames.push(m[2]));
  }
  take(/\b(\d{1,2})\s*x\b/i, (m) => {
    installments = Number(m[1]);
    if (installments < 2 || installments > 48) {
      problems.push('Parcelas devem ser de 2x a 48x.');
      installments = 1;
    }
  });
  take(/\btod[oa]s?\s+(?:o\s+)?dia\s+(\d{1,2})\b/i, (m) => {
    const d = Number(m[1]);
    if (isDay(d)) recurringDay = d;
    else problems.push(`Dia ${m[1]} não existe.`);
  });
  take(/\b(mensal|todo\s+m[eê]s)\b/i, () => {
    recurringDay = Number(ctx.today.slice(8, 10));
  });
  take(/\banteontem\b/i, () => (date = shiftDays(ctx.today, -2)));
  take(/\bontem\b/i, () => (date = shiftDays(ctx.today, -1)));
  take(/\bhoje\b/i, () => (date = ctx.today));
  take(/\bdia\s+(\d{1,2})\b/i, (m) => {
    const d = Number(m[1]);
    if (!isDay(d)) problems.push(`Dia ${m[1]} não existe.`);
    else {
      date = dateInMonth(monthOf(ctx.today), d);
    }
  });
  take(/\b(?:no\s+|na\s+)?cart[aã]o\s+([^\s#]+)/i, (m) => {
    const hit = ctx.accounts.find(
      (a) => !a.archived && normalizeWord(a.name).includes(normalizeWord(m[1])),
    );
    if (hit) accountId = hit.id;
    else problems.push(`Não achei o cartão "${m[1]}".`);
  });

  const tokens = rest.split(/\s+/).filter(Boolean);
  const moneyIdx = tokens
    .map((t, i) => (parseMoneyToCents(t) === null ? -1 : i))
    .filter((i) => i >= 0);
  if (moneyIdx.length === 0) return null;
  if (moneyIdx.length > 1) {
    problems.push(
      'Achei mais de um valor; deixe só um número (o resto escreva por extenso).',
    );
  }
  const amountCents = Math.abs(parseMoneyToCents(tokens[moneyIdx[0]]) as number);
  if (!amountCents) problems.push('O valor não pode ser zero.');
  const desc = tokens.filter((_, i) => i !== moneyIdx[0]).join(' ');

  // Conta citada pelo nome sem a palavra "cartão" (ex.: "120 gasolina Nubank").
  if (!accountId) {
    const named = ctx.accounts.find(
      (a) =>
        !a.archived && tokens.some((t) => normalizeWord(t) === normalizeWord(a.name)),
    );
    if (named) accountId = named.id;
  }

  if (kind === 'out') {
    const asIncome = guessCategory(desc, 'in', ctx.categories, ctx.learned);
    const incomeCat = ctx.categories.find((c) => c.id === asIncome);
    const explicit = desc
      .split(' ')
      .map(normalizeWord)
      .filter((w) => incomeCat?.keywords.map(normalizeWord).includes(w));
    // "pagamento" sozinho é entrada, mas "pagamento aluguel" é uma conta paga.
    const isBill =
      explicit.every((w) => w === 'pagamento') &&
      (BILL_WORDS.test(normalizeWord(desc)) ||
        guessCategory(desc, 'out', ctx.categories, ctx.learned) !==
          guessCategory('', 'out', ctx.categories, {}));
    if (explicit.length && !isBill) kind = 'in';
  }
  const categoryId =
    ruleCategory(ctx.rules, { desc, kind, amountCents }) ??
    guessCategory(desc, kind, ctx.categories, ctx.learned);
  if (installments > 1 && kind === 'in') problems.push('Entrada não pode ser parcelada.');
  return {
    amountCents,
    desc,
    kind,
    installments,
    date,
    accountId,
    categoryId,
    tagNames,
    recurringDay,
    problems,
  };
};

const shiftDays = (date: string, delta: number): string => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
};
