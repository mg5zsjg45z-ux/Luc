import { of } from 'rxjs';
import { provideMockStore } from '@ngrx/store/testing';
import { selectTimer } from '../focus-mode/store/focus-mode.selectors';
import { clearDraft, saveDraft } from '../notes-vault/note-draft.util';
import { fakeAsync, TestBed, tick } from '@angular/core/testing';
import { LS } from '../../core/persistence/storage-keys.const';
import { SnackService } from '../../core/snack/snack.service';
import { SyncConfirmedUploadService } from '../../imex/sync/sync-confirmed-upload.service';
import { SyncProviderManager } from '../../op-log/sync-providers/provider-manager.service';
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
  let snackSpy: jasmine.Spy;
  let isSyncEnabled = true;
  let focusPurpose: 'work' | null = null;
  let service: WebAutoWipeService;

  const setup = (): void => {
    snackSpy = jasmine.createSpy('open');
    syncSpy = jasmine.createSpy('sync').and.resolveTo(true);
    TestBed.configureTestingModule({
      providers: [
        {
          provide: SyncConfirmedUploadService,
          useValue: {
            syncAndConfirmEverythingUploaded: syncSpy,
            isEverythingUploadedNow: () => Promise.resolve(false),
          },
        },
        { provide: SyncWrapperService, useValue: { isSyncInProgress$: of(false) } },
        { provide: SyncProviderManager, useValue: { syncStatus$: of('IN_SYNC') } },
        {
          provide: GlobalConfigService,
          useValue: { cfg: () => ({ sync: { isEnabled: isSyncEnabled } }) },
        },
        { provide: SnackService, useValue: { open: snackSpy } },
        provideMockStore({
          selectors: [
            {
              selector: selectTimer,
              value: {
                isRunning: false,
                startedAt: null,
                elapsed: 0,
                duration: 0,
                purpose: focusPurpose,
              },
            },
          ],
        }),
      ],
    });
    service = TestBed.inject(WebAutoWipeService);
  };

  afterEach(() => {
    localStorage.removeItem(LS.LUC_WEB_LAST_ACTIVITY);
    isSyncEnabled = true;
    focusPurpose = null;
  });

  it('first use without sync: no "wait for the first sync" notice', () => {
    localStorage.removeItem('LUC_WEB_FIRST_SYNC_DONE');
    isSyncEnabled = false;
    setup();
    (service as any)._warnUntilFirstSync();
    expect(snackSpy).not.toHaveBeenCalled();
  });

  it('fresh copy with sync on: asks to wait for the first sync', () => {
    localStorage.removeItem('LUC_WEB_FIRST_SYNC_DONE');
    setup();
    (service as any)._warnUntilFirstSync();
    expect(snackSpy).toHaveBeenCalledTimes(1);
  });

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

  const goIdle = (): void => {
    (service as any)._lastTick = Date.now();
    (service as any)._lastActivity = Date.now() - HOUR_MS;
    localStorage.setItem(LS.LUC_WEB_LAST_ACTIVITY, String(Date.now() - HOUR_MS));
  };

  it('does not erase during a focus session or with unsaved note text', async () => {
    focusPurpose = 'work';
    setup();
    goIdle();
    await (service as any)._checkIdle();
    expect(syncSpy).not.toHaveBeenCalled();
    TestBed.resetTestingModule();

    focusPurpose = null;
    setup();
    saveDraft('n', { content: 'b', base: 'a', at: 1 });
    goIdle();
    await (service as any)._checkIdle();
    expect(syncSpy).not.toHaveBeenCalled();

    clearDraft('n');
    goIdle();
    await (service as any)._checkIdle();
    expect(syncSpy).toHaveBeenCalled();
  });
});
