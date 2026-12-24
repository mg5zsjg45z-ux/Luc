import { TestBed } from '@angular/core/testing';
import { Store } from '@ngrx/store';
import { of } from 'rxjs';
import { PluginUserPersistenceService } from '../../plugins/plugin-user-persistence.service';
import { DateService } from '../../core/date/date.service';
import { cardBill } from './finance-calc.util';
import { FinanceService } from './finance.service';
import { FinanceTx } from './finance.model';

describe('FinanceService (lote e desfazer)', () => {
  let svc: FinanceService;
  let persisted: string[];

  beforeEach(() => {
    persisted = [];
    TestBed.configureTestingModule({
      providers: [
        { provide: Store, useValue: { select: () => of([]) } },
        {
          provide: PluginUserPersistenceService,
          useValue: {
            persistPluginUserData: (id: string) => {
              persisted.push(id);
              return Promise.resolve();
            },
            removePluginUserData: () => Promise.resolve(),
            hasPendingWrite: () => false,
          },
        },
        { provide: DateService, useValue: { todayStr: () => '2026-12-04' } },
      ],
    });
    svc = TestBed.inject(FinanceService);
  });

  const add = (desc: string, date = '2026-12-01'): string =>
    svc.addTx({
      desc,
      date,
      amountCents: 1000,
      kind: 'out',
      categoryId: 'mercado',
      accountId: 'pix',
    }).id;

  it('desfaz a criação', () => {
    add('pão');
    expect(svc.allTxs().length).toBe(1);
    svc.undo();
    expect(svc.allTxs().length).toBe(0);
    expect(svc.undoLabel()).toBeNull();
  });

  it('desfaz alteração em lote', () => {
    const a = add('a');
    const b = add('b');
    expect(svc.bulkUpdate(new Set([a, b]), { categoryId: 'casa' })).toBe(2);
    expect(svc.allTxs().every((t) => t.categoryId === 'casa')).toBeTrue();
    svc.undo();
    expect(svc.allTxs().every((t) => t.categoryId === 'mercado')).toBeTrue();
  });

  it('desfaz exclusão em lote', () => {
    const a = add('a');
    const b = add('b', '2026-11-10');
    expect(svc.bulkRemove([a, b])).toBe(2);
    expect(svc.allTxs().length).toBe(0);
    svc.undo();
    expect(
      svc
        .allTxs()
        .map((t) => t.id)
        .sort(),
    ).toEqual([a, b].sort());
    expect(svc.txsOf('2026-11').length).toBe(1);
  });

  it('desfaz mudança de mês sem deixar cópia', () => {
    const a = add('a');
    const tx = svc.allTxs().find((t) => t.id === a)!;
    svc.updateTx({ ...tx, date: '2027-01-05' });
    expect(svc.txsOf('2027-01').length).toBe(1);
    svc.undo();
    expect(svc.txsOf('2027-01').length).toBe(0);
    expect(svc.txsOf('2026-12').length).toBe(1);
  });

  it('lote sem mudança não cria passo de desfazer', () => {
    const a = add('a');
    expect(svc.bulkUpdate(new Set([a]), { categoryId: 'mercado' })).toBe(0);
    expect(svc.undoLabel()).toBe('Lançamento criado');
  });

  it('importa extrato sem repetir FITID e desfaz o lote inteiro', () => {
    const rows = [
      {
        fitId: 'F1',
        date: '2026-12-02',
        desc: 'PADARIA',
        amountCents: 500,
        kind: 'out' as const,
      },
      {
        fitId: 'F2',
        date: '2026-11-30',
        desc: 'SALARIO',
        amountCents: 9000,
        kind: 'in' as const,
      },
      {
        fitId: 'F1',
        date: '2026-12-02',
        desc: 'PADARIA',
        amountCents: 500,
        kind: 'out' as const,
      },
    ];
    const r = svc.importStatement(rows, 'pix');
    expect(r.added).toBe(2);
    expect(svc.importStatement(rows, 'pix').added).toBe(0);
    expect(svc.allTxs().every((t) => t.importBatch === r.batch)).toBeTrue();
    add('manual');
    expect(svc.removeImportBatch(r.batch)).toBe(2);
    expect(svc.allTxs().map((t) => t.desc)).toEqual(['manual']);
  });

  it('regras valem ao lançar, ao importar e no que já existe (com desfazer)', () => {
    const before = add('UBER viagem');
    svc.saveCfg({
      ...svc.cfg(),
      rules: [{ id: 'r', contains: 'uber', setCategoryId: 'transporte', addTagId: 't' }],
    });
    const centro = add('uber centro');
    const created = svc.allTxs().find((t) => t.id === centro)!;
    // categoria escolhida à mão vale; tag da regra entra
    expect(created.categoryId).toBe('mercado');
    expect(created.tagIds).toEqual(['t']);
    const auto = svc.addTx({
      desc: 'uber casa',
      date: '2026-12-02',
      amountCents: 900,
      kind: 'out',
      accountId: 'pix',
    });
    expect(auto.categoryId).toBe('transporte');
    svc.importStatement(
      [{ date: '2026-12-03', desc: 'UBER *TRIP', amountCents: 100, kind: 'out' }],
      'pix',
    );
    expect(svc.allTxs().find((t) => t.desc === 'UBER *TRIP')?.categoryId).toBe(
      'transporte',
    );
    expect(svc.applyRulesToExisting()).toBe(2);
    expect(svc.allTxs().find((t) => t.id === before)?.categoryId).toBe('transporte');
    svc.undo();
    expect(svc.allTxs().find((t) => t.id === before)?.categoryId).toBe('mercado');
  });
  describe('saldo e fatura (auditoria)', () => {
    const withCard = (): void => {
      svc.saveCfg({
        ...svc.cfg(),
        accounts: [
          { id: 'pix', name: 'Pix', type: 'pix', initialBalanceCents: 100000 },
          { id: 'card', name: 'Cartão', type: 'card', closingDay: 5, dueDay: 25 },
        ],
      });
    };
    const spend = (accountId: string, date: string, amountCents: number): void => {
      svc.addTx({
        desc: 'x',
        date,
        amountCents,
        kind: 'out',
        categoryId: 'mercado',
        accountId,
      });
    };

    it('conciliação de hoje não conta despesa de amanhã', () => {
      withCard();
      spend('pix', '2026-12-05', 10000); // amanhã
      // o banco mostra R$ 1.000 hoje (04/12): nada a ajustar
      expect(svc.reconcileAccount('pix', 100000, '2026-12-04')).toBe(0);
      expect(svc.allTxs().some((t) => t.isAdjustment)).toBeFalse();
    });

    it('conciliação considera o que já aconteceu até hoje', () => {
      withCard();
      spend('pix', '2026-12-03', 10000); // ontem
      expect(svc.reconcileAccount('pix', 100000, '2026-12-04')).toBe(10000);
    });

    it('fatura quitada não gera segundo pagamento (clique repetido)', () => {
      withCard();
      spend('card', '2026-12-02', 20000);
      const first = svc.payCardBill('card', 20000, '2026-12-04', '2026-12');
      expect(first.ok).toBeTrue();
      const second = svc.payCardBill('card', 20000, '2026-12-04', '2026-12');
      expect(second).toEqual({ ok: false, reason: 'nothing-owed' });
      expect(svc.allTxs().filter((t) => t.kind === 'transfer').length).toBe(1);
    });

    it('pagar novembro em dezembro quita novembro e não mexe em dezembro; segundo clique não duplica', () => {
      withCard();
      spend('card', '2026-11-03', 30000); // fatura de novembro (vence 25/11)
      spend('card', '2026-12-02', 20000); // fatura de dezembro (vence 25/12)
      const card = svc.cfg().accounts.find((a) => a.id === 'card')!;
      const bill = (m: string): ReturnType<typeof cardBill> =>
        cardBill(card, m, svc.allTxs(), '2026-12-04');
      expect(bill('2026-11').pendingCents).toBe(30000);
      expect(bill('2026-12').pendingCents).toBe(20000);

      const first = svc.payCardBill('card', 30000, '2026-12-04', '2026-11');
      expect(first).toEqual({ ok: true, from: 'Pix', paidCents: 30000 });
      expect(bill('2026-11').pendingCents).toBe(0);
      expect(bill('2026-12').pendingCents).toBe(20000);

      const second = svc.payCardBill('card', 30000, '2026-12-04', '2026-11');
      expect(second).toEqual({ ok: false, reason: 'nothing-owed' });
      expect(svc.allTxs().filter((t) => t.kind === 'transfer').length).toBe(1);
    });

    it('pagamento nunca passa do que o cartão deve', () => {
      withCard();
      spend('card', '2026-12-02', 20000);
      const res = svc.payCardBill('card', 50000, '2026-12-04', '2026-12');
      expect(res).toEqual({ ok: true, from: 'Pix', paidCents: 20000 });
    });
  });

  describe('pagamento de dívida', () => {
    const addDebt = (extra: Record<string, unknown> = {}): void =>
      svc.saveCfg({
        ...svc.cfg(),
        debts: [
          {
            id: 'd',
            name: 'Carro',
            balanceCents: 100000,
            monthlyRatePct: 2,
            paymentCents: 10000,
            interestMonth: '2026-11',
            ...extra,
          },
        ],
      });
    const saved = (): { balanceCents: number; payments?: unknown[] } =>
      svc.cfg().debts![0];

    it('cria o lançamento na conta escolhida e liga ao pagamento', () => {
      addDebt();
      expect(svc.payDebt('d', { amountCents: 10000, accountId: 'pix' })).toBeTrue();
      const [tx] = svc.allTxs();
      expect([tx.kind, tx.accountId, tx.amountCents]).toEqual(['out', 'pix', 10000]);
      expect(saved().payments).toEqual([
        {
          date: '2026-12-04',
          amountCents: 10000,
          interestCents: 2000,
          txId: tx.id,
          txCreated: true,
        },
      ]);
    });

    it('usando um lançamento existente, não cria nem altera nada nele', () => {
      addDebt();
      const id = add('boleto');
      const before = { ...svc.allTxs()[0] };
      svc.payDebt('d', { amountCents: 1000, accountId: 'pix', existingTxId: id });
      expect(svc.allTxs()).toEqual([before]);
      expect(saved().payments?.[0]).toEqual(
        jasmine.objectContaining({ txId: id, txCreated: false }),
      );
    });

    it('sem conta escolhida só registra na dívida', () => {
      addDebt();
      svc.payDebt('d', { amountCents: 10000 });
      expect(svc.allTxs().length).toBe(0);
      expect(saved().balanceCents).toBe(92000);
    });

    it('dívida da fatura do cartão sai como transferência, não como novo gasto', () => {
      svc.saveCfg({
        ...svc.cfg(),
        accounts: [...svc.cfg().accounts, { id: 'nu', name: 'Nubank', type: 'card' }],
      });
      addDebt({ cardId: 'nu' });
      svc.payDebt('d', { amountCents: 10000, accountId: 'pix' });
      const [tx] = svc.allTxs();
      expect([tx.kind, tx.toAccountId]).toEqual(['transfer', 'nu']);
    });

    it('dívida antiga sem saldo confirmado não registra nem lança', () => {
      addDebt({ interestMonth: undefined });
      expect(svc.payDebt('d', { amountCents: 10000, accountId: 'pix' })).toBeFalse();
      expect(svc.allTxs().length).toBe(0);
      expect(saved().balanceCents).toBe(100000);
    });
  });

  it('desfaz transferência e pagamento de dívida num passo só', () => {
    svc.saveCfg({
      ...svc.cfg(),
      debts: [
        {
          id: 'd',
          name: 'Loja',
          balanceCents: 10000,
          monthlyRatePct: 0,
          paymentCents: 1000,
        },
      ],
    });
    expect(svc.payDebt('d', { amountCents: 1000, accountId: 'pix' })).toBeTrue();
    expect(svc.allTxs().length).toBe(1);
    expect(svc.cfg().debts![0].balanceCents).toBe(9000);
    svc.undo();
    expect(svc.allTxs().length).toBe(0);
    expect(svc.cfg().debts![0].balanceCents).toBe(10000);
    expect(svc.undoLabel()).toBeNull();
  });

  it('apagar o lançamento de uma conta fixa não o traz de volta', () => {
    svc.saveCfg({
      ...svc.cfg(),
      recurring: [
        {
          id: 'luz',
          desc: 'Luz',
          amountCents: 15000,
          kind: 'out',
          categoryId: 'casa',
          accountId: 'pix',
          day: 2,
          isActive: true,
          autoPost: true,
        },
      ],
    });
    const luz = (): FinanceTx[] => svc.allTxs().filter((t) => t.recurringId === 'luz');
    svc.applyRecurring('2026-12-04');
    expect(luz().length).toBe(1);
    svc.updateTx({ ...luz()[0], date: '2026-12-03' });
    svc.applyRecurring('2026-12-04');
    expect(luz().map((t) => t.date)).toEqual(['2026-12-03']);
    svc.removeTx(luz()[0].id);
    svc.applyRecurring('2026-12-04');
    expect(luz()).toEqual([]);
    // Lançar à mão continua possível.
    svc.postOccurrence('luz', '2026-12-02');
    expect(luz().length).toBe(1);
  });
});
