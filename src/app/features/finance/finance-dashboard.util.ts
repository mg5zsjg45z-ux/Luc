import { FinanceDashboardItem } from './finance.model';

export interface DashboardBlock {
  id: string;
  label: string;
  icon: string;
}

/** Blocos do painel na ordem padrão. */
export const DASHBOARD_BLOCKS: readonly DashboardBlock[] = [
  { id: 'tiles', label: 'Resumo do mês', icon: 'insights' },
  { id: 'accounts', label: 'Contas e patrimônio', icon: 'account_balance' },
  { id: 'quick', label: 'Lançamento rápido', icon: 'bolt' },
  { id: 'forecast', label: 'Previsão do próximo mês', icon: 'trending_up' },
  { id: 'agenda', label: 'Assinaturas e calendário', icon: 'event' },
  { id: 'budget', label: 'Orçamento', icon: 'account_balance_wallet' },
  { id: 'goals', label: 'Metas de economia', icon: 'flag' },
  { id: 'debts', label: 'Dívidas e financiamentos', icon: 'credit_score' },
  { id: 'invest', label: 'Simulador de investimentos', icon: 'trending_up' },
  { id: 'reports', label: 'Categorias, pessoas e tags', icon: 'pie_chart' },
  { id: 'list', label: 'Lançamentos', icon: 'receipt_long' },
];

const KNOWN = new Set(DASHBOARD_BLOCKS.map((b) => b.id));

/**
 * Layout completo e válido: ignora ids desconhecidos ou repetidos e acrescenta
 * no fim os blocos que faltarem (ex.: blocos novos de versões futuras).
 */
export const dashboardLayout = (
  saved: FinanceDashboardItem[] | undefined,
): FinanceDashboardItem[] => {
  const seen = new Set<string>();
  const out: FinanceDashboardItem[] = [];
  for (const it of Array.isArray(saved) ? saved : []) {
    if (!it || typeof it.id !== 'string' || !KNOWN.has(it.id) || seen.has(it.id)) {
      continue;
    }
    seen.add(it.id);
    out.push(it.hidden === true ? { id: it.id, hidden: true } : { id: it.id });
  }
  for (const b of DASHBOARD_BLOCKS) {
    if (!seen.has(b.id)) {
      out.push({ id: b.id });
    }
  }
  return out;
};

/** Move um bloco uma posição para cima (-1) ou para baixo (+1). */
export const moveBlock = (
  layout: FinanceDashboardItem[],
  id: string,
  dir: -1 | 1,
): FinanceDashboardItem[] => {
  const i = layout.findIndex((it) => it.id === id);
  const j = i + dir;
  if (i < 0 || j < 0 || j >= layout.length) {
    return layout;
  }
  const out = [...layout];
  [out[i], out[j]] = [out[j], out[i]];
  return out;
};

export const toggleBlock = (
  layout: FinanceDashboardItem[],
  id: string,
): FinanceDashboardItem[] =>
  layout.map((it) =>
    it.id !== id ? it : it.hidden ? { id: it.id } : { id: it.id, hidden: true },
  );

/** id → posição (para CSS order) e id → visível. */
export const dashboardView = (
  layout: FinanceDashboardItem[],
): { order: Record<string, number>; show: Record<string, boolean> } => {
  const order: Record<string, number> = {};
  const show: Record<string, boolean> = {};
  layout.forEach((it, i) => {
    order[it.id] = i;
    show[it.id] = !it.hidden;
  });
  return { order, show };
};

/** Visão da aba: painel completo (A) ou lista do mês em primeiro lugar (B). */
export type FinanceViewMode = 'panel' | 'list';

/** Blocos que a visão Lista mostra, na ordem. */
const LIST_VIEW_ORDER = ['quick', 'list', 'accounts', 'agenda'] as const;

/**
 * Na visão Lista só aparecem lançamento rápido, lista, contas e agenda, nessa
 * ordem; o layout salvo do painel não é alterado.
 */
export const dashboardViewFor = (
  layout: FinanceDashboardItem[],
  mode: FinanceViewMode,
): { order: Record<string, number>; show: Record<string, boolean> } => {
  if (mode !== 'list') {
    return dashboardView(layout);
  }
  const order: Record<string, number> = {};
  const show: Record<string, boolean> = {};
  layout.forEach((it) => {
    const i = (LIST_VIEW_ORDER as readonly string[]).indexOf(it.id);
    show[it.id] = i >= 0;
    order[it.id] = i >= 0 ? i : 99;
  });
  return { order, show };
};
