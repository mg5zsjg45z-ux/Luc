import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  OnDestroy,
  OnInit,
  signal,
  untracked,
} from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { map } from 'rxjs/operators';
import { DataInitStateService } from '../../core/data-init/data-init-state.service';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatTooltipModule } from '@angular/material/tooltip';
import { FinanceService } from './finance.service';
import { FinanceLockService } from './finance-lock.service';
import { FinanceAgendaComponent } from './finance-agenda.component';
import { FinanceGoalsComponent } from './finance-goals.component';
import { FinanceDebtsComponent } from './finance-debts.component';
import { FinanceReviewComponent } from './finance-review.component';
import { FinanceSplitComponent } from './finance-split.component';
import { FinanceAttachmentComponent } from './finance-attachment.component';
import { FinanceAttachmentService } from './finance-attachment.service';
import { FinanceFavoritesComponent } from './finance-favorites.component';
import { FinanceSavedFiltersComponent } from './finance-saved-filters.component';
import { validSplits } from './finance-splits.util';
import { FinanceInvestComponent } from './finance-invest.component';
import { FinanceSettingsComponent } from './finance-settings.component';
import { FinanceTx } from './finance.model';
import {
  addMonths,
  byCategory,
  byLabel,
  canSpendToday,
  cardBill,
  formatBRL,
  forecastMonth,
  MonthForecast,
  monthOf,
  parseMoneyToCents,
  parseTransferInput,
  sumKind,
} from './finance-calc.util';
import { accountIcon, categoryIcon } from './finance-icons.util';
import { monthOccurrences } from './finance-recurring.util';
import { parseSmartInput } from './finance-quick.util';
import {
  decodeBankText,
  parseStatement,
  PreviewRow,
  previewStatement,
  StatementRow,
} from './finance-statement.util';
import { BulkPatch, isFilterEmpty, matchesFilter, TxFilter } from './finance-filter.util';
import {
  DASHBOARD_BLOCKS,
  dashboardLayout,
  dashboardViewFor,
  FinanceViewMode,
  moveBlock,
  toggleBlock,
} from './finance-dashboard.util';
import { compareCategories, netWorthSeries } from './finance-compare.util';
import { validDebts } from './finance-debts.util';
import {
  cardQuestion,
  createdTxIds,
  debtForecast,
  debtMonthPlan,
  debtNetWorth,
  recurringQuestion,
} from './finance-debt-links.util';
import { accountBalance, cardAvailableLimit, netWorthCents } from './finance-ledger.util';
import {
  budgetLines,
  copyBudget,
  monthlyBudget,
  moveBudget,
  rule503020,
  unassignedCents,
} from './finance-budget.util';
import { csvToRows, tableToRows, txsToCsv } from './finance-csv.util';
import { XlsxError, xlsxToTable } from './finance-xlsx.util';

const MONTHS = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
];

export const monthLabel = (month: string): string => {
  const [y, m] = month.split('-').map(Number);
  return `${MONTHS[m - 1]} ${y}`;
};

const pct = (v: number, total: number): number =>
  total > 0 ? Math.min(100, Math.round((v / total) * 100)) : 0;

@Component({
  selector: 'finance-page',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FinanceAgendaComponent,
    FinanceGoalsComponent,
    FinanceDebtsComponent,
    FinanceReviewComponent,
    FinanceSplitComponent,
    FinanceAttachmentComponent,
    FinanceFavoritesComponent,
    FinanceSavedFiltersComponent,
    FinanceInvestComponent,
    FormsModule,
    MatButtonModule,
    MatIconModule,
    MatMenuModule,
    MatTooltipModule,
    FinanceSettingsComponent,
  ],
  templateUrl: './finance-page.component.html',
  styleUrl: './finance-page.component.scss',
})
export class FinancePageComponent implements OnInit, OnDestroy {
  private _fin = inject(FinanceService);
  private readonly _route = inject(ActivatedRoute);
  readonly lock = inject(FinanceLockService);
  private _att = inject(FinanceAttachmentService);
  readonly photoIds = this._att.ids;

  readonly brl = formatBRL;
  readonly pct = pct;
  readonly monthLabel = monthLabel;

  readonly today = this._fin.today();
  readonly currentMonth = monthOf(this.today);
  readonly month = signal(this.currentMonth);
  readonly isCurrent = computed(() => this.month() === this.currentMonth);
  readonly isFuture = computed(() => this.month() > this.currentMonth);
  readonly cfg = this._fin.cfg;
  readonly showSettings = signal(false);

  // ---- Painel configurável ----
  readonly customizing = signal(false);
  readonly layout = computed(() => dashboardLayout(this.cfg().dashboard));
  /** Painel (A) ou lista (B); preferência só deste computador. */
  readonly viewMode = signal<FinanceViewMode>(
    localStorage.getItem('luc-finance:view') === 'list' ? 'list' : 'panel',
  );
  readonly view = computed(() => dashboardViewFor(this.layout(), this.viewMode()));

  toggleViewMode(): void {
    const next: FinanceViewMode = this.viewMode() === 'panel' ? 'list' : 'panel';
    this.viewMode.set(next);
    localStorage.setItem('luc-finance:view', next);
  }
  readonly blockInfo = Object.fromEntries(DASHBOARD_BLOCKS.map((b) => [b.id, b]));

  moveBlock(id: string, dir: -1 | 1): void {
    this._fin.saveCfg({ ...this.cfg(), dashboard: moveBlock(this.layout(), id, dir) });
  }

  toggleBlock(id: string): void {
    this._fin.saveCfg({ ...this.cfg(), dashboard: toggleBlock(this.layout(), id) });
  }

  resetDashboard(): void {
    this._fin.saveCfg({ ...this.cfg(), dashboard: undefined });
  }

  // ---- PIN ----
  pinInput = '';
  readonly pinError = signal(false);

  // ---- lançamento rápido ----
  quickText = '';
  readonly accountId = signal('pix');
  readonly personId = signal<string | undefined>(undefined);
  readonly tagIds = signal<string[]>([]);
  readonly quickError = signal(false);
  readonly quickSig = signal('');
  /** Prévia ao vivo: o que o Luc entendeu, antes de salvar. */
  readonly quickPreview = computed(() =>
    parseSmartInput(this.quickSig(), {
      today: this.today,
      accounts: this.cfg().accounts,
      categories: this.cfg().categories,
      learned: this.cfg().learned,
      rules: this.cfg().rules,
    }),
  );
  readonly lastAdded = signal<FinanceTx | null>(null);
  readonly editingId = signal<string | null>(null);
  readonly filter = signal<string | null>(null);
  readonly importMsg = signal<string | null>(null);

  readonly txs = computed(() => this._fin.txsOf(this.month()));
  readonly spent = computed(() => sumKind(this.txs(), 'out'));
  readonly income = computed(() => sumKind(this.txs(), 'in'));

  readonly debts = computed(() => validDebts(this.cfg().debts));
  private _forecastOf(month: string): MonthForecast {
    const cfg = this.cfg();
    const all = this._fin.allTxs();
    return forecastMonth(
      month,
      all,
      cfg.recurring,
      cfg.expectedIncomeCents,
      month > this.currentMonth
        ? debtForecast(this.debts(), cfg.recurring, all, month, this.currentMonth)
        : debtMonthPlan(this.debts(), cfg.recurring, all, month),
    );
  }
  readonly forecast = computed(() => this._forecastOf(this.month()));
  readonly nextForecast = computed(() => this._forecastOf(addMonths(this.month(), 1)));

  readonly budgetTotal = computed(() =>
    this.cfg().categories.reduce(
      (s, c) => s + (c.isIncome ? 0 : monthlyBudget(this.cfg(), this.month(), c)),
      0,
    ),
  );
  /** O que dá para gastar no mês: soma dos orçamentos, ou a renda esperada. */
  readonly planned = computed(
    () =>
      this.budgetTotal() ||
      this.cfg().expectedIncomeCents ||
      Math.max(this.income(), this.forecast().incomeCents),
  );

  readonly pendingFixed = computed(() =>
    monthOccurrences(this.cfg().recurring, this.month(), this._fin.allTxs())
      .filter((o) => !o.paid && o.r.kind === 'out')
      .reduce((sum, o) => sum + o.amountCents, 0),
  );

  readonly debtPlan = computed(() =>
    debtMonthPlan(this.debts(), this.cfg().recurring, this._fin.allTxs(), this.month()),
  );
  readonly spendToday = computed(() =>
    canSpendToday(
      this.planned(),
      this.spent(),
      this.pendingFixed() + this.debtPlan().reserveCents,
      this.today,
    ),
  );
  /** De onde vem o "planejado" de Pode gastar hoje. */
  readonly plannedSource = computed(() =>
    this.budgetTotal()
      ? 'soma dos orçamentos'
      : this.cfg().expectedIncomeCents
        ? 'renda esperada'
        : 'renda do mês',
  );
  /** Alguma dívida precisa de resposta para as contas ficarem certas. */
  readonly debtAsks = computed(() =>
    this.debts().filter(
      (d) =>
        cardQuestion(d, this.cfg().accounts, this._fin.allTxs()) ||
        recurringQuestion(d, this.cfg().recurring, this.currentMonth),
    ),
  );

  readonly bills = computed(() =>
    this.cfg()
      .accounts.filter((a) => a.type === 'card')
      .map((c) => cardBill(c, this.month(), this._fin.allTxs(), this.today)),
  );

  readonly accountRows = computed(() => {
    const all = this._fin.allTxs();
    return this.cfg()
      .accounts.filter((a) => !a.archived)
      .map((a) => ({
        acc: a,
        balance: accountBalance(a, all, this.today),
        available: a.type === 'card' ? cardAvailableLimit(a, all) : null,
        bill: this.bills().find((b) => b.card.id === a.id)?.pendingCents ?? 0,
      }));
  });
  readonly accountsTotal = computed(() =>
    netWorthCents(this.cfg().accounts, this._fin.allTxs(), this.today),
  );
  readonly debtNet = computed(() =>
    debtNetWorth(this.debts(), this.cfg().accounts, this._fin.allTxs(), this.today),
  );
  readonly netWorth = computed(() => this.accountsTotal() - this.debtNet().totalCents);
  readonly accountsOpen = signal(false);
  readonly accountMsg = signal('');

  /** Paga a fatura por transferência (não vira despesa de novo). */
  payBill(cardId: string, amountCents: number): void {
    const res = this._fin.payCardBill(cardId, amountCents, this.today, this.month());
    this.accountMsg.set(
      res.ok
        ? `Fatura paga com "${res.from}". Não conta como novo gasto.`
        : res.reason === 'nothing-owed'
          ? 'Este cartão não tem nada a pagar; nada foi registrado.'
          : 'Cadastre uma conta (Pix, dinheiro) para pagar a fatura.',
    );
  }

  reconcile(accountId: string, raw: string): void {
    const v = parseMoneyToCents(raw);
    if (v === null) {
      this.accountMsg.set('Valor inválido; nada foi alterado.');
      return;
    }
    const d = this._fin.reconcileAccount(accountId, v, this.today);
    this.accountMsg.set(
      d === 0 ? 'Saldo já conferia.' : `Ajuste de ${formatBRL(d)} registrado.`,
    );
  }

  readonly budgetLinesView = computed(() =>
    budgetLines(this.cfg(), this.month(), this._fin.allTxs()),
  );
  readonly budgetMethod = computed(() => this.cfg().budget?.method ?? 'traditional');
  readonly incomeBase = computed(
    () =>
      this.cfg().expectedIncomeCents ??
      Math.max(this.income(), this.forecast().incomeCents),
  );
  readonly unassigned = computed(() =>
    unassignedCents(this.cfg(), this.month(), this.incomeBase()),
  );
  readonly groupLines = computed(() =>
    rule503020(this.cfg(), this.month(), this.incomeBase(), this._fin.allTxs()),
  );
  readonly budgetOpen = signal(false);
  readonly budgetMsg = signal('');
  readonly groupLabel: Record<string, string> = {
    needs: 'Necessidades',
    wants: 'Desejos',
    saving: 'Poupança',
  };

  copyBudgetFromPrev(): void {
    this._fin.saveCfg(copyBudget(this.cfg(), addMonths(this.month(), -1), this.month()));
    this.budgetMsg.set('Orçamento do mês anterior copiado para este mês.');
  }

  moveBudget(from: string, to: string, raw: string): void {
    const cents = parseMoneyToCents(raw);
    const r = moveBudget(this.cfg(), this.month(), from, to, cents ?? 0);
    if (r.ok) {
      this._fin.saveCfg(r.cfg);
      this.budgetMsg.set('Valor movido (só neste mês).');
    } else {
      this.budgetMsg.set(r.reason);
    }
  }

  readonly categoryRows = computed(() => {
    const spent = byCategory(this.txs());
    const fc = this.forecast().byCategory;
    return this.cfg()
      .categories.filter((c) => !c.isIncome)
      .map((c) => ({
        cat: c,
        spent: spent[c.id] ?? 0,
        budget: monthlyBudget(this.cfg(), this.month(), c),
        forecast: fc[c.id] ?? 0,
      }))
      .filter((r) => r.spent || r.budget || (this.isFuture() && r.forecast))
      .sort((a, b) => b.spent - a.spent || b.forecast - a.forecast);
  });
  readonly maxCategory = computed(() =>
    Math.max(
      1,
      ...this.categoryRows().map((r) => Math.max(r.spent, r.budget, r.forecast)),
    ),
  );

  readonly labelRows = computed(() => {
    const cfg = this.cfg();
    const people = byLabel(this.txs(), (t) => (t.personId ? [t.personId] : []));
    const tags = byLabel(this.txs(), (t) => t.tagIds ?? []);
    return [
      ...cfg.people.map((p) => ({ label: p, kind: 'pessoa', value: people[p.id] ?? 0 })),
      ...cfg.tags.map((t) => ({ label: t, kind: 'tag', value: tags[t.id] ?? 0 })),
    ].filter((r) => r.value > 0);
  });

  readonly history = computed(() => {
    const all = this._fin.allTxs();
    const months = [5, 4, 3, 2, 1, 0].map((k) => addMonths(this.month(), -k));
    const rows = months.map((m) => {
      const list = all.filter((t) => monthOf(t.date) === m);
      return { month: m, out: sumKind(list, 'out'), in: sumKind(list, 'in') };
    });
    const max = Math.max(1, ...rows.map((r) => Math.max(r.out, r.in)));
    return rows.map((r) => ({ ...r, outPct: pct(r.out, max), inPct: pct(r.in, max) }));
  });

  /** Este mês × mês anterior, por categoria (até 8 linhas). */
  readonly compareRows = computed(() => {
    const rows = compareCategories(this._fin.allTxs(), this.month()).slice(0, 8);
    const max = Math.max(1, ...rows.map((r) => Math.max(r.current, r.previous)));
    return rows.map((r) => ({
      ...r,
      cat: this.catOf(r.categoryId),
      curPct: pct(r.current, max),
      prevPct: pct(r.previous, max),
    }));
  });

  /** Patrimônio no fim de cada um dos últimos 6 meses, já em pontos de um SVG 300x80. */
  readonly netWorthLine = computed(() => {
    const series = netWorthSeries(
      this.cfg().accounts,
      this._fin.allTxs(),
      this.month(),
      6,
      this.debts(),
    );
    const min = Math.min(...series.map((p) => p.cents));
    const span = Math.max(1, Math.max(...series.map((p) => p.cents)) - min);
    const points = series
      .map((p, i) => {
        const x = (i / Math.max(1, series.length - 1)) * 300;
        const drop = ((p.cents - min) / span) * 60;
        const y = 70 - drop;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
    const first = series[0]?.cents ?? 0;
    const last = series[series.length - 1]?.cents ?? 0;
    return { series, points, change: last - first };
  });

  // ---- filtros, seleção e desfazer ----
  readonly focusedTxId = signal<string | null>(null);
  readonly filtersOpen = signal(false);
  readonly txFilter = signal<TxFilter>({});
  readonly hasTxFilter = computed(() => !isFilterEmpty(this.txFilter()));
  readonly selected = signal<ReadonlySet<string>>(new Set());
  readonly undoLabel = this._fin.undoLabel;

  setFilter(patch: Partial<TxFilter>): void {
    this.txFilter.set({ ...this.txFilter(), ...patch });
  }

  setAmountFilter(key: 'minCents' | 'maxCents', raw: string): void {
    const v = String(raw).trim();
    const n = Math.round(Number(v.replace(',', '.')) * 100);
    this.setFilter({ [key]: v && Number.isFinite(n) ? n : null });
  }

  clearFilters(): void {
    this.focusedTxId.set(null);
    this.txFilter.set({});
    this.filter.set(null);
  }

  toggleSelect(id: string): void {
    const next = new Set(this.selected());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.selected.set(next);
  }

  clearSelection(): void {
    this.selected.set(new Set());
  }

  toggleSelectAll(): void {
    const ids = this.list().map((t) => t.id);
    const all = ids.length > 0 && ids.every((id) => this.selected().has(id));
    this.selected.set(all ? new Set() : new Set(ids));
  }

  bulk(patch: BulkPatch): void {
    this._fin.bulkUpdate(this.selected(), patch);
  }

  bulkRemove(): void {
    this._fin.bulkRemove([...this.selected()]);
    this.selected.set(new Set());
    this.editingId.set(null);
  }

  undo(): void {
    this._fin.undo();
    this.lastAdded.set(null);
  }

  readonly list = computed(() => {
    const f = this.filter();
    const adv = this.txFilter();
    const catName = (id: string): string =>
      this.cfg().categories.find((c) => c.id === id)?.name ?? '';
    const focused = this.focusedTxId();
    return [...this.txs()]
      .filter((t) => !focused || t.id === focused)
      .filter((t) => matchesFilter(t, adv, catName))
      .filter(
        (t) =>
          !f ||
          t.categoryId === f ||
          (t.splits ?? []).some((p) => p.categoryId === f) ||
          t.personId === f ||
          (t.tagIds ?? []).includes(f) ||
          t.accountId === f,
      )
      .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
  });

  constructor() {
    // Só com tudo carregado: com a lista ainda vazia, as contas fixas seriam
    // lançadas de novo e as fotos de todos os lançamentos, apagadas.
    const isReady = toSignal(
      inject(DataInitStateService).isAllDataLoadedInitially$.pipe(map(() => true)),
      { initialValue: false },
    );
    const start = effect(() => {
      if (!isReady() || !this._fin.isUpToDate()) return;
      start.destroy();
      untracked(() => {
        this._fin.applyRecurring(this.today);
        void this._att.load(
          new Set(this._fin.allTxs().map((t) => t.id)),
          !this._fin.hasReadError(),
        );
      });
    });
  }

  ngOnInit(): void {
    const params = this._route.snapshot.queryParamMap;
    const month = params.get('month');
    const id = params.get('financeTx');
    if (!this.lock.hasPin() && month && /^\d{4}-(0[1-9]|1[0-2])$/.test(month) && id) {
      this.month.set(month);
      this.focusedTxId.set(id);
      this.viewMode.set('list');
    }
  }

  ngOnDestroy(): void {
    this.lock.lock();
  }

  async unlock(): Promise<void> {
    const ok = await this.lock.unlock(this.pinInput);
    this.pinError.set(!ok);
    this.pinInput = '';
  }

  // ---- navegação ----
  shiftMonth(delta: number): void {
    this.month.set(addMonths(this.month(), delta));
    this.focusedTxId.set(null);
    this.filter.set(null);
    this.selected.set(new Set());
  }

  // ---- lançar ----
  quickAdd(): void {
    const date0 = this.isCurrent() ? this.today : `${this.month()}-01`;
    const tr = parseTransferInput(this.quickText, this.cfg().accounts);
    if (tr) {
      if ('error' in tr) {
        this.quickError.set(true);
        return;
      }
      this.lastAdded.set(
        this._fin.addTransfer({ date: date0, ...tr }) ?? this.lastAdded(),
      );
      this.quickText = '';
      this.quickError.set(false);
      return;
    }
    const parsed = this.quickPreview();
    if (!parsed || parsed.problems.length) {
      this.quickError.set(true);
      return;
    }
    const tagIds = [...this.tagIds()];
    for (const name of parsed.tagNames) {
      const id = this._fin.ensureTag(name);
      if (!tagIds.includes(id)) tagIds.push(id);
    }
    const accountId = parsed.accountId ?? this.accountId();
    if (parsed.recurringDay) {
      this._fin.addRecurring({
        desc: parsed.desc || (parsed.kind === 'in' ? 'Entrada' : 'Conta fixa'),
        amountCents: parsed.amountCents,
        kind: parsed.kind,
        categoryId: parsed.categoryId,
        accountId,
        day: parsed.recurringDay,
        autoPost: false,
        personId: this.personId(),
      });
      this._fin.applyRecurring(this.today);
      this.lastAdded.set(null);
    } else {
      const tx = this._fin.addTx({
        date:
          parsed.date === this.today && !this.isCurrent()
            ? `${this.month()}-01`
            : parsed.date,
        desc: parsed.desc || (parsed.kind === 'in' ? 'Entrada' : 'Gasto'),
        amountCents: parsed.amountCents,
        kind: parsed.kind,
        categoryId: parsed.categoryId,
        accountId,
        personId: this.personId(),
        tagIds,
        installments: parsed.installments,
      });
      this.lastAdded.set(tx);
    }
    this.quickText = '';
    this.quickSig.set('');
    this.quickError.set(false);
  }

  toggleTag(id: string): void {
    const cur = this.tagIds();
    this.tagIds.set(cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]);
  }

  togglePerson(id: string): void {
    this.personId.set(this.personId() === id ? undefined : id);
  }

  // ---- editar ----
  save(tx: FinanceTx, patch: Partial<FinanceTx>, learn = false): void {
    const next = { ...tx, ...patch };
    // mudar valor ou categoria à mão desfaz a divisão (ela não valeria mais)
    if (patch.categoryId !== undefined || patch.amountCents !== undefined) {
      delete next.splits;
    }
    this._fin.updateTx(next, { learn });
  }

  saveAmount(tx: FinanceTx, raw: string): void {
    const v = Math.round(Number(String(raw).replace(',', '.')) * 100);
    if (v > 0) this.save(tx, { amountCents: v });
  }

  toggleTxTag(tx: FinanceTx, id: string): void {
    const cur = tx.tagIds ?? [];
    this.save(tx, {
      tagIds: cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id],
    });
  }

  remove(tx: FinanceTx, all = false): void {
    this._fin.removeTx(tx.id, all);
    this.editingId.set(null);
    if (this.lastAdded()?.id === tx.id) this.lastAdded.set(null);
  }

  // ---- auxiliares de exibição ----
  favorite(t: FinanceTx): void {
    this._fin.addFavoriteFromTx(t);
  }

  splitsOf(t: FinanceTx): { name: string; cents: number }[] {
    return (validSplits(t) ?? []).map((p) => ({
      name: this.catOf(p.categoryId).name,
      cents: p.amountCents,
    }));
  }

  catOf(id: string): { icon: string; name: string } {
    const c = this.cfg().categories.find((x) => x.id === id);
    return c ? { icon: categoryIcon(c), name: c.name } : { icon: 'category', name: '?' };
  }
  /** Só mostra a escolha de conta quando há cartão: Pix/dinheiro não precisam aparecer. */
  readonly hasCard = computed(() =>
    this.cfg().accounts.some((a) => a.type === 'card' && !a.archived),
  );
  readonly accIcon = accountIcon;
  readonly catIcon = categoryIcon;
  accountName(id: string): string {
    return this.cfg().accounts.find((a) => a.id === id)?.name ?? '';
  }
  personOf(id?: string): { name: string; color: string } | undefined {
    return id ? this.cfg().people.find((p) => p.id === id) : undefined;
  }
  tagOf(id: string): { name: string; color: string } | undefined {
    return this.cfg().tags.find((t) => t.id === id);
  }
  shortDate(date: string): string {
    return `${date.slice(8, 10)}/${date.slice(5, 7)}`;
  }

  // ---- planilha (Numbers / Excel) ----
  exportCsv(all: boolean): void {
    const txs = all ? this._fin.allTxs() : this.txs();
    const blob = new Blob([txsToCsv(txs, this.cfg())], {
      type: 'text/csv;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = all ? 'luc-financas-tudo.csv' : `luc-financas-${this.month()}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  // ---- extrato OFX/QIF com prévia ----
  readonly statement = signal<{
    fileName: string;
    source: StatementRow[];
    rows: PreviewRow[];
    skipped: number;
    include: ReadonlySet<number>;
    accountId: string;
  } | null>(null);
  readonly lastBatch = signal<{ batch: string; added: number } | null>(null);
  readonly statementCount = computed(() => this.statement()?.include.size ?? 0);

  toggleStatementRow(i: number): void {
    const st = this.statement();
    if (!st) return;
    const include = new Set(st.include);
    if (include.has(i)) include.delete(i);
    else include.add(i);
    this.statement.set({ ...st, include });
  }

  /** A conta muda o que é repetido: o código do banco só vale dentro dela. */
  private _preview(
    source: StatementRow[],
    accountId: string,
  ): { rows: PreviewRow[]; include: ReadonlySet<number>; accountId: string } {
    const rows = previewStatement(
      source,
      this._fin.allTxs(),
      createdTxIds(this.debts()),
      accountId,
    );
    return {
      rows,
      include: new Set(rows.map((r, i) => (r.duplicate ? -1 : i)).filter((i) => i >= 0)),
      accountId,
    };
  }

  setStatementAccount(accountId: string): void {
    const st = this.statement();
    if (st) this.statement.set({ ...st, ...this._preview(st.source, accountId) });
  }

  confirmStatement(): void {
    const st = this.statement();
    if (!st) return;
    const rows = st.rows.filter((_, i) => st.include.has(i));
    const r = this._fin.importStatement(rows, st.accountId);
    this.statement.set(null);
    this.lastBatch.set(r.added ? r : null);
    this.importMsg.set(`${r.added} lançamentos do extrato importados`);
  }

  undoImport(): void {
    const b = this.lastBatch();
    if (!b) return;
    const n = this._fin.removeImportBatch(b.batch);
    this.lastBatch.set(null);
    this.importMsg.set(`importação desfeita (${n} lançamentos apagados)`);
  }

  async importCsv(ev: Event): Promise<void> {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    if (/\.xlsx$/i.test(file.name)) {
      try {
        const { rows, skipped } = tableToRows(
          await xlsxToTable(await file.arrayBuffer()),
        );
        this._reportImport(this._fin.importRows(rows), skipped);
      } catch (e) {
        this.importMsg.set(
          e instanceof XlsxError ? e.message : 'não consegui ler essa planilha XLSX',
        );
      }
      return;
    }
    const text = decodeBankText(await file.arrayBuffer());
    if (/\.(ofx|qif)$/i.test(file.name) || /<OFX>|OFXHEADER|^!Type:/im.test(text)) {
      const parsed = parseStatement(text);
      if (!parsed.rows.length) {
        this.importMsg.set('não encontrei lançamentos nesse extrato');
        return;
      }
      this.statement.set({
        fileName: file.name,
        source: parsed.rows,
        skipped: parsed.skipped,
        ...this._preview(
          parsed.rows,
          this.cfg().accounts.find((a) => a.type !== 'card')?.id ?? '',
        ),
      });
      return;
    }
    const { rows, skipped } = csvToRows(text);
    this._reportImport(this._fin.importRows(rows), skipped);
  }

  private _reportImport(
    r: { added: number; updated: number; duplicates: number },
    skipped: number,
  ): void {
    this.importMsg.set(
      `${r.added} novos, ${r.updated} atualizados` +
        (r.duplicates ? `, ${r.duplicates} repetidos ignorados` : '') +
        (skipped ? `, ${skipped} linhas ignoradas (sem data ou valor)` : ''),
    );
  }
}
