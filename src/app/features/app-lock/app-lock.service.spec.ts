import { TestBed } from '@angular/core/testing';
import { APP_LOCK_STORAGE_KEY, AppLockService } from './app-lock.service';

describe('AppLockService', () => {
  beforeEach(() => {
    localStorage.removeItem(APP_LOCK_STORAGE_KEY);
  });
  afterEach(() => {
    localStorage.removeItem(APP_LOCK_STORAGE_KEY);
  });

  it('starts unlocked and disabled without a PIN', () => {
    const service = TestBed.inject(AppLockService);
    expect(service.isEnabled()).toBe(false);
    expect(service.isLocked()).toBe(false);
  });

  it('stores only a hash and unlocks with the right PIN', async () => {
    const service = TestBed.inject(AppLockService);
    await service.setPin('1234', 5);
    const raw = localStorage.getItem(APP_LOCK_STORAGE_KEY) as string;
    expect(raw).not.toContain('1234');
    service.lock();
    expect(service.isLocked()).toBe(true);
    expect(await service.unlock('9999')).toBe(false);
    expect(service.isLocked()).toBe(true);
    expect(await service.unlock('1234')).toBe(true);
    expect(service.isLocked()).toBe(false);
  });

  it('removes the PIN only with the current PIN', async () => {
    const service = TestBed.inject(AppLockService);
    await service.setPin('1234', 5);
    expect(await service.removePin('0000')).toBe(false);
    expect(service.isEnabled()).toBe(true);
    expect(await service.removePin('1234')).toBe(true);
    expect(service.isEnabled()).toBe(false);
    expect(localStorage.getItem(APP_LOCK_STORAGE_KEY)).toBeNull();
  });

  it('locks on the first touch after a long sleep', async () => {
    const service = TestBed.inject(AppLockService);
    await service.setPin('1234', 5);
    service.init();
    window.dispatchEvent(new KeyboardEvent('keydown'));
    expect(service.isLocked()).toBe(false);
    const hourMs = 3600000;
    const later = Date.now() + hourMs;
    spyOn(Date, 'now').and.returnValue(later);
    window.dispatchEvent(new KeyboardEvent('keydown'));
    expect(service.isLocked()).toBe(true);
  });
});
