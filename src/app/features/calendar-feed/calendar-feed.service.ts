import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Store } from '@ngrx/store';
import {
  auditTime,
  debounceTime,
  distinctUntilChanged,
  filter,
  firstValueFrom,
  fromEvent,
  map,
} from 'rxjs';
import { selectAllTasksInActiveProjects } from '../tasks/store/task.selectors';
import { buildCalendarIcs } from './calendar-feed.util';

export const CALENDAR_FEED_CODE_KEY = 'LUC_CAL_FEED_CODE';
export const CALENDAR_FEED_BASE_URL = 'https://sync.lucsync.org/cal';

const toHex = (buf: ArrayBuffer): string =>
  Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

export const feedUrlForCode = async (code: string): Promise<string> => {
  const hash = toHex(
    await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code)),
  );
  return `${CALENDAR_FEED_BASE_URL}/${hash.slice(0, 32)}.ics`;
};

const readCode = (): string => {
  try {
    return localStorage.getItem(CALENDAR_FEED_CODE_KEY) || '';
  } catch {
    return '';
  }
};

/**
 * Luc: publica as tarefas com dia/hora num feed .ics (no servidor do Luc) para o
 * Calendario do iPhone assinar. So envia se o codigo do calendario foi digitado.
 */
@Injectable({ providedIn: 'root' })
export class CalendarFeedService {
  private _store = inject(Store);
  private _destroyRef = inject(DestroyRef);
  readonly code = signal(readCode());
  readonly lastStatus = signal('');
  private _lastSent = '';
  /** O último envio falhou por rede/servidor: tentar de novo quando a conexão voltar. */
  private _hasUnsent = false;

  constructor() {
    this._store
      .select(selectAllTasksInActiveProjects)
      .pipe(
        auditTime(5000),
        // Sem código não há envio: nem vale montar o calendário a cada mudança.
        filter(() => !!this.code()),
        map((tasks) => buildCalendarIcs(tasks, 0).replace(/DTSTAMP:[^\r\n]*\r\n/g, '')),
        distinctUntilChanged(),
        debounceTime(10000),
      )
      .subscribe(() => {
        void this.publishNow();
      });
    // Sem editar de novo: ao voltar a rede, reenvia o que ficou pendente. Ouvinte
    // removido junto com o serviço (senão cada instância criada deixa um ouvinte
    // vivo e a reconexão dispara vários envios).
    fromEvent(window, 'online')
      .pipe(takeUntilDestroyed(this._destroyRef))
      .subscribe(() => {
        if (this._hasUnsent && this.code()) {
          void this.publishNow();
        }
      });
  }

  setCode(code: string): void {
    const clean = code.trim().toLowerCase();
    try {
      if (clean) {
        localStorage.setItem(CALENDAR_FEED_CODE_KEY, clean);
      } else {
        localStorage.removeItem(CALENDAR_FEED_CODE_KEY);
      }
    } catch {
      // sem armazenamento: o codigo vale so ate fechar o app
    }
    this.code.set(clean);
    this._lastSent = '';
    this._hasUnsent = false;
  }

  async publishNow(): Promise<boolean> {
    const code = this.code();
    if (!code) {
      return false;
    }
    try {
      const tasks = await firstValueFrom(
        this._store.select(selectAllTasksInActiveProjects),
      );
      const ics = buildCalendarIcs(tasks);
      const res = await fetch(`${CALENDAR_FEED_BASE_URL}/enviar`, {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${code}`,
          // eslint-disable-next-line @typescript-eslint/naming-convention
          'Content-Type': 'text/calendar',
        },
        body: ics,
      });
      this.lastStatus.set(
        res.ok
          ? `Enviado às ${new Date().toLocaleTimeString('pt-BR')}`
          : res.status === 401
            ? 'Código errado'
            : `Erro ${res.status}`,
      );
      // Código errado (401) não melhora sozinho; o resto vale tentar de novo.
      this._hasUnsent = !res.ok && res.status !== 401;
      return res.ok;
    } catch {
      this._hasUnsent = true;
      this.lastStatus.set('Sem conexão com o servidor');
      return false;
    }
  }
}
