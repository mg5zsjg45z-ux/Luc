import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { AppLockOverlayComponent } from './app-lock-overlay.component';
import { APP_LOCK_STORAGE_KEY, AppLockService } from './app-lock.service';
import { LucClosePromptService } from './luc-close-prompt.service';
import { WebAutoWipeService } from './web-auto-wipe.service';

describe('AppLockOverlayComponent', () => {
  let fixture: ComponentFixture<AppLockOverlayComponent>;
  let lock: AppLockService;
  let reached: jasmine.Spy;

  beforeEach(async () => {
    localStorage.removeItem(APP_LOCK_STORAGE_KEY);
    TestBed.configureTestingModule({
      imports: [AppLockOverlayComponent],
      providers: [
        provideTranslateService(),
        { provide: LucClosePromptService, useValue: { init: (): void => undefined } },
        { provide: WebAutoWipeService, useValue: { init: (): void => undefined } },
      ],
    });
    lock = TestBed.inject(AppLockService);
    await lock.setPin('1234', 5);
    fixture = TestBed.createComponent(AppLockOverlayComponent);
    document.body.appendChild(fixture.nativeElement);
    fixture.detectChanges();
    reached = jasmine.createSpy('shortcut');
    document.addEventListener('keydown', reached);
  });

  afterEach(() => {
    document.removeEventListener('keydown', reached);
    fixture.destroy();
    localStorage.removeItem(APP_LOCK_STORAGE_KEY);
  });

  const press = (target: EventTarget): void => {
    target.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
  };

  it('while locked, no key reaches the app behind it', async () => {
    press(document.body);
    expect(reached).toHaveBeenCalledTimes(1);

    lock.lock();
    fixture.detectChanges();
    const dialog = (fixture.nativeElement as HTMLElement).querySelector('dialog')!;
    expect(dialog.matches(':modal')).toBe(true);
    press(document.body);
    press(dialog.querySelector('input')!);
    expect(reached).toHaveBeenCalledTimes(1);

    // Closing it another way opens it again.
    dialog.close();
    await new Promise((r) => setTimeout(r));
    expect(dialog.open).toBe(true);

    await lock.unlock('1234');
    fixture.detectChanges();
    press(document.body);
    expect(reached).toHaveBeenCalledTimes(2);
  });
});
