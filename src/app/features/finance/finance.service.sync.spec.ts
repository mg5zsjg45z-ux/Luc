import { TestBed } from '@angular/core/testing';
import { provideMockStore, MockStore } from '@ngrx/store/testing';
import { PluginUserPersistenceService } from '../../plugins/plugin-user-persistence.service';
import { selectPluginUserDataFeatureState } from '../../plugins/store/plugin-user-data.reducer';
import { DateService } from '../../core/date/date.service';
import { FinanceService } from './finance.service';
import { recurringOccurrenceId } from './finance-recurring.util';
import { FinanceTx } from './finance.model';

const tx = (id: string, date: string, desc = id): FinanceTx => ({
  id,
  date,
  desc,
  amountCents: 1000,
  kind: 'out',
  categoryId: 'mercado',
  accountId: 'pix',
});

describe('FinanceService (um registro por lançamento)', () => {
  let svc: FinanceService;
  let persist: jasmine.Spy;
  let remove: jasmine.Spy;
  let pending: jasmine.Spy;
  let store: MockStore;

  /** Coloca registros no estado (como a sincronização faria) e espera a leitura. */
  const setStored = async (items: { id: string; data: string }[]): Promise<void> => {
    store.overrideSelector(selectPluginUserDataFeatureState, items);
    store.refreshState();
    TestBed.tick();
    for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r));
  };

  const entry = (t: FinanceTx): { id: string; data: string } => ({
    id: `luc-finance:entry:${t.id}`,
    data: JSON.stringify({ tx: t }),
  });

  const legacyDec = {
    id: 'luc-finance:tx:2026-12',
    data: JSON.stringify({
      txs: [tx('a1', '2026-12-01', 'antigo 1'), tx('a2', '2026-12-02', 'antigo 2')],
    }),
  };

  const descs = (): string[] =>
    svc
      .allTxs()
      .map((t) => t.desc)
      .sort();

  beforeEach(() => {
    persist = jasmine.createSpy('persist').and.resolveTo();
    remove = jasmine.createSpy('remove').and.resolveTo();
    pending = jasmine.createSpy('pending').and.returnValue(false);
    TestBed.configureTestingModule({
      providers: [
        provideMockStore({
          selectors: [{ selector: selectPluginUserDataFeatureState, value: [] }],
        }),
        {
          provide: PluginUserPersistenceService,
          useValue: {
            persistPluginUserData: persist,
            removePluginUserData: remove,
            hasPendingWrite: pending,
          },
        },
        { provide: DateService, useValue: { todayStr: () => '2026-12-04' } },
      ],
    });
    store = TestBed.inject(MockStore);
    svc = TestBed.inject(FinanceService);
  });

  it('grava cada lançamento num registro próprio, nunca o mês', () => {
    const a = svc.addTx({
      desc: 'pão',
      date: '2026-12-01',
      amountCents: 500,
      kind: 'out',
      categoryId: 'mercado',
      accountId: 'pix',
    });
    expect(persist.calls.allArgs()).toEqual([
      [`luc-finance:entry:${a.id}`, JSON.stringify({ tx: a })],
    ]);
    expect(persist.calls.allArgs().some(([id]) => id.includes(':tx:'))).toBeFalse();
  });

  it('lê o mês antigo e grava só o que muda, sem regravar a base', async () => {
    await setStored([legacyDec]);
    expect(descs()).toEqual(['antigo 1', 'antigo 2']);
    expect(persist).not.toHaveBeenCalled();

    const a1 = svc.allTxs().find((t) => t.id === 'a1')!;
    svc.updateTx({ ...a1, desc: 'antigo 1 editado' });
    expect(persist.calls.allArgs()).toEqual([
      [
        'luc-finance:entry:a1',
        JSON.stringify({ tx: { ...a1, desc: 'antigo 1 editado' } }),
      ],
    ]);

    // Apagar lançamento da base grava remoção; a base continua intacta.
    persist.calls.reset();
    svc.removeTx('a2');
    expect(persist.calls.allArgs()).toEqual([
      ['luc-finance:entry:a2', JSON.stringify({ deleted: true })],
    ]);
    expect(remove).not.toHaveBeenCalled();
    expect(descs()).toEqual(['antigo 1 editado']);

    // Desfazer devolve o lançamento por cima da remoção.
    persist.calls.reset();
    svc.undo();
    expect(descs()).toEqual(['antigo 1 editado', 'antigo 2']);
    expect(persist.calls.mostRecent().args[0]).toBe('luc-finance:entry:a2');
    expect(remove).not.toHaveBeenCalled();
  });

  it('apagar lançamento que só existe no registro próprio apaga o registro', () => {
    const a = svc.addTx({
      desc: 'novo',
      date: '2026-12-01',
      amountCents: 500,
      kind: 'out',
      categoryId: 'mercado',
      accountId: 'pix',
    });
    svc.removeTx(a.id);
    expect(remove).toHaveBeenCalledOnceWith(`luc-finance:entry:${a.id}`);
    expect(svc.allTxs().length).toBe(0);
  });

  it('mudar de mês não deixa cópia na base nem apaga e regrava', async () => {
    await setStored([legacyDec]);
    const a1 = svc.allTxs().find((t) => t.id === 'a1')!;
    svc.updateTx({ ...a1, date: '2027-01-05' });
    expect(svc.txsOf('2026-12').map((t) => t.id)).toEqual(['a2']);
    expect(svc.txsOf('2027-01').map((t) => t.id)).toEqual(['a1']);
    expect(remove).not.toHaveBeenCalled();
    expect(persist.calls.allArgs().map(([id]) => id)).toEqual(['luc-finance:entry:a1']);
  });

  it('junta lançamentos de dois aparelhos no mesmo mês sem perder nenhum', async () => {
    await setStored([legacyDec]);
    const local = svc.addTx({
      desc: 'aqui',
      date: '2026-12-03',
      amountCents: 700,
      kind: 'out',
      categoryId: 'mercado',
      accountId: 'pix',
    });
    const localItem = entry(local);
    const remoteItem = entry(tx('r1', '2026-12-03', 'outro aparelho'));
    await setStored([legacyDec, localItem, remoteItem]);
    expect(descs()).toEqual(['antigo 1', 'antigo 2', 'aqui', 'outro aparelho']);

    // Remoção feita no outro aparelho também chega.
    await setStored([legacyDec, localItem]);
    expect(descs()).toEqual(['antigo 1', 'antigo 2', 'aqui']);

    // Remoção de um lançamento da base feita no outro aparelho.
    await setStored([
      legacyDec,
      localItem,
      { id: 'luc-finance:entry:a1', data: JSON.stringify({ deleted: true }) },
    ]);
    expect(descs()).toEqual(['antigo 2', 'aqui']);
  });

  it('ignora o próprio eco atrasado quando já há valor mais novo', async () => {
    const a = svc.addTx({
      desc: 'v1',
      date: '2026-12-01',
      amountCents: 500,
      kind: 'out',
      categoryId: 'mercado',
      accountId: 'pix',
    });
    svc.updateTx({ ...a, desc: 'v2' });
    // A segunda gravação ainda espera a vez na persistência.
    pending.and.returnValue(true);
    await setStored([entry(a)]);
    expect(descs()).toEqual(['v2']);
  });

  it('aplica a edição de outro aparelho logo depois de uma gravação local', async () => {
    const a = svc.addTx({
      desc: 'meu',
      date: '2026-12-01',
      amountCents: 500,
      kind: 'out',
      categoryId: 'mercado',
      accountId: 'pix',
    });
    await setStored([entry({ ...a, desc: 'editado lá' })]);
    expect(descs()).toEqual(['editado lá']);
  });

  it('segue o backup restaurado logo depois de uma edição', async () => {
    const a = svc.addTx({
      desc: 'do backup',
      date: '2026-12-01',
      amountCents: 500,
      kind: 'out',
      categoryId: 'mercado',
      accountId: 'pix',
    });
    await setStored([entry(a)]);
    svc.updateTx({ ...a, desc: 'editado depois' });
    await setStored([entry({ ...a, desc: 'editado depois' })]);
    const b = svc.addTx({
      desc: 'criado depois',
      date: '2026-12-02',
      amountCents: 700,
      kind: 'out',
      categoryId: 'mercado',
      accountId: 'pix',
    });
    await setStored([entry({ ...a, desc: 'editado depois' }), entry(b)]);

    // O backup não tem o lançamento novo e traz o outro como era antes.
    await setStored([entry(a)]);
    expect(descs()).toEqual(['do backup']);
  });

  it('mantém o que ainda está a caminho do estado', async () => {
    const a = svc.addTx({
      desc: 'a caminho',
      date: '2026-12-01',
      amountCents: 500,
      kind: 'out',
      categoryId: 'mercado',
      accountId: 'pix',
    });
    await setStored([entry(a)]);
    svc.updateTx({ ...a, desc: 'a caminho v2' });
    pending.and.returnValue(true);
    await setStored([]);
    expect(descs()).toEqual(['a caminho v2']);
  });

  it('desfazer exclusão em lote não apaga e regrava o mesmo registro', () => {
    const a = svc.addTx({
      desc: 'a',
      date: '2026-12-01',
      amountCents: 500,
      kind: 'out',
      categoryId: 'mercado',
      accountId: 'pix',
    });
    svc.bulkRemove([a.id]);
    remove.calls.reset();
    persist.calls.reset();
    svc.undo();
    expect(remove).not.toHaveBeenCalled();
    expect(persist.calls.allArgs().map(([id]) => id)).toEqual([
      `luc-finance:entry:${a.id}`,
    ]);
    expect(descs()).toEqual(['a']);
  });

  it('conta fixa lançada nos dois aparelhos vira um lançamento só', async () => {
    svc.saveCfg({
      ...svc.cfg(),
      recurring: [
        {
          id: 'luz',
          desc: 'Conta de luz',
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
    svc.applyRecurring('2026-12-04');
    const posted = svc.allTxs().filter((t) => t.recurringId === 'luz');
    expect(posted.map((t) => t.id)).toEqual([recurringOccurrenceId('luz', '2026-12-02')]);

    // O outro aparelho lançou a mesma ocorrência: mesmo registro, um lançamento.
    await setStored([entry({ ...posted[0], desc: 'Conta de luz (outro aparelho)' })]);
    expect(svc.allTxs().filter((t) => t.recurringId === 'luz').length).toBe(1);
  });

  describe('configurações (um registro por peça)', () => {
    const legacyCfg = {
      id: 'luc-finance:cfg',
      data: JSON.stringify({
        tags: [{ id: 't1', name: 'Viagem', color: '#fff' }],
        learned: { ifood: 'comer-fora' },
      }),
    };

    it('lê o registro antigo e grava só a peça nova, nunca o registro antigo', async () => {
      await setStored([legacyCfg]);
      expect(svc.cfg().tags.map((t) => t.name)).toEqual(['Viagem']);
      expect(svc.cfg().learned).toEqual({ ifood: 'comer-fora' });

      svc.ensureTag('Festa');
      const ids = persist.calls.allArgs().map(([id]) => id);
      expect(ids.length).toBe(1);
      expect(ids[0]).toMatch(/^luc-finance:cfg:item:tags:/);
      expect(ids).not.toContain('luc-finance:cfg');
      expect(svc.cfg().tags.map((t) => t.name)).toEqual(['Viagem', 'Festa']);
    });

    it('peça gravada em outro aparelho entra sem desfazer a daqui', async () => {
      await setStored([legacyCfg]);
      svc.ensureTag('Festa');
      const mine = persist.calls.allArgs().map(([id, data]) => ({ id, data }));

      // O outro aparelho criou uma pessoa ao mesmo tempo.
      const other = {
        id: 'luc-finance:cfg:item:people:p1',
        data: JSON.stringify({
          pos: 0,
          item: { id: 'p1', name: 'Esposa', color: '#0f0' },
        }),
      };
      await setStored([legacyCfg, ...mine, other]);
      expect(svc.cfg().tags.map((t) => t.name)).toEqual(['Viagem', 'Festa']);
      expect(svc.cfg().people.map((p) => p.name)).toEqual(['Esposa']);

      // Remoção vinda do outro aparelho: a pessoa some.
      await setStored([legacyCfg, ...mine]);
      expect(svc.cfg().people).toEqual([]);
      expect(svc.cfg().tags.map((t) => t.name)).toEqual(['Viagem', 'Festa']);
    });

    it('apagar categoria da base grava remoção só dela', async () => {
      await setStored([legacyCfg]);
      svc.saveCfg({
        ...svc.cfg(),
        categories: svc.cfg().categories.filter((c) => c.id !== 'lazer'),
      });
      expect(persist.calls.allArgs()).toEqual([
        ['luc-finance:cfg:item:categories:lazer', JSON.stringify({ deleted: true })],
      ]);
      expect(svc.cfg().categories.some((c) => c.id === 'lazer')).toBeFalse();
    });
  });
});
