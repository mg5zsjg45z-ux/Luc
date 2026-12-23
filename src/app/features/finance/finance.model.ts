/**
 * Aba Finanças do Luc. Todos os valores em centavos (inteiros) para não haver
 * erro de arredondamento. Datas sempre AAAA-MM-DD, meses AAAA-MM.
 */

export type FinanceAccountType = 'pix' | 'cash' | 'card';

/** Versão atual do formato de `luc-finance:cfg`. Migração em finance-migrate.util.ts. */
export const FINANCE_SCHEMA_VERSION = 2;

/** Natureza da conta (onde o dinheiro está), separada do meio de pagamento (Pix etc.). */
export type FinanceAccountKind =
  | 'checking'
  | 'savings'
  | 'digital'
  | 'cash'
  | 'wallet'
  | 'investment'
  | 'international'
  | 'benefit'
  | 'custom';

export interface FinanceAccount {
  id: string;
  name: string;
  type: FinanceAccountType;
  /** Só cartão: dia em que a fatura fecha (1-31). */
  closingDay?: number;
  /** Só cartão: dia em que a fatura vence (1-31). */
  dueDay?: number;
  color?: string;
  kind?: FinanceAccountKind;
  institution?: string;
  icon?: string;
  /** Moeda ISO 4217; vazio = BRL. */
  currency?: string;
  /** Saldo inicial em centavos (pode ser negativo) e a data a partir da qual vale. */
  initialBalanceCents?: number;
  initialBalanceDate?: string;
  /** Só cartão: limite total em centavos. */
  limitCents?: number;
  /** Só cartão: limite compartilhado com outro cartão (id do cartão principal). */
  sharedLimitWith?: string;
  /** Arquivada: some das listas, mas o histórico continua. */
  archived?: boolean;
}

export interface FinanceCategory {
  id: string;
  name: string;
  emoji: string;
  /** Orçamento mensal opcional, em centavos. */
  budgetCents?: number;
  /** Palavras que fazem o lançamento rápido escolher esta categoria. */
  keywords: string[];
  isIncome?: boolean;
  /** Nome de ícone Material (ex.: shopping_cart); vazio = padrão pelo id. */
  icon?: string;
  /** Período em que `budgetCents` vale; vazio = mensal. */
  budgetPeriod?: BudgetPeriod;
  /** Grupo no método 50/30/20: necessidades, desejos ou poupança. */
  group?: BudgetGroup;
}

export type BudgetPeriod = 'week' | 'month' | 'year';
export type BudgetGroup = 'needs' | 'wants' | 'saving';
/** O usuário escolhe o método; nenhum é imposto. */
export type BudgetMethod = 'traditional' | 'envelope' | 'zero' | 'rule503020';

export interface FinanceBudgetCfg {
  method: BudgetMethod;
  /** 50/30/20 editável, em % (somam 100). */
  percents?: { needs: number; wants: number; saving: number };
  /** Avisos opcionais, em % do limite (ex.: 50, 75, 90, 100). Vazio = sem aviso. */
  alertAt?: number[];
}

/** Pessoa (esposa, Lucas...) ou etiqueta livre, sempre com cor. */
export interface FinanceLabel {
  id: string;
  name: string;
  color: string;
}

export interface FinanceRecurring {
  id: string;
  desc: string;
  amountCents: number;
  kind: FinanceKind;
  categoryId: string;
  accountId: string;
  /** Dia do mês em que entra. */
  day: number;
  personId?: string;
  isActive: boolean;
  /** Frequência; vazio = mensal (dados antigos). */
  every?: RecurrenceEvery;
  /** Início da série (AAAA-MM-DD); âncora das frequências que não são mensais. */
  startDate?: string;
  /** Pausada: não gera vencimentos nem entra na previsão. */
  paused?: boolean;
  /** Cancelada em (AAAA-MM-DD): vencimentos depois disso deixam de existir. */
  canceledOn?: string;
  /** Assinatura (aparece na central de assinaturas). */
  isSubscription?: boolean;
  /** true = lança sozinha quando o dia chega (padrão das antigas); false = só vira lançamento ao marcar como paga. */
  autoPost?: boolean;
  /** Reajustes: a partir de `date` o valor passou a ser `amountCents`. */
  priceHistory?: { date: string; amountCents: number }[];
}

export type RecurrenceEvery =
  | 'week'
  | 'biweek'
  | 'month'
  | 'quarter'
  | 'semester'
  | 'year';

export type FinanceKind = 'out' | 'in';

/** `transfer` move dinheiro entre contas próprias (inclui pagar fatura) e nunca é receita nem despesa. */
export type FinanceTxKind = FinanceKind | 'transfer';

export interface FinanceTx {
  id: string;
  date: string;
  desc: string;
  amountCents: number;
  kind: FinanceTxKind;
  /** Só transferência: conta de destino (accountId é a de origem). */
  toAccountId?: string;
  /** Só pagamento de fatura: mês (AAAA-MM) da fatura que esta transferência quita. */
  payBillMonth?: string;
  /**
   * Divisão entre categorias (2 ou mais partes que somam `amountCents`). `categoryId`
   * guarda a categoria da maior parte, para clientes que não conhecem a divisão.
   */
  splits?: { categoryId: string; amountCents: number }[];
  /** Nota livre do lançamento (opcional). */
  note?: string;
  /** Ajuste de conciliação: acerta o saldo da conta sem contar como receita/despesa. */
  isAdjustment?: boolean;
  categoryId: string;
  accountId: string;
  personId?: string;
  tagIds?: string[];
  /** Parcelas: "2 de 10" e um id comum a todas. */
  installment?: { n: number; total: number; groupId: string };
  /** Lançado automaticamente por uma conta fixa. */
  recurringId?: string;
  /** Código do banco (FITID) de um extrato importado: evita duplicar. */
  importId?: string;
  /** Lote de importação de extrato: permite desfazer a importação inteira. */
  importBatch?: string;
}

/** Regra automática: SE a descrição contém o texto (e o resto bate), ENTÃO aplica. */
export interface FinanceRule {
  id: string;
  /** Palavras que precisam aparecer na descrição (sem diferenciar acentos). */
  contains: string;
  kind?: 'in' | 'out';
  minCents?: number;
  maxCents?: number;
  setCategoryId?: string;
  addTagId?: string;
  setPersonId?: string;
  /** false = desligada; ausente = ligada. */
  enabled?: boolean;
}

/** Meta de economia: o dinheiro guardado é registrado à parte, não vira gasto. */
export interface FinanceGoal {
  id: string;
  name: string;
  targetCents: number;
  /** Prazo opcional, AAAA-MM. */
  deadline?: string;
  icon?: string;
  /** Depósitos (positivos) e retiradas (negativos). */
  moves: { date: string; amountCents: number }[];
  /** Data em que foi marcada como concluída. */
  doneOn?: string;
  /** Conta (ex.: poupança) cujo saldo é o valor guardado; ausente = depósitos manuais. */
  accountId?: string;
}

/** Dívida ou financiamento: saldo informado pelo usuário, juros ao mês e parcela. */
export interface FinanceDebt {
  id: string;
  name: string;
  balanceCents: number;
  /** Juros ao mês em %, ex.: 1.99. */
  monthlyRatePct: number;
  /** Parcela ou pagamento mínimo mensal. */
  paymentCents: number;
  /** Pagamentos registrados (abatem o saldo). */
  payments?: FinanceDebtPayment[];
  /**
   * Último mês (AAAA-MM) cujos juros já estão em `balanceCents`. Ausente em
   * dívidas antigas com juros: o saldo atual é pedido antes do próximo pagamento.
   */
  interestMonth?: string;
  /** Cartão cuja fatura já representa esta dívida; '' = é separada; ausente = não respondido. */
  cardId?: string;
  /** Conta fixa que é a parcela desta dívida; '' = não é; ausente = não respondido. */
  recurringId?: string;
  creditor?: string;
  /** Dia do mês em que a parcela vence (1-31). */
  dueDay?: number;
  /** Desde quando o vencimento é acompanhado (não acusa atraso anterior). */
  dueSince?: string;
  /** Marcação do usuário; o atraso também é calculado pelo vencimento. */
  status?: 'late' | 'negotiated';
  /** Parcelas restantes informadas; ausente = calculadas. */
  installmentsLeft?: number;
  /** Quitada: para onde vai a parcela liberada. */
  freedTo?: 'next' | 'reserve' | 'later';
  /** Termos antes do último acordo, para desfazer. */
  previous?: FinanceDebtTerms;
}

export interface FinanceDebtTerms {
  balanceCents: number;
  monthlyRatePct: number;
  paymentCents: number;
  /** Quantos pagamentos havia quando o acordo foi aceito. */
  paymentsCount: number;
  interestMonth?: string;
  installmentsLeft?: number;
  status?: 'late' | 'negotiated';
}

/** Preferências do plano de dívidas. */
export interface FinanceDebtPlanCfg {
  extraCents?: number;
  strategy?: 'avalanche' | 'snowball';
  /** A partir de quantos % ao mês a dívida é considerada cara (padrão 2). */
  expensiveRatePct?: number;
  /** Meses de gastos na reserva de emergência (padrão 6). */
  reserveMonths?: number;
}

export interface FinanceDebtPayment {
  date: string;
  amountCents: number;
  /** Juros cobrados neste pagamento; o resto de `amountCents` abateu a dívida. */
  interestCents?: number;
  /** Lançamento que saiu da conta por este pagamento. */
  txId?: string;
  /** true = o lançamento foi criado pelo registro do pagamento. */
  txCreated?: boolean;
}

/** Lançamento favorito: um toque cria o lançamento de hoje com estes dados. */
export interface FinanceFavorite {
  id: string;
  desc: string;
  amountCents: number;
  kind: FinanceKind;
  categoryId: string;
  accountId: string;
  personId?: string;
}

/** Filtro da lista salvo com nome (campos iguais aos do filtro da tela). */
export interface FinanceSavedFilter {
  id: string;
  name: string;
  text?: string;
  kind?: FinanceTxKind | '';
  categoryId?: string;
  accountId?: string;
  personId?: string;
  tagId?: string;
  minCents?: number | null;
  maxCents?: number | null;
}

export interface FinanceDashboardItem {
  id: string;
  hidden?: boolean;
}

export interface FinanceCfg {
  schemaVersion?: number;
  budget?: FinanceBudgetCfg;
  /** Ajustes do orçamento de um mês específico (mover/copiar valores): mês → categoria → centavos. */
  budgetByMonth?: Record<string, Record<string, number>>;
  /** Ordem e visibilidade dos blocos do painel; ausente = padrão. */
  dashboard?: FinanceDashboardItem[];
  /** Regras SE/ENTÃO, em ordem de prioridade. */
  rules?: FinanceRule[];
  /** Metas de economia. */
  goals?: FinanceGoal[];
  /** Dívidas e financiamentos. */
  debts?: FinanceDebt[];
  debtPlan?: FinanceDebtPlanCfg;
  /** Lançamentos favoritos (um toque). */
  favorites?: FinanceFavorite[];
  /** Filtros da lista salvos com nome. */
  savedFilters?: FinanceSavedFilter[];
  accounts: FinanceAccount[];
  categories: FinanceCategory[];
  people: FinanceLabel[];
  tags: FinanceLabel[];
  recurring: FinanceRecurring[];
  /** Renda esperada por mês; vazio = média dos últimos meses. */
  expectedIncomeCents?: number;
  /** Palavra → categoria, aprendido com o uso. */
  learned: Record<string, string>;
}

export const FINANCE_COLORS = [
  '#4dd0a7',
  '#7c8cff',
  '#ff8a80',
  '#ffb74d',
  '#f06292',
  '#4fc3f7',
  '#aed581',
  '#ba68c8',
  '#90a4ae',
];

export const DEFAULT_FINANCE_CFG: FinanceCfg = {
  accounts: [
    { id: 'pix', name: 'Pix / conta', type: 'pix' },
    { id: 'cash', name: 'Dinheiro', type: 'cash' },
  ],
  categories: [
    {
      id: 'mercado',
      name: 'Mercado',
      emoji: '🛒',
      keywords: ['mercado', 'supermercado', 'feira', 'padaria', 'atacadao', 'assai'],
    },
    {
      id: 'comer-fora',
      name: 'Comer fora',
      emoji: '🍔',
      keywords: ['ifood', 'lanche', 'restaurante', 'pizza', 'almoco', 'jantar', 'cafe'],
    },
    {
      id: 'transporte',
      name: 'Transporte',
      emoji: '🚗',
      keywords: ['uber', '99', 'gasolina', 'combustivel', 'onibus', 'estacionamento'],
    },
    {
      id: 'casa',
      name: 'Casa',
      emoji: '🏠',
      keywords: ['aluguel', 'luz', 'agua', 'internet', 'condominio', 'gas', 'energia'],
    },
    {
      id: 'saude',
      name: 'Saúde',
      emoji: '💊',
      keywords: ['farmacia', 'remedio', 'consulta', 'exame', 'plano'],
    },
    {
      id: 'lucas',
      name: 'Lucas',
      emoji: '👶',
      keywords: ['fralda', 'lucas', 'bebe', 'pediatra', 'leite'],
    },
    {
      id: 'estudo',
      name: 'Estudo',
      emoji: '📚',
      keywords: ['curso', 'livro', 'estrategia', 'faculdade', 'mensalidade'],
    },
    {
      id: 'lazer',
      name: 'Lazer',
      emoji: '🎉',
      keywords: ['cinema', 'netflix', 'spotify', 'viagem', 'show', 'jogo'],
    },
    { id: 'outros', name: 'Outros', emoji: '📦', keywords: [] },
    {
      id: 'renda',
      name: 'Renda',
      emoji: '💰',
      keywords: ['salario', 'pagamento', 'renda', 'plantao', 'bolsa', 'pix recebido'],
      isIncome: true,
    },
  ],
  people: [],
  tags: [],
  recurring: [],
  learned: {},
  schemaVersion: FINANCE_SCHEMA_VERSION,
};

export const FALLBACK_OUT_CATEGORY = 'outros';
export const FALLBACK_IN_CATEGORY = 'renda';
