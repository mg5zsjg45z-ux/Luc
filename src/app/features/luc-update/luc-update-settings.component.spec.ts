import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { LucUpdateSettingsComponent } from './luc-update-settings.component';
import { LucWebUpdateService } from './luc-web-update.service';

describe('LucUpdateSettingsComponent', () => {
  const setEa = (ea: unknown): void => {
    (window as unknown as { ea: unknown }).ea = ea;
  };

  let webUpdate: {
    isSupported: boolean;
    check: jasmine.Spy;
    applyAndReload: jasmine.Spy;
  };

  const create = (): LucUpdateSettingsComponent => {
    webUpdate = {
      isSupported: false,
      check: jasmine.createSpy('check').and.resolveTo(false),
      applyAndReload: jasmine.createSpy('applyAndReload').and.resolveTo(undefined),
    };
    TestBed.configureTestingModule({
      imports: [LucUpdateSettingsComponent],
      providers: [provideTranslateService(), { provide: LucWebUpdateService, useValue: webUpdate }],
    });
    return TestBed.createComponent(LucUpdateSettingsComponent).componentInstance;
  };

  it('shows "available" when a newer build exists', async () => {
    setEa({ lucUpdateCheck: () => Promise.resolve({ state: 'available', build: 9 }) });
    const cmp = create();
    await cmp.check();
    expect(cmp.state()).toBe('available');
  });

  it('shows "uptodate" when already on the latest build', async () => {
    setEa({ lucUpdateCheck: () => Promise.resolve({ state: 'uptodate' }) });
    const cmp = create();
    await cmp.check();
    expect(cmp.state()).toBe('uptodate');
  });

  it('reports an error when the check throws', async () => {
    setEa({ lucUpdateCheck: () => Promise.reject(new Error('x')) });
    const cmp = create();
    await cmp.check();
    expect(cmp.state()).toBe('error');
  });

  it('reports an error when the install fails', async () => {
    setEa({ lucUpdateInstall: () => Promise.resolve(false) });
    const cmp = create();
    await cmp.install();
    expect(cmp.state()).toBe('error');
  });

  it('shows "ready" (and allows retry) when the close was cancelled after install', async () => {
    setEa({ lucUpdateInstall: () => Promise.resolve(true) });
    const cmp = create();
    await cmp.install();
    expect(cmp.state()).toBe('ready');
  });

  it('is unsupported outside Electron', async () => {
    setEa(undefined);
    const cmp = create();
    await cmp.check();
    expect(cmp.state()).toBe('unsupported');
  });

  it('on the web, shows "available" when a new deploy was found', async () => {
    setEa(undefined);
    const cmp = create();
    webUpdate.isSupported = true;
    webUpdate.check.and.resolveTo(true);
    await cmp.check();
    expect(cmp.state()).toBe('available');
  });

  it('on the web, shows "uptodate" when there is no new deploy', async () => {
    setEa(undefined);
    const cmp = create();
    webUpdate.isSupported = true;
    await cmp.check();
    expect(cmp.state()).toBe('uptodate');
  });

  it('on the web, reports an error when the check fails', async () => {
    setEa(undefined);
    const cmp = create();
    webUpdate.isSupported = true;
    webUpdate.check.and.rejectWith(new Error('x'));
    await cmp.check();
    expect(cmp.state()).toBe('error');
  });

  it('on the web, install applies the update and reloads', async () => {
    setEa(undefined);
    const cmp = create();
    await cmp.install();
    expect(webUpdate.applyAndReload).toHaveBeenCalled();
  });
});
