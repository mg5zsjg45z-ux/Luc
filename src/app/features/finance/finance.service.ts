import { computed, effect, inject, Injectable, signal } from '@angular/core';
import { categoryParts, validSplits } from './finance-splits.util';
import { addFavorite, favoriteFromTx } from './finance-shortcuts.util';
import { toSignal } from '@angular/core/rxjs-interop';
import { Store } from '@ngrx/store';
import { PluginUserPersistenceService } from '../../plugins/plugin-user-persistence.service';
import { selectPluginUserDataFeatureState } from '../../plugins/store/plugin-user-data.reducer';
import { decodeFromPersist } from '../../plugins/util/plugin-data-codec';
import { DateService } from '../../core/date/date.service';
import { Log } from '../../core/log';
import {
  DEFAULT_FINANCE_CFG,
  FINANCE_COLORS,
  FinanceCfg,
  FinanceDebt,
  FinanceKind,
  FinanceLabel,
  FinanceRecurring,
  FinanceTx,
} from './finance.model';
import {
  cardBill,
  guessCategory,
  monthOf,
  normalizeWord,
  shiftDateMonths,
  splitInstallments,
} from './finance-calc.util';
import { CsvImportRow } from './finance-csv.util';
import { payDebt, undoDebtPayment } from './finance-debts.util';
import { StatementRow } from './finance-statement.util';
import { applyRules, rulesPreview } from './finance-rules.util';
import { applyBulk, BulkPatch } from './finance-filter.util';
import {
  accountBalance,
  canDeleteCategory,
  reconciliationDelta,
  txFingerprint,
} from './finance-ledger.util';
import {
  buildTxByMonth,
  decodeEntry,
  decodeLegacyMonth,
  emptyFinanceRecords,
  encodeEntry,
  encodeEntryTombstone,
  entryRecordId,
  FINANCE_OWNER,
  legacyTxIds,
  parseFinanceRecordId,
} from './finance-records.util';
import { amountOn, dueToAutoPost, recurringOccurrenceId } from './finance-recurring.util';
import {
  applyCfgWrites,
  buildCfg,
  CFG_RECORD_PREFIX,
  diffCfg,
  emptyCfgRecords,
  parseCfgRecordId,
} from './finance-cfg-records.util';

/**
 * Os dados de Finanças ficam no armazenamento sincronizado do Luc (o mesmo
 * dos plugins e da aba Alimentação), então vão junto com o backup e a
 * sincronização sem um novo formato de dados:
 *   luc-finance:cfg:<...>    configurações, um registro por peça (contas,
 *                            categorias, tags, fixas...; ver finance-cfg-records.util)
 *   luc-finance:cfg          formato antigo das configurações, só lido (base)
 *   luc-finance:entry:<id>   um registro por lançamento (ver finance-records.util)
 *   luc-finance:tx:AAAA-MM   formato antigo, um registro por mês, só lido
 *                            (base do mês; os registros por lançamento valem mais)
 */
const OWNER = FINANCE_OWNER;
const CFG_ID = `${OWNER}:cfg`;
/** Quantas gravações recentes por registro são reconhecidas como eco local. */
const OWN_WRITE_MEMORY = 20;

/**
 * Id do registro para o log. Os registros de mapa do build 277 levam a palavra
 * aprendida no id (texto do usuário), que não pode ir para o log.
 */
const logSafeId = (id: string): string =>
  parseCfgRecordId(id)?.kind === 'key' ? `${CFG_RECORD_PREFIX}key:…` : id;

/** Id resistente a colisão (vários aparelhos sincronizando criam lançamentos ao mesmo tempo). */
export const newFinanceId = (): string => crypto.randomUUID();

export interface NewTxInput {
  date: string;
  desc: string;
  amountCents: number;
  kind: FinanceKind;
  accountId: string;
  categoryId?: string;
  personId?: string;
  tagIds?: string[];
  installments?: number;
}

const UNDO_LIMIT = 20;

export type PayCardBillResult =
  | { ok: true; from: string; paidCents: number }
  | { ok: false; reason: 'no-account' | 'nothing-owed' };

@Injectable({ providedIn: 'root' })
export class FinanceService {
  private _store = inject(Store);
  private _persistence = inject(PluginUserPersistenceService);
  private _dateService = inject(DateService);

  private _raw = toSignal(this._store.select(selectPluginUserDataFeatureState), {
    initialValue: [],
  });

  private _cfg = signal<FinanceCfg>(DEFAULT_FINANCE_CFG);
  private _txByMonth = signal<Record<string, FinanceTx[]>>({});
  private _isLoaded = signal(false);

  readonly cfg = this._cfg.asReadonly();
  readonly isLoaded = this._isLoaded.asReadonly();
  private _appliedRaw = signal<unknown>(null);
  /** Tudo que está guardado agora já foi lido (`isLoaded` só diz que já houve uma leitura). */
  readonly isUpToDate = computed(() => this._appliedRaw() === this._raw());
  /** Algum registro guardado não pôde ser lido: a lista pode estar incompleta. */
  readonly hasReadError = signal(false);
  readonly allTxs = computed(() => Object.values(this._txByMonth()).flat());

  private _records = emptyFinanceRecords();
  private _cfgRecords = emptyCfgRecords();
  /** Algum registro de configuração mudou na leitura em curso. */
  private _cfgDirty = false;
  private _lastRaw = new Map<string, string>();
  /** Últimos valores gravados aqui por registro: reconhecer o próprio eco. */
  private _ownWrites = new Map<string, string[]>();
  private _decodeSeq = 0;

  constructor() {
    effect(() => {
      const raw = this._raw();
      void this._syncFromState(raw);
    });
  }

  today(): string {
    return this._dateService.todayStr();
  }

  txsOf(month: string): FinanceTx[] {
    return this._txByMonth()[month] ?? [];
  }

  // ---- lançamentos ---------------------------------------------------

  /** Cria o lançamento (ou as parcelas) e devolve o primeiro. */
  addTx(input: NewTxInput): FinanceTx {
    const cfg = this._cfg();
    const categoryId =
      input.categoryId ??
      guessCategory(input.desc, input.kind, cfg.categories, cfg.learned);
    const n = Math.max(1, Math.min(48, input.installments ?? 1));
    const parts = n > 1 ? splitInstallments(input.amountCents, n) : [input.amountCents];
    const groupId = newFinanceId();
    const created: FinanceTx[] = parts.map((amountCents, i) => ({
      id: newFinanceId(),
      date: shiftDateMonths(input.date, i),
      desc: input.desc,
      amountCents,
      kind: input.kind,
      categoryId,
      accountId: input.accountId,
      ...(input.personId ? { personId: input.personId } : {}),
      ...(input.tagIds?.length ? { tagIds: input.tagIds } : {}),
      ...(n > 1 ? { installment: { n: i + 1, total: n, groupId } } : {}),
    }));
    // Regras completam o que não foi escolhido à mão (categoria e pessoa escolhidas valem).
    for (let i = 0; i < created.length; i++) {
      const ruled = applyRules(created[i], cfg.rules);
      if (input.categoryId) ruled.categoryId = created[i].categoryId;
      if (input.personId) ruled.personId = input.personId;
      created[i] = ruled;
    }
    this._upsertTxs(created);
    this._pushUndo(
      'Lançamento criado',
      [],
      created.map((t) => t.id),
    );
    return created[0];
  }

  updateTx(tx: FinanceTx, opts: { learn?: boolean } = {}): void {
    const old = this.allTxs().find((t) => t.id === tx.id);
    if (old) this._pushUndo('Lançamento alterado', [old], []);
    // O registro é do lançamento, não do mês: mudar a data só regrava ele.
    this._upsertTxs([tx]);
    if (opts.learn && old && old.categoryId !== tx.categoryId && tx.desc) {
      this.learn(tx.desc, tx.categoryId);
    }
  }

  /** Divide (ou, com `undefined`, desfaz a divisão de) um lançamento entre categorias. */
  setSplits(
    tx: FinanceTx,
    splits: { categoryId: string; amountCents: number }[] | undefined,
  ): boolean {
    const next: FinanceTx = { ...tx };
    if (!splits) {
      delete next.splits;
    } else {
      next.splits = splits;
      if (!validSplits(next)) return false;
      const biggest = [...splits].sort((a, b) => b.amountCents - a.amountCents)[0];
      next.categoryId = biggest.categoryId;
    }
    this.updateTx(next);
    return true;
  }

  /**
   * Registra o pagamento de uma dívida. Com `existingTxId`, só liga a um
   * lançamento que já existe (sem alterá-lo); com `accountId`, cria o lançamento
   * (transferência para o cartão, se a dívida é a fatura dele); sem os dois,
   * registra apenas na dívida.
   */
  payDebt(
    debtId: string,
    input: { amountCents: number; accountId?: string; existingTxId?: string },
  ): boolean {
    const cfg = this._cfg();
    const debt = cfg.debts?.find((d) => d.id === debtId);
    if (!debt) return false;
    const date = this.today();
    const preview = payDebt(debt, date, input.amountCents);
    if (preview === debt) return false;
    const paid = preview.payments!.at(-1)!.amountCents;
    let link: { txId: string; txCreated: boolean } | undefined;
    if (input.existingTxId) {
      link = { txId: input.existingTxId, txCreated: false };
    } else if (input.accountId) {
      const desc = `Parcela ${debt.name}`;
      const card = cfg.accounts.find((a) => a.id === debt.cardId && a.type === 'card');
      const tx = card
        ? this.addTransfer({
            date,
            desc,
            amountCents: paid,
            fromId: input.accountId,
            toId: card.id,
          })
        : this.addTx({
            date,
            desc,
            amountCents: paid,
            kind: 'out',
            accountId: input.accountId,
          });
      if (!tx) return false;
      link = { txId: tx.id, txCreated: true };
    }
    const next = payDebt(debt, date, paid, link);
    // Criar o lançamento pode ter mexido na configuração: relê antes de gravar.
    const now = this._cfg();
    this.saveCfg({
      ...now,
      debts: now.debts?.map((d) => (d.id === debtId ? next : d)),
    });
    // Um passo só: desfazer tira o lançamento criado e o pagamento da dívida.
    if (link?.txCreated) this._undoStack.pop();
    this._pushUndo('Pagamento de dívida', [], link?.txCreated ? [link.txId] : [], {
      before: debt,
      after: next,
    });
    return true;
  }

  /** Guarda o lançamento como favorito (um toque lança de novo). false se não dá. */
  addFavoriteFromTx(tx: FinanceTx): boolean {
    const fav = favoriteFromTx(tx, newFinanceId());
    if (!fav) return false;
    const cfg = this._cfg();
    this.saveCfg({ ...cfg, favorites: addFavorite(cfg.favorites ?? [], fav) });
    return true;
  }

  removeTx(id: string, withAllInstallments = false): void {
    const tx = this.allTxs().find((t) => t.id === id);
    if (!tx) return;
    const ids =
      withAllInstallments && tx.installment
        ? this.allTxs()
            .filter((t) => t.installment?.groupId === tx.installment?.groupId)
            .map((t) => t.id)
        : [id];
    this.bulkRemove(ids);
  }

  /**
   * Importa linhas de extrato (já revisadas na prévia) numa conta. Cada linha
   * recebe a categoria adivinhada pela descrição; tudo fica num lote que dá
   * para desfazer de uma vez.
   */
  importStatement(
    rows: StatementRow[],
    accountId: string,
  ): { added: number; batch: string } {
    const cfg = this._cfg();
    const batch = newFinanceId();
    const known = new Set(
      this.allTxs()
        // O código do banco só é único dentro da mesma conta.
        .filter((t) => t.accountId === accountId)
        .map((t) => t.importId)
        .filter(Boolean),
    );
    const created: FinanceTx[] = [];
    for (const r of rows) {
      if (r.fitId && known.has(r.fitId)) continue;
      if (r.fitId) known.add(r.fitId);
      created.push(
        applyRules(
          {
            id: newFinanceId(),
            date: r.date,
            desc: r.desc,
            amountCents: r.amountCents,
            kind: r.kind,
            categoryId: guessCategory(r.desc, r.kind, cfg.categories, cfg.learned),
            accountId,
            ...(r.fitId ? { importId: r.fitId } : {}),
            importBatch: batch,
          },
          cfg.rules,
        ),
      );
    }
    if (created.length) {
      this._upsertTxs(created);
      this._pushUndo(
        `${created.length} lançamento(s) importado(s)`,
        [],
        created.map((t) => t.id),
      );
    }
    return { added: created.length, batch };
  }

  /** Aplica as regras ligadas aos lançamentos que já existem; dá para desfazer. */
  applyRulesToExisting(): number {
    const all = this.allTxs();
    const changed = rulesPreview(all, this._cfg().rules);
    if (!changed.length) return 0;
    const byId = new Map(all.map((t) => [t.id, t]));
    this._pushUndo(
      `regras aplicadas em ${changed.length} lançamento(s)`,
      changed.map((t) => byId.get(t.id) as FinanceTx),
      [],
    );
    this._upsertTxs(changed);
    return changed.length;
  }

  /** Apaga todos os lançamentos de um lote importado. */
  removeImportBatch(batch: string): number {
    return this.bulkRemove(
      this.allTxs()
        .filter((t) => t.importBatch === batch)
        .map((t) => t.id),
    );
  }

  /** Aplica a mesma mudança a vários lançamentos; devolve quantos mudaram. */
  bulkUpdate(ids: ReadonlySet<string>, patch: BulkPatch): number {
    const all = this.allTxs();
    const changed = applyBulk(all, ids, patch);
    if (!changed.length) return 0;
    const byId = new Map(all.map((t) => [t.id, t]));
    this._pushUndo(
      `${changed.length} lançamento(s) alterado(s)`,
      changed.map((t) => byId.get(t.id) as FinanceTx),
      [],
    );
    this._upsertTxs(changed);
    return changed.length;
  }

  bulkRemove(ids: string[]): number {
    const set = new Set(ids);
    const gone = this.allTxs().filter((t) => set.has(t.id));
    if (!gone.length) return 0;
    this._pushUndo(`${gone.length} lançamento(s) apagado(s)`, gone, []);
    this._removeTxs(gone.map((t) => t.id));
    return gone.length;
  }

  // ---- desfazer ------------------------------------------------------

  /** Descrição da última ação que dá para desfazer (só nesta sessão). */
  readonly undoLabel = signal<string | null>(null);
  private _undoStack: {
    label: string;
    before: FinanceTx[];
    created: string[];
    debt?: { before: FinanceDebt; after: FinanceDebt };
  }[] = [];

  /** Volta os lançamentos ao estado anterior à última ação. */
  undo(): void {
    const last = this._undoStack.pop();
    this.undoLabel.set(this._undoStack.at(-1)?.label ?? null);
    if (!last) return;
    // Só some o que a ação criou; o que existia antes volta por cima (mesmo
    // registro), sem apagar e regravar o mesmo lançamento.
    const restored = new Set(last.before.map((t) => t.id));
    this._removeTxs(last.created.filter((id) => !restored.has(id)));
    if (last.before.length) this._upsertTxs(last.before);
    if (last.debt) {
      const { before, after } = last.debt;
      const cfg = this._cfg();
      this.saveCfg({
        ...cfg,
        debts: cfg.debts?.map((d) =>
          d.id === before.id ? undoDebtPayment(d, before, after) : d,
        ),
      });
    }
  }

  private _pushUndo(
    label: string,
    before: FinanceTx[],
    created: string[],
    debt?: { before: FinanceDebt; after: FinanceDebt },
  ): void {
    this._undoStack.push({ label, before, created, ...(debt ? { debt } : {}) });
    if (this._undoStack.length > UNDO_LIMIT) this._undoStack.shift();
    this.undoLabel.set(label);
  }

  /** Cria a etiqueta se não existir (nome sem diferenciar maiúsculas/acentos) e devolve o id. */
  ensureTag(name: string): string {
    const cfg = this._cfg();
    const hit = cfg.tags.find((t) => normalizeWord(t.name) === normalizeWord(name));
    if (hit) return hit.id;
    const tag = {
      id: newFinanceId(),
      name,
      color: FINANCE_COLORS[cfg.tags.length % FINANCE_COLORS.length],
    };
    this.saveCfg({ ...cfg, tags: [...cfg.tags, tag] });
    return tag.id;
  }

  /** Cria uma conta fixa; não duplica a mesma (descrição + valor + dia). */
  addRecurring(input: Omit<FinanceRecurring, 'id' | 'isActive'>): void {
    const cfg = this._cfg();
    const dup = cfg.recurring.some(
      (r) =>
        r.isActive &&
        r.day === input.day &&
        r.amountCents === input.amountCents &&
        normalizeWord(r.desc) === normalizeWord(input.desc),
    );
    if (dup) return;
    this.saveCfg({
      ...cfg,
      recurring: [...cfg.recurring, { ...input, id: newFinanceId(), isActive: true }],
    });
  }

  /** Transferência entre contas próprias (ou pagamento de fatura): não é receita nem despesa. */
  addTransfer(input: {
    date: string;
    amountCents: number;
    fromId: string;
    toId: string;
    desc?: string;
    payBillMonth?: string;
  }): FinanceTx | null {
    if (input.fromId === input.toId || input.amountCents <= 0) return null;
    const tx: FinanceTx = {
      id: newFinanceId(),
      date: input.date,
      desc: input.desc || 'Transferência',
      amountCents: input.amountCents,
      kind: 'transfer',
      categoryId: '',
      accountId: input.fromId,
      toAccountId: input.toId,
      ...(input.payBillMonth ? { payBillMonth: input.payBillMonth } : {}),
    };
    this._upsertTxs([tx]);
    this._pushUndo('Transferência criada', [], [tx.id]);
    return tx;
  }

  /** Acerta o saldo da conta para o valor real do banco (ajuste fora dos relatórios). */
  reconcileAccount(accountId: string, realBalanceCents: number, date: string): number {
    const acc = this._cfg().accounts.find((a) => a.id === accountId);
    if (!acc) return 0;
    // Só lançamentos até a data do ajuste: despesas futuras não entram no saldo de hoje.
    const delta = reconciliationDelta(acc, this.allTxs(), realBalanceCents, date);
    if (delta === 0) return 0;
    const id = newFinanceId();
    this._upsertTxs([
      {
        id,
        date,
        desc: 'Ajuste de saldo',
        amountCents: Math.abs(delta),
        kind: delta > 0 ? 'in' : 'out',
        categoryId: delta > 0 ? 'renda' : 'outros',
        accountId,
        isAdjustment: true,
      },
    ]);
    this._pushUndo('Ajuste de saldo', [], [id]);
    return delta;
  }

  /**
   * Exclui categoria só se ninguém usa; com `moveTo`, reclassifica antes.
   * Devolve false (sem mudar nada) se ainda houver uso.
   */
  removeCategory(id: string, moveTo?: string): boolean {
    const cfg = this._cfg();
    if (moveTo && moveTo !== id && cfg.categories.some((c) => c.id === moveTo)) {
      const moved = this.allTxs()
        .filter((t) => categoryParts(t).some((p) => p.categoryId === id))
        .map((t) => {
          const parts = validSplits(t);
          if (!parts) return { ...t, categoryId: moveTo };
          return {
            ...t,
            categoryId: t.categoryId === id ? moveTo : t.categoryId,
            splits: parts.map((p) =>
              p.categoryId === id ? { ...p, categoryId: moveTo } : p,
            ),
          };
        });
      if (moved.length) this._upsertTxs(moved);
      this.saveCfg({
        ...cfg,
        recurring: cfg.recurring.map((r) =>
          r.categoryId === id ? { ...r, categoryId: moveTo } : r,
        ),
      });
    }
    const now = this._cfg();
    if (!canDeleteCategory(id, now.categories, this.allTxs(), now.recurring)) {
      return false;
    }
    this.saveCfg({ ...now, categories: now.categories.filter((c) => c.id !== id) });
    return true;
  }

  /** Guarda "descrição → categoria" para acertar da próxima vez. */
  learn(desc: string, categoryId: string): void {
    const key = normalizeWord(desc).split(' ').filter(Boolean)[0];
    if (!key) return;
    this.saveCfg({
      ...this._cfg(),
      learned: { ...this._cfg().learned, [key]: categoryId },
    });
  }

  /** Lança sozinhas só as séries com lançamento automático cujo dia já chegou (idempotente). */
  applyRecurring(today: string): void {
    const month = monthOf(today);
    const due = dueToAutoPost(
      this._cfg().recurring,
      month,
      this.allTxs(),
      today,
      this._records.deleted,
    );
    if (!due.length) return;
    this._upsertTxs(due.map((o) => this._occurrenceTx(o.r, o.date, o.amountCents)));
  }

  /** Marca um vencimento como pago: cria o lançamento uma única vez (série + data). */
  postOccurrence(recurringId: string, date: string): FinanceTx | null {
    const r = this._cfg().recurring.find((x) => x.id === recurringId);
    if (!r) return null;
    if (this.allTxs().some((t) => t.recurringId === recurringId && t.date === date)) {
      return null;
    }
    const id = recurringOccurrenceId(recurringId, date);
    // Já lançado e movido para outra data: não sobrescreve o que foi editado.
    if (this.allTxs().some((t) => t.id === id)) return null;
    const tx = this._occurrenceTx(r, date, amountOn(r, date));
    this._upsertTxs([tx]);
    this._pushUndo('Conta marcada como paga', [], [tx.id]);
    return tx;
  }

  /** Altera uma série (pausar, cancelar, reajustar...). */
  updateRecurring(id: string, fn: (r: FinanceRecurring) => FinanceRecurring): void {
    const cfg = this._cfg();
    this.saveCfg({
      ...cfg,
      recurring: cfg.recurring.map((r) => (r.id === id ? fn(r) : r)),
    });
  }

  /**
   * Paga a fatura do cartão por transferência (não vira despesa de novo).
   * Confere o saldo antes: se o cartão não deve nada (ex.: clique repetido), não
   * registra nada; o valor nunca passa do que o cartão realmente deve.
   */
  payCardBill(
    cardId: string,
    amountCents: number,
    date: string,
    billMonth: string,
  ): PayCardBillResult {
    const cfg = this._cfg();
    const card = cfg.accounts.find((a) => a.id === cardId);
    const from = cfg.accounts.find((a) => a.type !== 'card' && !a.archived);
    if (!card || !from) return { ok: false, reason: 'no-account' };
    const all = this.allTxs();
    // O pagamento vai para a fatura escolhida (ex.: novembro pago em dezembro) e não
    // passa do que falta nela nem do que o cartão deve.
    const pendingCents = cardBill(card, billMonth, all, date).pendingCents;
    const owedCents = -accountBalance(card, all);
    const payCents = Math.min(amountCents, pendingCents, owedCents);
    if (payCents <= 0) return { ok: false, reason: 'nothing-owed' };
    this.addTransfer({
      date,
      amountCents: payCents,
      fromId: from.id,
      toId: cardId,
      desc: 'Pagamento de fatura',
      payBillMonth: billMonth,
    });
    return { ok: true, from: from.name, paidCents: payCents };
  }

  private _occurrenceTx(
    r: FinanceRecurring,
    date: string,
    amountCents: number,
  ): FinanceTx {
    return {
      id: recurringOccurrenceId(r.id, date),
      date,
      desc: r.desc,
      amountCents,
      kind: r.kind,
      categoryId: r.categoryId,
      accountId: r.accountId,
      recurringId: r.id,
      ...(r.personId ? { personId: r.personId } : {}),
    };
  }

  importRows(rows: CsvImportRow[]): {
    added: number;
    updated: number;
    duplicates: number;
  } {
    let cfg = this._cfg();
    const findOrCreate = (
      list: FinanceLabel[],
      name: string,
    ): { list: FinanceLabel[]; id?: string } => {
      if (!name) return { list };
      const hit = list.find((x) => normalizeWord(x.name) === normalizeWord(name));
      if (hit) return { list, id: hit.id };
      const created = {
        id: newFinanceId(),
        name,
        color: FINANCE_COLORS[list.length % FINANCE_COLORS.length],
      };
      return { list: [...list, created], id: created.id };
    };
    const existing = new Map(this.allTxs().map((t) => [t.id, t]));
    const out: FinanceTx[] = [];
    let added = 0;
    let updated = 0;
    let duplicates = 0;
    const seen = new Set(this.allTxs().map(txFingerprint));
    for (const r of rows) {
      // Linha sem código que já existe (mesma data, valor e descrição): não duplica.
      if (!(r.id && existing.has(r.id))) {
        const fp = txFingerprint(r);
        if (seen.has(fp)) {
          duplicates++;
          continue;
        }
        seen.add(fp);
      }
      let categoryId = cfg.categories.find(
        (c) => normalizeWord(c.name) === normalizeWord(r.category),
      )?.id;
      if (!categoryId && r.category) {
        categoryId = newFinanceId();
        cfg = {
          ...cfg,
          categories: [
            ...cfg.categories,
            {
              id: categoryId,
              name: r.category,
              emoji: '🏷️',
              keywords: [],
              isIncome: r.kind === 'in',
            },
          ],
        };
      }
      let accountId = cfg.accounts.find(
        (a) => normalizeWord(a.name) === normalizeWord(r.account),
      )?.id;
      if (!accountId && r.account) {
        accountId = newFinanceId();
        cfg = {
          ...cfg,
          accounts: [...cfg.accounts, { id: accountId, name: r.account, type: 'pix' }],
        };
      }
      const p = findOrCreate(cfg.people, r.person);
      cfg = { ...cfg, people: p.list };
      const tagIds: string[] = [];
      for (const tagName of r.tags) {
        const t = findOrCreate(cfg.tags, tagName);
        cfg = { ...cfg, tags: t.list };
        if (t.id) tagIds.push(t.id);
      }
      const prev = r.id ? existing.get(r.id) : undefined;
      const tx: FinanceTx = {
        ...(prev ?? {}),
        id: prev?.id ?? r.id ?? newFinanceId(),
        date: r.date,
        desc: r.desc,
        amountCents: r.amountCents,
        kind: r.kind,
        categoryId:
          categoryId ?? guessCategory(r.desc, r.kind, cfg.categories, cfg.learned),
        accountId: accountId ?? cfg.accounts[0]?.id ?? 'pix',
        personId: p.id,
        tagIds: tagIds.length ? tagIds : undefined,
      };
      if (prev) updated++;
      else added++;
      out.push(tx);
    }
    this.saveCfg(cfg);
    this._upsertTxs(out);
    return { added, updated, duplicates };
  }

  // ---- configuração --------------------------------------------------

  /**
   * Grava só as peças da configuração que mudaram, cada uma no seu registro,
   * para não desfazer o que outro aparelho mudou em outra peça.
   */
  saveCfg(cfg: FinanceCfg): void {
    const writes = diffCfg(this._cfgRecords, cfg);
    applyCfgWrites(this._cfgRecords, writes);
    for (const [id, json] of writes.persist) this._persist(id, json);
    for (const id of writes.remove) this._remove(id);
    this._cfg.set(buildCfg(this._cfgRecords));
  }

  // ---- interno -------------------------------------------------------

  private _upsertTxs(txs: FinanceTx[]): void {
    if (!txs.length) return;
    for (const tx of txs) {
      const clean = Object.fromEntries(
        Object.entries(tx).filter(([, v]) => v !== undefined),
      ) as unknown as FinanceTx;
      this._records.entries.set(clean.id, clean);
      this._records.deleted.delete(clean.id);
      this._persist(entryRecordId(clean.id), encodeEntry(clean));
    }
    this._rebuild();
  }

  /**
   * Apagar um lançamento do mês antigo grava uma remoção, para a base não
   * reaparecer; um que só existe no registro próprio tem o registro apagado.
   * O de uma conta fixa também grava a remoção, para não ser lançado de novo.
   */
  private _removeTxs(ids: string[]): void {
    if (!ids.length) return;
    const legacyIds = legacyTxIds(this._records);
    const gone = new Set(ids);
    const occurrenceIds = new Set(
      this.allTxs()
        .filter((t) => gone.has(t.id) && t.recurringId)
        .map((t) =>
          t.id.startsWith(`rec-${t.recurringId}-`)
            ? t.id
            : recurringOccurrenceId(t.recurringId as string, t.date),
        ),
    );
    for (const id of new Set([...gone, ...occurrenceIds])) {
      this._records.entries.delete(id);
      if (legacyIds.has(id) || occurrenceIds.has(id)) {
        this._records.deleted.add(id);
        this._persist(entryRecordId(id), encodeEntryTombstone());
      } else {
        this._records.deleted.delete(id);
        this._remove(entryRecordId(id));
      }
    }
    this._rebuild();
  }

  private _rebuild(): void {
    this._txByMonth.set(buildTxByMonth(this._records));
  }

  private _rememberOwnWrite(id: string, json: string): void {
    const recent = [...(this._ownWrites.get(id) ?? []), json];
    this._ownWrites.set(id, recent.slice(-OWN_WRITE_MEMORY));
  }

  /**
   * A última gravação local é sempre eco. Uma gravação local anterior só é
   * eco enquanto a mais nova ainda está a caminho do estado: depois disso, o
   * mesmo valor vindo do estado é um backup restaurado ou outro aparelho.
   */
  private _isOwnEcho(id: string, text: string): boolean {
    const recent = this._ownWrites.get(id);
    if (!recent?.length) return false;
    if (recent[recent.length - 1] === text) return true;
    return this._persistence.hasPendingWrite(id) && recent.includes(text);
  }

  private _persist(id: string, json: string): void {
    this._rememberOwnWrite(id, json);
    const onFailure = (err: unknown): void => {
      Log.err('FinanceService: could not persist', {
        id: logSafeId(id),
        errName: (err as Error)?.name,
      });
    };
    try {
      void this._persistence.persistPluginUserData(id, json).catch(onFailure);
    } catch (err) {
      onFailure(err);
    }
  }

  private _remove(id: string): void {
    this._ownWrites.delete(id);
    const onFailure = (err: unknown): void => {
      Log.err('FinanceService: could not remove', {
        id: logSafeId(id),
        errName: (err as Error)?.name,
      });
    };
    try {
      void this._persistence.removePluginUserData(id).catch(onFailure);
    } catch (err) {
      onFailure(err);
    }
  }

  private async _syncFromState(
    raw: ReadonlyArray<{ id: string; data: string }>,
  ): Promise<void> {
    const seq = ++this._decodeSeq;
    const mine = raw.filter((r) => r.id.startsWith(`${OWNER}:`));
    const seenIds = new Set(mine.map((r) => r.id));
    let txsChanged = false;

    for (const item of mine) {
      if (this._lastRaw.get(item.id) === item.data) continue;
      this._lastRaw.set(item.id, item.data);
      try {
        const text = await decodeFromPersist(item.data);
        // Uma leitura mais nova já marcou outro valor deste registro; ela aplica.
        if (this._lastRaw.get(item.id) !== item.data) continue;
        // Eco de uma gravação feita aqui: o valor local já está aplicado (e
        // pode haver um mais novo a caminho).
        if (this._isOwnEcho(item.id, text)) continue;
        // Valor de outro aparelho: daqui em diante, voltar a um valor que este
        // aparelho já gravou também é mudança remota.
        this._ownWrites.delete(item.id);
        txsChanged = this._applyRemote(item.id, JSON.parse(text)) || txsChanged;
      } catch (err) {
        this.hasReadError.set(true);
        Log.err('FinanceService: could not read stored data', {
          id: logSafeId(item.id),
          errName: (err as Error)?.name,
        });
      }
    }
    if (seq !== this._decodeSeq) {
      // A leitura mais nova cuida das remoções; o que foi aplicado aqui entra já.
      if (txsChanged) this._rebuild();
      this._rebuildCfgIfDirty();
      return;
    }

    // Registro apagado em outro aparelho ou ausente do backup restaurado. Uma
    // gravação local ainda a caminho do estado vale mais.
    for (const id of [...this._lastRaw.keys()]) {
      if (seenIds.has(id)) continue;
      this._lastRaw.delete(id);
      if (this._persistence.hasPendingWrite(id)) continue;
      this._ownWrites.delete(id);
      txsChanged = this._applyRemote(id, null) || txsChanged;
    }
    if (txsChanged) this._rebuild();
    this._rebuildCfgIfDirty();
    this._isLoaded.set(true);
    this._appliedRaw.set(raw);
  }

  private _rebuildCfgIfDirty(): void {
    if (!this._cfgDirty) return;
    this._cfgDirty = false;
    this._cfg.set(buildCfg(this._cfgRecords));
  }

  /** Aplica um registro vindo do estado. Devolve true se os lançamentos mudaram. */
  private _applyRemote(id: string, json: unknown): boolean {
    if (id === CFG_ID) {
      this._cfgRecords.legacy = json ?? null;
      this._cfgDirty = true;
      return false;
    }
    if (id.startsWith(CFG_RECORD_PREFIX)) {
      if (!parseCfgRecordId(id)) return false;
      if (json === null) this._cfgRecords.overlays.delete(id);
      else this._cfgRecords.overlays.set(id, json);
      this._cfgDirty = true;
      return false;
    }
    const parsed = parseFinanceRecordId(id);
    if (!parsed) return false;
    if (parsed.kind === 'legacy') {
      const txs = json === null ? [] : decodeLegacyMonth(json);
      if (txs.length) this._records.legacy.set(parsed.month, txs);
      else this._records.legacy.delete(parsed.month);
    } else {
      const decoded = json === null ? undefined : decodeEntry(parsed.txId, json);
      this._records.entries.delete(parsed.txId);
      this._records.deleted.delete(parsed.txId);
      if (decoded?.kind === 'tx') this._records.entries.set(parsed.txId, decoded.tx);
      else if (decoded?.kind === 'deleted') this._records.deleted.add(parsed.txId);
    }
    return true;
  }
}
