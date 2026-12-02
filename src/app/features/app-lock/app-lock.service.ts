import { DestroyRef, inject, Injectable, signal } from '@angular/core';

/**
 * Luc: optional PIN lock for this device. The PIN never leaves the PC and is
 * not synced: only a salted SHA-256 hash is kept in localStorage, so the
 * "sign out and erase" action removes it too.
 */
export const APP_LOCK_STORAGE_KEY = 'LUC_APP_LOCK';
export const APP_LOCK_DEFAULT_IDLE_MINUTES = 10;
const ACTIVITY_EVENTS = ['mousedown', 'keydown', 'touchstart', 'wheel'] as const;

export interface AppLockCfg {
  salt: string;
  hash: string;
  idleMinutes: number;
}

const toHex = (buf: ArrayBuffer): string =>
  Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

export const hashPin = async (pin: string, salt: string): Promise<string> =>
  toHex(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${salt}:${pin}`)),
  );

const readCfg = (): AppLockCfg | null => {
  try {
    const raw = localStorage.getItem(APP_LOCK_STORAGE_KEY);
    if (!raw) {
      return null;
    }
    const cfg = JSON.parse(raw) as Partial<AppLockCfg>;
    return typeof cfg.salt === 'string' && typeof cfg.hash === 'string'
      ? {
          salt: cfg.salt,
          hash: cfg.hash,
          idleMinutes:
            typeof cfg.idleMinutes === 'number' && cfg.idleMinutes >= 0
              ? cfg.idleMinutes
              : APP_LOCK_DEFAULT_IDLE_MINUTES,
        }
      : null;
  } catch {
    return null;
  }
};

@Injectable({ providedIn: 'root' })
export class AppLockService {
  private _destroyRef = inject(DestroyRef);
  private _cfg = signal<AppLockCfg | null>(readCfg());
  private _lastActivity = Date.now();
  private _timer?: ReturnType<typeof setInterval>;
  private readonly _onActivity = (): void => {
    this._lastActivity = Date.now();
  };

  readonly isEnabled = signal(!!this._cfg());
  readonly isLocked = signal(!!this._cfg());
  readonly idleMinutes = signal(
    this._cfg()?.idleMinutes ?? APP_LOCK_DEFAULT_IDLE_MINUTES,
  );

  /** Starts the idle watcher. Called once by the overlay. */
  init(): void {
    if (this._timer) {
      return;
    }
    ACTIVITY_EVENTS.forEach((ev) =>
      window.addEventListener(ev, this._onActivity, { passive: true }),
    );
    this._timer = setInterval(() => this._checkIdle(), 30 * 1000);
    this._destroyRef.onDestroy(() => {
      clearInterval(this._timer);
      ACTIVITY_EVENTS.forEach((ev) => window.removeEventListener(ev, this._onActivity));
    });
  }

  async setPin(pin: string, idleMinutes: number): Promise<void> {
    const salt = toHex(crypto.getRandomValues(new Uint8Array(16)).buffer);
    const cfg: AppLockCfg = { salt, hash: await hashPin(pin, salt), idleMinutes };
    this._save(cfg);
  }

  setIdleMinutes(idleMinutes: number): void {
    const cfg = this._cfg();
    if (cfg) {
      this._save({ ...cfg, idleMinutes });
    }
  }

  async verify(pin: string): Promise<boolean> {
    const cfg = this._cfg();
    return !!cfg && (await hashPin(pin, cfg.salt)) === cfg.hash;
  }

  async unlock(pin: string): Promise<boolean> {
    const isOk = await this.verify(pin);
    if (isOk) {
      this._lastActivity = Date.now();
      this.isLocked.set(false);
    }
    return isOk;
  }

  async removePin(currentPin: string): Promise<boolean> {
    if (!(await this.verify(currentPin))) {
      return false;
    }
    localStorage.removeItem(APP_LOCK_STORAGE_KEY);
    this._cfg.set(null);
    this.isEnabled.set(false);
    this.isLocked.set(false);
    return true;
  }

  lock(): void {
    if (this._cfg()) {
      this.isLocked.set(true);
    }
  }

  private _checkIdle(): void {
    const minutes = this._cfg()?.idleMinutes ?? 0;
    if (minutes > 0 && Date.now() - this._lastActivity > minutes * 60 * 1000) {
      this.lock();
    }
  }

  private _save(cfg: AppLockCfg): void {
    localStorage.setItem(APP_LOCK_STORAGE_KEY, JSON.stringify(cfg));
    this._cfg.set(cfg);
    this.isEnabled.set(true);
    this.idleMinutes.set(cfg.idleMinutes);
  }
}
