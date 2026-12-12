import { TestBed } from '@angular/core/testing';
import { hashPin } from '../app-lock/app-lock.service';
import {
  FINANCE_PIN_FAILS_KEY,
  FINANCE_PIN_KEY,
  FinanceLockService,
  lockoutMs,
} from './finance-lock.service';

describe('FinanceLockService', () => {
  const create = (): FinanceLockService => {
    TestBed.resetTestingModule();
    return TestBed.inject(FinanceLockService);
  };

  beforeEach(() => {
    localStorage.removeItem(FINANCE_PIN_KEY);
    localStorage.removeItem(FINANCE_PIN_FAILS_KEY);
  });

  afterEach(() => {
    localStorage.removeItem(FINANCE_PIN_KEY);
    localStorage.removeItem(FINANCE_PIN_FAILS_KEY);
  });

  describe('lockoutMs', () => {
    it('não trava nas 3 primeiras tentativas e cresce depois, com teto de 15 min', () => {
      expect(lockoutMs(0)).toBe(0);
      expect(lockoutMs(2)).toBe(0);
      expect(lockoutMs(3)).toBe(5_000);
      expect(lockoutMs(4)).toBe(10_000);
      expect(lockoutMs(5)).toBe(20_000);
      expect(lockoutMs(50)).toBe(15 * 60_000);
    });
  });

  it('sem PIN a aba abre livre e unlock devolve true', async () => {
    const s = create();
    expect(s.hasPin()).toBe(false);
    expect(s.isUnlocked()).toBe(true);
    expect(await s.unlock('qualquer')).toBe(true);
    s.lock();
    expect(s.isUnlocked()).toBe(true);
  });

  it('define PIN, trava, destrava com o certo e recusa o errado', async () => {
    const s = create();
    await s.setPin('1234');
    expect(s.hasPin()).toBe(true);
    expect(s.isUnlocked()).toBe(true);
    expect(
      JSON.parse(localStorage.getItem(FINANCE_PIN_KEY) as string).iter,
    ).toBeGreaterThan(0);
    expect(localStorage.getItem(FINANCE_PIN_KEY)).not.toContain('1234');

    s.lock();
    expect(s.isUnlocked()).toBe(false);
    expect(await s.unlock('0000')).toBe(false);
    expect(s.isUnlocked()).toBe(false);
    expect(await s.unlock('1234')).toBe(true);
    expect(s.isUnlocked()).toBe(true);
  });

  it('trava por tempo depois de 3 erros seguidos, mesmo com o PIN certo', async () => {
    const s = create();
    await s.setPin('1234');
    s.lock();
    for (let i = 0; i < 3; i++) expect(await s.unlock('x')).toBe(false);
    expect(s.waitSeconds()).toBeGreaterThan(0);
    expect(await s.unlock('1234')).toBe(false);
  });

  it('persiste o PIN para uma nova instância', async () => {
    await create().setPin('4321');
    const again = create();
    expect(again.hasPin()).toBe(true);
    expect(again.isUnlocked()).toBe(false);
    expect(await again.unlock('4321')).toBe(true);
  });

  it('PIN antigo (SHA-256 simples) ainda funciona e é regravado em PBKDF2', async () => {
    const salt = 'abcd';
    localStorage.setItem(
      FINANCE_PIN_KEY,
      JSON.stringify({ salt, hash: await hashPin('9999', salt) }),
    );
    const s = create();
    expect(await s.unlock('0000')).toBe(false);
    localStorage.removeItem(FINANCE_PIN_FAILS_KEY);
    expect(await s.unlock('9999')).toBe(true);
    const stored = JSON.parse(localStorage.getItem(FINANCE_PIN_KEY) as string);
    expect(stored.iter).toBeGreaterThan(0);
    expect(await create().unlock('9999')).toBe(true);
  });

  it('removePin libera a aba e apaga o PIN', async () => {
    const s = create();
    await s.setPin('1234');
    s.removePin();
    expect(s.hasPin()).toBe(false);
    expect(s.isUnlocked()).toBe(true);
    expect(localStorage.getItem(FINANCE_PIN_KEY)).toBeNull();
  });
});
