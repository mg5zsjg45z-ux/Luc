import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { FinanceScheduleDuesComponent } from './finance-schedule-dues.component';
import { FinanceLockService } from './finance-lock.service';
import { FinanceService } from './finance.service';
import { DEFAULT_FINANCE_CFG, FinanceCfg, FinanceTx } from './finance.model';

describe('FinanceScheduleDuesComponent', () => {
  const cfg = signal<FinanceCfg>({
    ...DEFAULT_FINANCE_CFG,
    accounts: [
      { id: 'pix', name: 'Pix', type: 'pix' },
      { id: 'c', name: 'Cartão', type: 'card', closingDay: 20, dueDay: 27 },
    ],
    recurring: [
      {
        id: 'r',
        desc: 'Internet',
        amountCents: 10000,
        kind: 'out',
        categoryId: 'casa',
        accountId: 'pix',
        day: 10,
        isActive: true,
      },
    ],
  });
  const hasPin = signal(false);
  const loaded = signal(true);
  const purchase: FinanceTx = {
    id: 'purchase',
    date: '2026-12-03',
    desc: 'Compra',
    amountCents: 5000,
    kind: 'out',
    categoryId: 'casa',
    accountId: 'c',
  };
  const txs = signal<FinanceTx[]>([purchase]);

  beforeEach(() => {
    hasPin.set(false);
    loaded.set(true);
    txs.set([purchase]);
    TestBed.configureTestingModule({
      imports: [FinanceScheduleDuesComponent],
      providers: [
        provideRouter([]),
        { provide: FinanceLockService, useValue: { hasPin } },
        {
          provide: FinanceService,
          useValue: { cfg, allTxs: txs, isLoaded: loaded, today: () => '2026-12-01' },
        },
      ],
    });
  });

  const create = (days: string[]) => {
    const fixture = TestBed.createComponent(FinanceScheduleDuesComponent);
    fixture.componentRef.setInput('days', days);
    fixture.detectChanges();
    return fixture;
  };

  it('shows only outstanding dues in the visible period', () => {
    const fixture = create(['2026-12-10', '2026-12-27']);
    expect(fixture.componentInstance.items().map((item) => item.label)).toEqual([
      'Internet',
      'Fatura Cartão',
    ]);
    fixture.componentRef.setInput('days', ['2026-12-27']);
    fixture.detectChanges();
    expect(fixture.componentInstance.items().length).toBe(1);
  });

  it('removes dues that have been paid', () => {
    const fixture = create(['2026-12-10', '2026-12-27']);
    txs.set([
      purchase,
      {
        ...purchase,
        id: 'payment',
        date: '2026-12-10',
        accountId: 'pix',
        recurringId: 'r',
      },
      {
        ...purchase,
        id: 'bill-payment',
        date: '2026-12-26',
        kind: 'transfer',
        accountId: 'pix',
        toAccountId: 'c',
      },
    ]);
    fixture.detectChanges();
    expect(fixture.componentInstance.items()).toEqual([]);
  });

  it('hides the entire disclosure when a finance PIN is configured', () => {
    const fixture = create(['2026-12-10']);
    expect(fixture.nativeElement.querySelector('details')).not.toBeNull();
    hasPin.set(true);
    fixture.detectChanges();
    expect(fixture.componentInstance.items()).toEqual([]);
    expect(fixture.nativeElement.querySelector('details')).toBeNull();
  });

  it('does not show data before finance hydration', () => {
    loaded.set(false);
    const fixture = create(['2026-12-10']);
    expect(fixture.componentInstance.items()).toEqual([]);
  });
});
