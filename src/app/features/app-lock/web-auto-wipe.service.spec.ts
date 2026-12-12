import { of } from 'rxjs';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { LS } from '../../core/persistence/storage-keys.const';
import { SnackService } from '../../core/snack/snack.service';
import { SyncConfirmedUploadService } from '../../imex/sync/sync-confirmed-upload.service';
import { SyncWrapperService } from '../../imex/sync/sync-wrapper.service';
import { GlobalConfigService } from '../config/global-config.service';
import {
  shouldAutoWipe,
  WEB_AUTO_WIPE_IDLE_MINUTES,
  WebAutoWipeService,
} from './web-auto-wipe.service';

describe('shouldAutoWipe', () => {
  const MIN = 60 * 1000;

  it('does not erase before the idle time', () => {
    expect(shouldAutoWipe((WEB_AUTO_WIPE_IDLE_MINUTES - 1) * MIN, true)).toBe(false);
  });

  it('erases after the idle time when sync is on', () => {
    expect(shouldAutoWipe((WEB_AUTO_WIPE_IDLE_MINUTES + 1) * MIN, true)).toBe(true);
  });

  it('never erases when sync is off', () => {
    expect(shouldAutoWipe(60 * MIN, false)).toBe(false);
  });
});

describe('WebAutoWipeService', () => {
  const HOUR_MS = 60 * 60 * 1000;
  let syncSpy: jasmine.Spy;
  let service: WebAutoWipeService;

  const setup = (): void => {
    syncSpy = jasmine.createSpy('sync').and.resolveTo(true);
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SyncConfirmedUploadService,
          useValue: { syncAndConfirmEverythingUploaded: syncSpy },
        },
        { provide: SyncWrapperService, useValue: { isSyncInProgress$: of(false) } },
        {
          provide: GlobalConfigService,
          useValue: { cfg: () => ({ sync: { isEnabled: true } }) },
        },
        { provide: SnackService, useValue: { open: jasmine.createSpy('open') } },
      ],
    });
    service = TestBed.inject(WebAutoWipeService);
  };

  afterEach(() => localStorage.removeItem(LS.LUC_WEB_LAST_ACTIVITY));

  it('does not sync/erase right after the computer wakes from sleep', fakeAsync(() => {
    setup();
    // Simulate a long suspended gap between two ticks.
    (service as any)._lastTick = Date.now() - HOUR_MS;
    (service as any)._lastActivity = Date.now() - HOUR_MS;
    tick(0);
    void (service as any)._checkIdle();
    tick(0);
    expect(syncSpy).not.toHaveBeenCalled();
  }));

  it('uses activity from another tab', fakeAsync(() => {
    setup();
    (service as any)._lastActivity = Date.now() - HOUR_MS;
    localStorage.setItem(LS.LUC_WEB_LAST_ACTIVITY, String(Date.now()));
    void (service as any)._checkIdle();
    tick(0);
    expect(syncSpy).not.toHaveBeenCalled();
  }));
});
