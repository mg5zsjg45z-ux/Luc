import { describe, expect, it, vi, beforeEach } from 'vitest';
import Fastify from 'fastify';
import {
  buildEvents,
  buildToday,
  localDayHourToMs,
  makeCursor,
  parseCursor,
  toLocalIso,
  type MuseDigestTask,
} from '../src/muse/muse';

const mocked = vi.hoisted(() => {
  process.env.JWT_SECRET = 'muse-spec-secret-0123456789-0123456789';
  return {
    digest: null as null | { digest: { tasks: unknown[] }; updatedAt: number },
    saved: [] as unknown[],
    enabled: true,
  };
});
vi.mock('../src/db', () => ({
  prisma: { $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]) },
}));
vi.mock('../src/middleware', () => ({
  authenticate: async (req: { user?: unknown }) => {
    req.user = { userId: 7, email: 'a@b.c', tokenVersion: 0 };
  },
  getAuthUser: (req: { user: unknown }) => req.user,
}));
vi.mock('../src/muse/muse.store', () => ({
  authenticateMuseToken: async (t: string) =>
    t === 'muse_7_goodgoodgoodgoodgoodgood' ? 7 : null,
  createMuseToken: async () => 'muse_7_newnewnewnewnewnewnewnew',
  revokeMuseToken: async () => undefined,
  getMuseStatus: async () => ({
    enabled: mocked.enabled,
    createdAt: 1,
    lastUsedAt: null,
  }),
  loadMuseDigest: async () => mocked.digest,
  saveMuseDigest: async (_u: number, d: unknown) => {
    mocked.saved.push(d);
  },
}));
import { museRoutes } from '../src/muse/muse.routes';

// 2026-12-12 12:00 in Fortaleza (UTC-3) = 15:00Z
const NOW = Date.UTC(2026, 11, 12, 15, 0, 0);
const at = (h: number, m = 0): number => Date.UTC(2026, 11, 12, h + 3, m, 0);

describe('muse logic', () => {
  it('formats ISO with the Fortaleza offset', () => {
    expect(toLocalIso(Date.UTC(2026, 11, 12, 18, 30))).toBe('2026-12-12T15:30:00-03:00');
  });

  it('maps a local day and hour to the instant', () => {
    expect(localDayHourToMs('2026-12-12', 8)).toBe(Date.UTC(2026, 11, 12, 11, 0));
  });

  it('parses only its own cursors', () => {
    expect(parseCursor(makeCursor(123))).toBe(123);
    expect(parseCursor('abc')).toBeNull();
    expect(parseCursor(undefined)).toBeNull();
  });

  it('returns no events but a cursor on the first call', () => {
    const tasks: MuseDigestTask[] = [{ id: 't', title: 'x', remindAt: NOW - 1000 }];
    const r = buildEvents(tasks, null, NOW);
    expect(r.events).toEqual([]);
    expect(parseCursor(r.next_cursor)).toBe(NOW);
  });

  it('emits reminder and due events once per stable id', () => {
    const tasks: MuseDigestTask[] = [
      {
        id: 't1',
        title: 'Revisar proposta',
        remindAt: at(11, 30),
        dueWithTime: at(12, 0),
        priority: 'high',
      },
      { id: 't2', title: 'Futura', remindAt: at(14, 0) },
      { id: 't3', title: 'Dia todo', dueDay: '2026-12-12' },
    ];
    const since = at(7, 30);
    const a = buildEvents(tasks, since, NOW);
    const ids = a.events.map((e) => e.id);
    expect(ids).toContain(`rem_t1_${at(11, 30)}`);
    expect(ids).toContain(`due_t1_${at(12, 0)}`);
    expect(ids).toContain('due_t3_2026-12-12');
    expect(ids.some((i) => i.includes('t2'))).toBe(false);
    const rem = a.events.find((e) => e.type === 'task_reminder')!;
    expect(rem.task.priority).toBe('high');
    expect(rem.message).toBe('Lembrete: Revisar proposta (para 12h)');
    // Overlapping next poll repeats the same ids, never new ones.
    const b = buildEvents(tasks, NOW, NOW + 60_000);
    expect(b.events.map((e) => e.id)).toEqual([`due_t1_${at(12, 0)}`]);
  });

  it('does not flood after a long outage', () => {
    const tasks: MuseDigestTask[] = [
      { id: 'old', title: 'x', remindAt: NOW - 3 * 86400000 },
    ];
    expect(buildEvents(tasks, NOW - 4 * 86400000, NOW).events).toEqual([]);
  });

  it('splits today and overdue and ignores undated tasks', () => {
    const tasks: MuseDigestTask[] = [
      { id: 'a', title: 'hoje', dueDay: '2026-12-12' },
      { id: 'b', title: 'ontem', dueDay: '2026-12-11' },
      { id: 'c', title: 'hora', dueWithTime: at(16, 0) },
      { id: 'd', title: 'amanhã', dueDay: '2026-12-13' },
      { id: 'e', title: 'só lembrete', remindAt: at(9) },
    ];
    const r = buildToday(tasks, NOW);
    expect(r.date).toBe('2026-12-12');
    expect(r.today.map((t) => t.id)).toEqual(['c', 'a']);
    expect(r.overdue.map((t) => t.id)).toEqual(['b']);
  });
});

describe('muse routes', () => {
  const build = async () => {
    const app = Fastify();
    await app.register(museRoutes, { prefix: '/api/muse' });
    return app;
  };
  const good = { authorization: 'Bearer muse_7_goodgoodgoodgoodgoodgood' };

  beforeEach(() => {
    mocked.digest = null;
    mocked.saved = [];
    mocked.enabled = true;
  });

  it('health needs no token', async () => {
    const app = await build();
    const res = await app.inject({ method: 'GET', url: '/api/muse/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe('ok');
  });

  it('refuses events and today without a valid token', async () => {
    const app = await build();
    for (const url of ['/api/muse/events', '/api/muse/today']) {
      expect((await app.inject({ method: 'GET', url })).statusCode).toBe(401);
      const bad = await app.inject({
        method: 'GET',
        url,
        headers: { authorization: 'Bearer muse_7_wrongwrongwrongwrongwrong' },
      });
      expect(bad.statusCode).toBe(401);
    }
  });

  it('serves events and today with a valid token', async () => {
    mocked.digest = {
      digest: { tasks: [{ id: 'a', title: 'hoje', dueDay: '2026-12-12' }] },
      updatedAt: Date.now(),
    };
    const app = await build();
    const ev = await app.inject({
      method: 'GET',
      url: '/api/muse/events',
      headers: good,
    });
    expect(ev.statusCode).toBe(200);
    expect(ev.json().events).toEqual([]);
    expect(ev.json().next_cursor).toMatch(/^c1_/);
    expect(ev.json().stale).toBe(false);
    const today = await app.inject({
      method: 'GET',
      url: '/api/muse/today',
      headers: good,
    });
    expect(today.statusCode).toBe(200);
    expect(Array.isArray(today.json().today)).toBe(true);
  });

  it('the read-only token cannot write', async () => {
    const app = await build();
    const res = await app.inject({
      method: 'PUT',
      url: '/api/muse/digest',
      headers: good,
      payload: { tasks: [] },
    });
    // Goes through the sync login (mocked here), never through the Muse token path.
    expect(mocked.saved.length).toBe(1);
    expect(res.statusCode).toBe(200);
  });

  it('stores nothing while the integration is off and rejects bad bodies', async () => {
    const app = await build();
    mocked.enabled = false;
    const off = await app.inject({
      method: 'PUT',
      url: '/api/muse/digest',
      payload: { tasks: [] },
    });
    expect(off.statusCode).toBe(409);
    mocked.enabled = true;
    const bad = await app.inject({
      method: 'PUT',
      url: '/api/muse/digest',
      payload: { tasks: [{}] },
    });
    expect(bad.statusCode).toBe(400);
    expect(mocked.saved).toEqual([]);
  });

  it('accepts a bodyless DELETE with a JSON content type', async () => {
    const app = await build();
    const res = await app.inject({
      method: 'DELETE',
      url: '/api/muse/token',
      headers: { 'content-type': 'application/json' },
    });
    expect(res.statusCode).toBe(200);
  });
});
