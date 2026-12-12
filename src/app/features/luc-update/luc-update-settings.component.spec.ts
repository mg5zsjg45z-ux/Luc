import { TestBed } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import { LucUpdateSettingsComponent } from './luc-update-settings.component';

describe('LucUpdateSettingsComponent', () => {
  const setEa = (ea: unknown): void => {
    (window as unknown as { ea: unknown }).ea = ea;
  };

  const create = (): LucUpdateSettingsComponent => {
    TestBed.configureTestingModule({
      imports: [LucUpdateSettingsComponent, TranslateModule.forRoot()],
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
});
