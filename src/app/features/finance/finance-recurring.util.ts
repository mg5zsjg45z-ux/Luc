import { FinanceRecurring, FinanceTx, RecurrenceEvery } from './finance.model';
import { addMonths, dateInMonth, monthOf, normalizeWord } from './finance-calc.util';

const STEP_MONTHS: Partial<Record<RecurrenceEvery, number>> = {
  month: 1,
  quarter: 3,
  semester: 6,
  year: 12,
};
/** Âncora fixa quando uma série não mensal não tem data de início (determinístico). */
const FALLBACK_ANCHOR_MONTH = '2000-01';

const monthsBetween = (a: string, b: string): number => {
  const years = Number(b.slice(0, 4)) - Number(a.slice(0, 4));
  const months = Number(b.slice(5, 7)) - Number(a.slice(5, 7));
  const yearMonths = years * 12;
  return yearMonths + months;
};

const addDays = (date: string, delta: number): string => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
};
const daysBetween = (a: string, b: string): number =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** Valor vigente em `date`, considerando os reajustes. */
export const amountOn = (r: FinanceRecurring, date: string): number => {
  const hit = [...(r.priceHistory ?? [])]
    .filter((p) => p.date <= date)
    .sort((a, b) => b.date.localeCompare(a.date))[0];
  return hit ? hit.amountCents : r.amountCents;
};

/** Vencimentos da série no mês (datas AAAA-MM-DD). Pausada não vence; cancelada para na data. */
export const occurrencesInMonth = (r: FinanceRecurring, month: string): string[] => {
  if (!r.isActive || r.paused) return [];
  const every = r.every ?? 'month';
  let dates: string[] = [];
  if (every === 'week' || every === 'biweek') {
    const step = every === 'week' ? 7 : 14;
    const anchor = r.startDate ?? dateInMonth(FALLBACK_ANCHOR_MONTH, r.day);
    const first = `${month}-01`;
    const last = dateInMonth(month, 31);
    let d = anchor;
    if (d < first) d = addDays(d, Math.ceil(daysBetween(d, first) / step) * step);
    for (; d <= last; d = addDays(d, step)) if (d >= first) dates.push(d);
  } else {
    const step = STEP_MONTHS[every] ?? 1;
    const anchorMonth = r.startDate ? monthOf(r.startDate) : FALLBACK_ANCHOR_MONTH;
    const diff = monthsBetween(anchorMonth, month);
    if (diff >= 0 && diff % step === 0) dates = [dateInMonth(month, r.day)];
  }
  return dates.filter(
    (d) => (!r.startDate || d >= r.startDate) && (!r.canceledOn || d <= r.canceledOn),
  );
};

/**
 * Id fixo do lançamento de uma conta fixa num dia: dois aparelhos que lançam
 * a mesma ocorrência antes de sincronizar gravam o mesmo registro, e não dois.
 */
export const recurringOccurrenceId = (recurringId: string, date: string): string =>
  `rec-${recurringId}-${date}`;

/** Data original do vencimento, guardada no id mesmo se o lançamento mudou de data. */
const occurrenceDateOfId = (recurringId: string, txId: string): string | null => {
  const prefix = `rec-${recurringId}-`;
  const date = txId.startsWith(prefix) ? txId.slice(prefix.length) : '';
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
};

/**
 * O que identifica um vencimento. Fora das séries semanais há no máximo um por
 * mês, então trocar o dia da conta não cria um segundo vencimento no mesmo mês.
 */
const occurrenceKey = (r: FinanceRecurring, date: string): string =>
  r.every === 'week' || r.every === 'biweek' ? date : monthOf(date);

export interface Occurrence {
  r: FinanceRecurring;
  date: string;
  amountCents: number;
  paid: boolean;
}

/** Vencimentos do mês e se cada um já virou lançamento (idempotente por série + data). */
export const monthOccurrences = (
  recurring: FinanceRecurring[],
  month: string,
  txs: FinanceTx[],
): Occurrence[] => {
  const bySeries = new Map<string, FinanceTx[]>();
  for (const t of txs) {
    if (!t.recurringId) continue;
    const list = bySeries.get(t.recurringId);
    if (list) list.push(t);
    else bySeries.set(t.recurringId, [t]);
  }
  return recurring
    .flatMap((r) => {
      const posted = new Set(
        (bySeries.get(r.id) ?? []).map((t) =>
          occurrenceKey(r, occurrenceDateOfId(r.id, t.id) ?? t.date),
        ),
      );
      return occurrencesInMonth(r, month).map((date) => ({
        r,
        date,
        amountCents: amountOn(r, date),
        paid: posted.has(occurrenceKey(r, date)),
      }));
    })
    .sort((a, b) => a.date.localeCompare(b.date));
};

/** Custo mensal equivalente (para a central de assinaturas). */
export const monthlyCost = (r: FinanceRecurring): number => {
  switch (r.every ?? 'month') {
    case 'week':
      return Math.round((r.amountCents * 52) / 12);
    case 'biweek':
      return Math.round((r.amountCents * 26) / 12);
    case 'quarter':
      return Math.round(r.amountCents / 3);
    case 'semester':
      return Math.round(r.amountCents / 6);
    case 'year':
      return Math.round(r.amountCents / 12);
    default:
      return r.amountCents;
  }
};

export const annualCost = (r: FinanceRecurring): number => monthlyCost(r) * 12;

/** Próximo vencimento em ou depois de `from` (olha até 24 meses). */
export const nextCharge = (r: FinanceRecurring, from: string): string | null => {
  let m = monthOf(from);
  for (let i = 0; i < 24; i++, m = addMonths(m, 1)) {
    const hit = occurrencesInMonth(r, m).find((d) => d >= from);
    if (hit) return hit;
  }
  return null;
};

/** Séries que parecem a mesma cobrança duas vezes (mesmo nome e mesmo valor). */
export const findDuplicateSeries = (recurring: FinanceRecurring[]): string[][] => {
  const groups = new Map<string, string[]>();
  for (const r of recurring.filter(
    (x) => x.isActive && !x.canceledOn && x.kind === 'out',
  )) {
    const key = `${normalizeWord(r.desc)}|${r.amountCents}`;
    groups.set(key, [...(groups.get(key) ?? []), r.id]);
  }
  return [...groups.values()].filter((ids) => ids.length > 1);
};

/**
 * Vencimentos já vencidos (até `today`) que devem virar lançamento sozinhos:
 * só séries com autoPost (padrão das antigas) e ainda não lançados. `deletedIds`:
 * lançamentos que o usuário apagou; o vencimento deles não é lançado de novo.
 */
export const dueToAutoPost = (
  recurring: FinanceRecurring[],
  month: string,
  txs: FinanceTx[],
  today: string,
  deletedIds: ReadonlySet<string> = new Set(),
): Occurrence[] =>
  monthOccurrences(recurring, month, txs).filter(
    (o) =>
      !o.paid &&
      o.date <= today &&
      o.r.autoPost !== false &&
      ![...deletedIds].some((id) => {
        const date = occurrenceDateOfId(o.r.id, id);
        return !!date && occurrenceKey(o.r, date) === occurrenceKey(o.r, o.date);
      }),
  );

/** Altera o valor e guarda o reajuste no histórico (a partir de `date`). */
export const withPriceChange = (
  r: FinanceRecurring,
  newAmountCents: number,
  date: string,
): FinanceRecurring =>
  newAmountCents === amountOn(r, date)
    ? r
    : {
        ...r,
        amountCents: newAmountCents,
        priceHistory: [
          ...(r.priceHistory?.length
            ? r.priceHistory
            : [{ date: r.startDate ?? '1900-01-01', amountCents: r.amountCents }]
          ).filter((p) => p.date !== date),
          { date, amountCents: newAmountCents },
        ],
      };

/**
 * Corrige o valor mostrado nos ajustes. Com reajustes no histórico, é ele que
 * vale nos vencimentos: o valor novo passa a valer hoje, ou no reajuste futuro
 * já marcado, sem mexer no que ficou para trás.
 */
export const withEditedAmount = (
  r: FinanceRecurring,
  amountCents: number,
  today: string,
): FinanceRecurring => {
  if (!r.priceHistory?.length) return { ...r, amountCents };
  const last = r.priceHistory.reduce((a, b) => (b.date >= a.date ? b : a));
  if (last.date <= today)
    return { ...withPriceChange(r, amountCents, today), amountCents };
  return {
    ...r,
    amountCents,
    priceHistory: r.priceHistory.map((p) => (p === last ? { ...p, amountCents } : p)),
  };
};
