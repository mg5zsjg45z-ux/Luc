import { TestBed } from '@angular/core/testing';
import { StandaloneAlertsService } from './standalone-alerts.service';
import { StandaloneReminderStore } from './standalone-reminder-store.service';
import { createStandaloneReminder } from './standalone-reminder';

describe('StandaloneAlertsService', () => {
  const details = { title: 'Test', scheduledAt: 1, timeZone: 'UTC' };
  const one = createStandaloneReminder('one', details);
  const two = createStandaloneReminder('two', details);
  const setup = (): {
    service: StandaloneAlertsService;
    store: jasmine.SpyObj<StandaloneReminderStore>;
    deliver: jasmine.Spy<(item: typeof one) => Promise<void>>;
  } => {
    const store = jasmine.createSpyObj<StandaloneReminderStore>('store', [
      'list',
      'claim',
      'release',
    ]);
    store.list.and.resolveTo([two, one, { ...one, id: 'paused', status: 'paused' }]);
    store.claim.and.resolveTo(true);
    store.release.and.resolveTo();
    TestBed.configureTestingModule({
      providers: [{ provide: StandaloneReminderStore, useValue: store }],
    });
    const service = TestBed.inject(StandaloneAlertsService);
    const deliver = spyOn(
      service as unknown as { _deliver: (item: typeof one) => Promise<void> },
      '_deliver',
    ).and.resolveTo();
    return { service, store, deliver };
  };
  it('delivers simultaneous alerts once, skipping paused items', async () => {
    const { service, deliver } = setup();
    await service.refresh();
    await service.refresh();
    expect(service.due()).toEqual(['two', 'one']);
    expect(deliver).toHaveBeenCalledTimes(2);
  });
  it('leaves notifications claimed in another window alone', async () => {
    const { service, store, deliver } = setup();
    store.claim.and.resolveTo(false);
    await service.refresh();
    expect(deliver).not.toHaveBeenCalled();
  });
  it('retries a failed delivery without blocking or repeating the other', async () => {
    const { service, store, deliver } = setup();

    let first = true;
    deliver.and.callFake(async () => {
      if (first) {
        first = false;
        throw new Error('offline');
      }
    });
    await service.refresh();
    expect(service.failed()).toBeTrue();
    expect(store.release).toHaveBeenCalledOnceWith(two);
    await service.refresh();
    expect(deliver).toHaveBeenCalledTimes(3);
    expect(service.failed()).toBeFalse();
  });
});
