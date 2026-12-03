import { Injectable, signal } from '@angular/core';
import { hashPin } from '../app-lock/app-lock.service';

/**
 * PIN só da aba Finanças. Igual ao bloqueio do app: fica apenas neste PC
 * (hash com sal no localStorage), nunca sincroniza. A aba volta a travar
 * sempre que você sai dela.
 */
export const FINANCE_PIN_KEY = 'LUC_FINANCE_PIN';

interface PinCfg {
  salt: string;
  hash: string;
}

const read = (): PinCfg | null => {
  try {
    const raw = localStorage.getItem(FINANCE_PIN_KEY);
    const cfg = raw ? (JSON.parse(raw) as Partial<PinCfg>) : null;
    return cfg && typeof cfg.salt === 'string' && typeof cfg.hash === 'string'
      ? { salt: cfg.salt, hash: cfg.hash }
      : null;
  } catch {
    return null;
  }
};

@Injectable({ providedIn: 'root' })
export class FinanceLockService {
  private _cfg = read();
  readonly hasPin = signal(!!this._cfg);
  readonly isUnlocked = signal(!this._cfg);

  async unlock(pin: string): Promise<boolean> {
    if (!this._cfg) return true;
    const ok = (await hashPin(pin, this._cfg.salt)) === this._cfg.hash;
    if (ok) this.isUnlocked.set(true);
    return ok;
  }

  lock(): void {
    if (this._cfg) this.isUnlocked.set(false);
  }

  async setPin(pin: string): Promise<void> {
    const salt = Array.from(crypto.getRandomValues(new Uint8Array(16)))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    this._cfg = { salt, hash: await hashPin(pin, salt) };
    localStorage.setItem(FINANCE_PIN_KEY, JSON.stringify(this._cfg));
    this.hasPin.set(true);
    this.isUnlocked.set(true);
  }

  removePin(): void {
    this._cfg = null;
    localStorage.removeItem(FINANCE_PIN_KEY);
    this.hasPin.set(false);
    this.isUnlocked.set(true);
  }
}
