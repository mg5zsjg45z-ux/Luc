import { Injectable, signal } from '@angular/core';
import { hashPin } from '../app-lock/app-lock.service';

/**
 * PIN só da aba Finanças. Fica apenas neste PC (hash com sal no localStorage),
 * nunca sincroniza. A aba volta a travar sempre que você sai dela.
 *
 * IMPORTANTE: é um bloqueio de tela, não criptografia. Os dados financeiros
 * continuam legíveis no armazenamento do Luc e no backup (ver docs/finance/security-audit.md).
 *
 * Verificador: PBKDF2-SHA-256 (campo `iter`). PINs antigos (SHA-256 simples, sem
 * `iter`) ainda funcionam e são regravados em PBKDF2 no primeiro desbloqueio certo.
 * Tentativas erradas seguidas travam por tempo crescente.
 */
export const FINANCE_PIN_KEY = 'LUC_FINANCE_PIN';
export const FINANCE_PIN_FAILS_KEY = 'LUC_FINANCE_PIN_FAILS';
const PBKDF2_ITER = 210_000;
const FREE_TRIES = 3;
const MAX_LOCK_MS = 15 * 60_000;

interface PinCfg {
  salt: string;
  hash: string;
  iter?: number;
}
interface Fails {
  count: number;
  until: number;
}

const toHex = (buf: ArrayBuffer): string =>
  Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

const pbkdf2 = async (pin: string, salt: string, iter: number): Promise<string> => {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(pin),
    'PBKDF2',
    false,
    ['deriveBits'],
  );
  return toHex(
    await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        hash: 'SHA-256',
        salt: new TextEncoder().encode(salt),
        iterations: iter,
      },
      key,
      256,
    ),
  );
};

/** Tempo de bloqueio após `count` erros seguidos (0 até 3 erros). */
export const lockoutMs = (count: number): number =>
  count < FREE_TRIES ? 0 : Math.min(MAX_LOCK_MS, Math.pow(2, count - FREE_TRIES) * 5_000);

const read = (): PinCfg | null => {
  try {
    const raw = localStorage.getItem(FINANCE_PIN_KEY);
    const cfg = raw ? (JSON.parse(raw) as Partial<PinCfg>) : null;
    return cfg && typeof cfg.salt === 'string' && typeof cfg.hash === 'string'
      ? {
          salt: cfg.salt,
          hash: cfg.hash,
          ...(typeof cfg.iter === 'number' ? { iter: cfg.iter } : {}),
        }
      : null;
  } catch {
    return null;
  }
};

const readFails = (): Fails => {
  try {
    const f = JSON.parse(localStorage.getItem(FINANCE_PIN_FAILS_KEY) ?? '') as Fails;
    return { count: Number(f.count) || 0, until: Number(f.until) || 0 };
  } catch {
    return { count: 0, until: 0 };
  }
};

@Injectable({ providedIn: 'root' })
export class FinanceLockService {
  private _cfg = read();
  readonly hasPin = signal(!!this._cfg);
  readonly isUnlocked = signal(!this._cfg);

  /** Segundos que faltam para poder tentar de novo (0 = pode tentar). */
  waitSeconds(): number {
    return Math.max(0, Math.ceil((readFails().until - Date.now()) / 1000));
  }

  async unlock(pin: string): Promise<boolean> {
    if (!this._cfg) return true;
    if (this.waitSeconds() > 0) return false;
    const cfg = this._cfg;
    const ok = cfg.iter
      ? (await pbkdf2(pin, cfg.salt, cfg.iter)) === cfg.hash
      : (await hashPin(pin, cfg.salt)) === cfg.hash;
    if (ok) {
      localStorage.removeItem(FINANCE_PIN_FAILS_KEY);
      if (!cfg.iter) await this._store(pin);
      this.isUnlocked.set(true);
      return true;
    }
    const count = readFails().count + 1;
    localStorage.setItem(
      FINANCE_PIN_FAILS_KEY,
      JSON.stringify({ count, until: Date.now() + lockoutMs(count) }),
    );
    return false;
  }

  lock(): void {
    if (this._cfg) this.isUnlocked.set(false);
  }

  async setPin(pin: string): Promise<void> {
    await this._store(pin);
    localStorage.removeItem(FINANCE_PIN_FAILS_KEY);
    this.hasPin.set(true);
    this.isUnlocked.set(true);
  }

  removePin(): void {
    this._cfg = null;
    localStorage.removeItem(FINANCE_PIN_KEY);
    localStorage.removeItem(FINANCE_PIN_FAILS_KEY);
    this.hasPin.set(false);
    this.isUnlocked.set(true);
  }

  private async _store(pin: string): Promise<void> {
    const salt = toHex(crypto.getRandomValues(new Uint8Array(16)).buffer);
    this._cfg = { salt, hash: await pbkdf2(pin, salt, PBKDF2_ITER), iter: PBKDF2_ITER };
    localStorage.setItem(FINANCE_PIN_KEY, JSON.stringify(this._cfg));
  }
}
