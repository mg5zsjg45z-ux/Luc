import { TestBed } from '@angular/core/testing';
import { provideMockStore } from '@ngrx/store/testing';
import { selectAllTasksInActiveProjects } from '../tasks/store/task.selectors';
import {
  CALENDAR_FEED_BASE_URL,
  CALENDAR_FEED_CODE_KEY,
  CalendarFeedService,
  feedUrlForCode,
} from './calendar-feed.service';

describe('CalendarFeedService', () => {
  let fetchSpy: jasmine.Spy;

  const create = (): CalendarFeedService => {
    TestBed.configureTestingModule({
      providers: [
        provideMockStore({
          selectors: [{ selector: selectAllTasksInActiveProjects, value: [] }],
        }),
      ],
    });
    return TestBed.inject(CalendarFeedService);
  };

  beforeEach(() => {
    localStorage.removeItem(CALENDAR_FEED_CODE_KEY);
    fetchSpy = spyOn(window, 'fetch').and.resolveTo(new Response('', { status: 200 }));
  });

  afterEach(() => localStorage.removeItem(CALENDAR_FEED_CODE_KEY));

  it('o endereço do feed é estável, só com letras e números e não mostra o código', async () => {
    const url = await feedUrlForCode('meu-codigo');
    expect(url).toMatch(new RegExp(`^${CALENDAR_FEED_BASE_URL}/[0-9a-f]{32}\\.ics$`));
    expect(url).not.toContain('meu-codigo');
    expect(await feedUrlForCode('meu-codigo')).toBe(url);
    expect(await feedUrlForCode('outro')).not.toBe(url);
  });

  it('sem código não envia nada', async () => {
    const svc = create();
    expect(await svc.publishNow()).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('setCode limpa e guarda o código em minúsculas, e vazio apaga', () => {
    const svc = create();
    svc.setCode('  ABC123 ');
    expect(svc.code()).toBe('abc123');
    expect(localStorage.getItem(CALENDAR_FEED_CODE_KEY)).toBe('abc123');
    svc.setCode('');
    expect(svc.code()).toBe('');
    expect(localStorage.getItem(CALENDAR_FEED_CODE_KEY)).toBeNull();
  });

  it('com código envia o calendário com o código como credencial', async () => {
    const svc = create();
    svc.setCode('abc');
    expect(await svc.publishNow()).toBe(true);
    const [url, init] = fetchSpy.calls.mostRecent().args;
    expect(url).toBe(`${CALENDAR_FEED_BASE_URL}/enviar`);
    expect(init.method).toBe('PUT');
    expect(init.headers['Authorization']).toBe('Bearer abc');
    expect(init.body).toContain('BEGIN:VCALENDAR');
    expect(svc.lastStatus()).toContain('Enviado');
  });

  it('mostra mensagens claras para código errado, erro do servidor e falta de conexão', async () => {
    const svc = create();
    svc.setCode('abc');
    fetchSpy.and.resolveTo(new Response('', { status: 401 }));
    expect(await svc.publishNow()).toBe(false);
    expect(svc.lastStatus()).toBe('Código errado');
    fetchSpy.and.resolveTo(new Response('', { status: 500 }));
    await svc.publishNow();
    expect(svc.lastStatus()).toBe('Erro 500');
    fetchSpy.and.rejectWith(new TypeError('offline'));
    expect(await svc.publishNow()).toBe(false);
    expect(svc.lastStatus()).toBe('Sem conexão com o servidor');
  });

  it('reenvia sozinho quando a conexão volta, sem nova edição', async () => {
    const svc = create();
    svc.setCode('abc');
    fetchSpy.and.rejectWith(new TypeError('offline'));
    expect(await svc.publishNow()).toBe(false);
    fetchSpy.calls.reset();
    fetchSpy.and.resolveTo(new Response('', { status: 200 }));

    window.dispatchEvent(new Event('online'));
    await new Promise((r) => setTimeout(r, 0));

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(svc.lastStatus()).toContain('Enviado');
    // já enviado: outro "online" não reenvia
    window.dispatchEvent(new Event('online'));
    await new Promise((r) => setTimeout(r, 0));
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
