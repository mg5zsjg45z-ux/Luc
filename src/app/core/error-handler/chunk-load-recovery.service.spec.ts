import { TestBed } from '@angular/core/testing';
import { TranslateService } from '@ngx-translate/core';
import { LucWebUpdateService } from '../update-check/luc-web-update.service';
import { ChunkLoadRecoveryService } from './chunk-load-recovery.service';
import { GlobalErrorHandler } from './global-error-handler.class';

describe('ChunkLoadRecoveryService', () => {
  const KEY = 'LUC_CHUNK_ERROR_RELOAD_TS';
  let service: ChunkLoadRecoveryService;
  let webUpdate: {
    isSupported: boolean;
    check: jasmine.Spy;
    applyAndReload: jasmine.Spy;
  };
  let confirmSpy: jasmine.Spy;
  let reloadSpy: jasmine.Spy;

  const flush = (): Promise<void> => new Promise((r) => setTimeout(r));

  beforeEach(() => {
    sessionStorage.removeItem(KEY);
    webUpdate = {
      isSupported: true,
      check: jasmine.createSpy('check').and.resolveTo(true),
      applyAndReload: jasmine.createSpy('applyAndReload').and.resolveTo(),
    };
    TestBed.configureTestingModule({
      providers: [
        GlobalErrorHandler,
        { provide: LucWebUpdateService, useValue: webUpdate },
        { provide: TranslateService, useValue: { instant: (k: string) => k } },
      ],
    });
    service = TestBed.inject(ChunkLoadRecoveryService);
    reloadSpy = spyOn(service, '_reloadPage');
    confirmSpy = jasmine.isSpy(window.confirm)
      ? (window.confirm as jasmine.Spy)
      : spyOn(window, 'confirm');
    confirmSpy.calls.reset();
    confirmSpy.and.returnValue(true);
  });

  afterEach(() => sessionStorage.removeItem(KEY));

  it('should fetch the new version before reloading', async () => {
    expect(service.offerReload()).toBe(true);
    await flush();
    expect(webUpdate.check).toHaveBeenCalledBefore(webUpdate.applyAndReload);
    expect(reloadSpy).not.toHaveBeenCalled();
  });

  it('should still reload when the update check fails', async () => {
    webUpdate.check.and.rejectWith(new Error('timeout'));
    service.offerReload();
    await flush();
    expect(reloadSpy).toHaveBeenCalledTimes(1);
  });

  it('should ask only once and stay on the page when declined', async () => {
    confirmSpy.and.returnValue(false);
    expect(service.offerReload()).toBe(true);
    expect(service.offerReload()).toBe(true);
    await flush();
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(webUpdate.applyAndReload).not.toHaveBeenCalled();
    expect(reloadSpy).not.toHaveBeenCalled();
  });

  it('should not loop: a failure right after a reload is a real error', () => {
    sessionStorage.setItem(KEY, String(Date.now()));
    expect(service.offerReload()).toBe(false);
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it('should replace the crash dialog for a failed @defer block', async () => {
    const handler = TestBed.inject(GlobalErrorHandler);
    await expectAsync(handler.handleError(new Error('NG0750'))).toBeResolved();
    expect(confirmSpy).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.global-error-alert')).toBeNull();
  });
});
