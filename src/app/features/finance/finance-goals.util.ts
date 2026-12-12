import { addMonths, monthOf } from './finance-calc.util';
import { FinanceGoal } from './finance.model';

export interface GoalView {
  goal: FinanceGoal;
  savedCents: number;
  remainingCents: number;
  pct: number;
  /** Meses até o prazo, contando o atual; null sem prazo. */
  monthsLeft: number | null;
  /** Quanto guardar por mês para chegar no prazo; null sem prazo ou já atingida. */
  perMonthCents: number | null;
  /** Média guardada por mês nos últimos 3 meses. */
  recentPerMonthCents: number;
  /** Mês previsto para atingir no ritmo recente; null sem ritmo. */
  etaMonth: string | null;
  status: 'done' | 'reached' | 'late' | 'behind' | 'ok' | 'no-deadline';
}

/** Metas salvas válidas; tolera configuração antiga ou corrompida. */
export const validGoals = (goals: FinanceGoal[] | undefined): FinanceGoal[] =>
  (Array.isArray(goals) ? goals : []).filter(
    (g) =>
      !!g &&
      typeof g.id === 'string' &&
      typeof g.name === 'string' &&
      Number.isInteger(g.targetCents) &&
      g.targetCents > 0,
  );

const moves = (g: FinanceGoal): { date: string; amountCents: number }[] =>
  (Array.isArray(g.moves) ? g.moves : []).filter(
    (m) => !!m && Number.isInteger(m.amountCents) && typeof m.date === 'string',
  );

export const goalSaved = (g: FinanceGoal): number =>
  Math.max(
    0,
    moves(g).reduce((s, m) => s + m.amountCents, 0),
  );

const monthsBetween = (from: string, to: string): number => {
  const [fy, fm] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  const years = (ty - fy) * 12;
  return years + (tm - fm);
};

export const goalView = (
  g: FinanceGoal,
  today: string,
  /** Saldo da conta ligada à meta; quando informado, vale no lugar dos depósitos. */
  linkedCents?: number,
): GoalView => {
  const savedCents = linkedCents === undefined ? goalSaved(g) : Math.max(0, linkedCents);
  const remainingCents = Math.max(0, g.targetCents - savedCents);
  const pct = Math.min(100, Math.floor((savedCents * 100) / g.targetCents));
  const cur = monthOf(today);
  const hasDeadline = !!g.deadline && /^\d{4}-\d{2}$/.test(g.deadline);
  const monthsLeft = hasDeadline ? monthsBetween(cur, g.deadline as string) + 1 : null;
  const perMonthCents =
    remainingCents && monthsLeft !== null && monthsLeft > 0
      ? Math.ceil(remainingCents / monthsLeft)
      : null;
  const since = addMonths(cur, -2);
  const recent = moves(g)
    .filter((m) => monthOf(m.date) >= since && monthOf(m.date) <= cur)
    .reduce((s, m) => s + m.amountCents, 0);
  const recentPerMonthCents = Math.max(0, Math.round(recent / 3));
  const etaMonth =
    remainingCents && recentPerMonthCents
      ? addMonths(cur, Math.ceil(remainingCents / recentPerMonthCents) - 1)
      : null;
  let status: GoalView['status'];
  if (g.doneOn) status = 'done';
  else if (!remainingCents) status = 'reached';
  else if (monthsLeft === null) status = 'no-deadline';
  else if (monthsLeft <= 0) status = 'late';
  else if (!etaMonth || etaMonth > (g.deadline as string)) status = 'behind';
  else status = 'ok';
  return {
    goal: g,
    savedCents,
    remainingCents,
    pct,
    monthsLeft,
    perMonthCents,
    recentPerMonthCents,
    etaMonth,
    status,
  };
};

/** Registra depósito (positivo) ou retirada (negativa, limitada ao guardado). */
export const goalMove = (
  g: FinanceGoal,
  date: string,
  amountCents: number,
): FinanceGoal => {
  const amt = amountCents < 0 ? -Math.min(-amountCents, goalSaved(g)) : amountCents;
  if (!amt) return g;
  return { ...g, moves: [...moves(g), { date, amountCents: amt }] };
};
