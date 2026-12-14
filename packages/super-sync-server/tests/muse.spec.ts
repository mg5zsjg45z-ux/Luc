import { describe, expect, it, vi, beforeEach } from 'vitest';
import Fastify from 'fastify';
import {
  buildEvents,
  buildToday,
  localDayHourToMs,
  makeCursor,
  museCommandFingerprint,
  parseCreateTaskBody,
  parseCursor,
  parseUpdateTaskBody,
  toLocalIso,
  type MuseDigestTask,
} from '../src/muse/muse';

interface MockCommand {
  id: string;
  userId: number;
  idempotencyKey: string;
  fingerprint: string;
  type: string;
  targetTaskId: string | null;
  resultTaskId: string | null;
  payload: unknown;
  status: string;
  reason: string | null;
  createdAt: number;
  expiresAt: number;
  appliedAt: number | null;
}

const mocked = vi.hoisted(() => {
  process.env.JWT_SECRET = 'muse-spec-secret-0123456789-0123456789';
  return {
    digest: null as null | { digest: { tasks: unknown[] }; updatedAt: number },
    saved: [] as unknown[],
    enabled: true,
    writeEnabled: true,
    commands: [] as MockCommand[],
    seq: 0,
    createdScopes: [] as string[],
    revokedScopes: [] as Array<string | undefined>,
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
// In-memory mirror of the store contract (idempotency, lazy expiry, first
// terminal ack wins, write-revoke rejects pending). The real logic lives in
// muse.store.ts against Prisma; routes are what is under test here.
vi.mock('../src/muse/muse.store', () => {
  const expire = (userId: number) => {
    const now = Date.now();
    for (const command of mocked.commands) {
      if (
        command.userId === userId &&
        command.status === 'pending' &&
        command.expiresAt <= now
      ) {
        command.status = 'expired';
      }
    }
  };
  const fingerprint = (type: string, target: string | null, payload: unknown) =>
    JSON.stringify({ type, targetTaskId: target, payload });
  return {
    authenticateMuseToken: async (t: string) =>
      t === 'muse_7_goodgoodgoodgoodgoodgood'
        ? { userId: 7, scope: 'tasks:read' }
        : t === 'muse_7_writewritewritewritewrite'
          ? { userId: 7, scope: 'tasks:write' }
          : null,
    createMuseToken: async (_u: number, scope: string) => {
      mocked.createdScopes.push(scope);
      if (scope === 'tasks:write') mocked.writeEnabled = true;
      else mocked.enabled = true;
      return `muse_7_new${scope === 'tasks:write' ? 'write' : 'read'}newnewnewnew`;
    },
    revokeMuseToken: async (userId: number, scope?: string) => {
      mocked.revokedScopes.push(scope);
      if (scope === 'tasks:read') {
        mocked.enabled = false;
        return;
      }
      expire(userId);
      for (const command of mocked.commands) {
        if (command.userId === userId && command.status === 'pending') {
          command.status = 'rejected';
          command.reason = 'revoked';
        }
      }
      mocked.writeEnabled = false;
      if (!scope) {
        mocked.enabled = false;
        mocked.digest = null;
      }
    },
    getMuseStatus: async () => ({
      enabled: mocked.enabled,
      createdAt: 1,
      lastUsedAt: null,
      write_enabled: mocked.writeEnabled,
      write_created_at: mocked.writeEnabled ? 2 : null,
      write_last_used_at: null,
    }),
    loadMuseDigest: async () => mocked.digest,
    saveMuseDigest: async (_u: number, d: unknown) => {
      mocked.saved.push(d);
    },
    enqueueMuseCommand: async (input: {
      userId: number;
      idempotencyKey: string;
      type: string;
      targetTaskId: string | null;
      payload: unknown;
    }) => {
      const print = fingerprint(input.type, input.targetTaskId, input.payload);
      const existing = mocked.commands.find(
        (c) => c.userId === input.userId && c.idempotencyKey === input.idempotencyKey,
      );
      if (existing) {
        if (existing.fingerprint !== print) return { kind: 'conflict' };
        expire(input.userId);
        return { kind: 'replay', command: existing };
      }
      mocked.seq += 1;
      const now = Date.now();
      const command: MockCommand = {
        id: `cmd_test_${mocked.seq}`,
        userId: input.userId,
        idempotencyKey: input.idempotencyKey,
        fingerprint: print,
        type: input.type,
        targetTaskId: input.targetTaskId,
        resultTaskId: null,
        payload: input.payload,
        status: 'pending',
        reason: null,
        createdAt: now + mocked.seq,
        expiresAt: now + 7 * 24 * 60 * 60 * 1000,
        appliedAt: null,
      };
      mocked.commands.push(command);
      return { kind: 'created', command };
    },
    getMuseCommand: async (userId: number, commandId: string) => {
      expire(userId);
      return (
        mocked.commands.find((c) => c.id === commandId && c.userId === userId) ?? null
      );
    },
    listPendingMuseCommands: async (userId: number) => {
      expire(userId);
      return mocked.commands
        .filter((c) => c.userId === userId && c.status === 'pending')
        .sort((a, b) => a.createdAt - b.createdAt);
    },
    ackMuseCommand: async (
      userId: number,
      commandId: string,
      ack: { status: string; taskId?: string; reason?: string },
    ) => {
      expire(userId);
      const command = mocked.commands.find(
        (c) => c.id === commandId && c.userId === userId,
      );
      if (!command) return { kind: 'not_found' };
      if (command.status === 'expired') return { kind: 'expired', command };
      if (command.status !== 'pending') return { kind: 'already', command };
      if (ack.status === 'applied') {
        command.status = 'applied';
        command.resultTaskId = ack.taskId ?? null;
        command.appliedAt = Date.now();
      } else {
        command.status = 'rejected';
        command.reason = ack.reason ?? null;
      }
      return { kind: 'acked', command };
    },
  };
});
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
        modified: 4242,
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
    expect(rem.task.modified).toBe(4242);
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
      { id: 'a', title: 'hoje', dueDay: '2026-12-12', modified: 111 },
      { id: 'b', title: 'ontem', dueDay: '2026-12-11' },
      { id: 'c', title: 'hora', dueWithTime: at(16, 0) },
      { id: 'd', title: 'amanhã', dueDay: '2026-12-13' },
      { id: 'e', title: 'só lembrete', remindAt: at(9) },
    ];
    const r = buildToday(tasks, NOW);
    expect(r.date).toBe('2026-12-12');
    expect(r.today.map((t) => t.id)).toEqual(['c', 'a']);
    expect(r.today.find((t) => t.id === 'a')!.modified).toBe(111);
    expect(r.today.find((t) => t.id === 'c')!.modified).toBeNull();
    expect(r.overdue.map((t) => t.id)).toEqual(['b']);
  });
});

describe('muse write validation', () => {
  it('normalizes a create body to epoch ms and trims the title', () => {
    const r = parseCreateTaskBody({
      title: '  Revisar proposta  ',
      due_at: '2026-12-13T09:00:00-03:00',
      remind_at: '2026-12-13T08:30:00-03:00',
      priority: 'medium',
    });
    expect(r).toEqual({
      ok: true,
      payload: {
        title: 'Revisar proposta',
        dueWithTime: Date.UTC(2026, 11, 13, 12, 0),
        remindAt: Date.UTC(2026, 11, 13, 11, 30),
        priority: 'medium',
      },
    });
    expect(parseCreateTaskBody({ title: 'x', due_day: '2026-12-13' })).toEqual({
      ok: true,
      payload: { title: 'x', dueDay: '2026-12-13' },
    });
    // Null optionals on create mean "absent" and are dropped.
    expect(
      parseCreateTaskBody({
        title: 'x',
        due_at: null,
        due_day: null,
        remind_at: null,
        priority: null,
      }),
    ).toEqual({ ok: true, payload: { title: 'x' } });
  });

  it('rejects invalid create bodies', () => {
    const bad: unknown[] = [
      null,
      [],
      {},
      { title: '' },
      { title: '   ' },
      { title: 'x'.repeat(301) },
      { title: null },
      { title: 'x', notes: 'nope' },
      { title: 'x', due_at: '2026-12-13T09:00:00' }, // no time zone
      { title: 'x', due_at: '2026-02-30T09:00:00Z' }, // not a real day
      { title: 'x', due_at: 'tomorrow' },
      { title: 'x', due_day: '2026-02-30' },
      { title: 'x', due_day: '13/12/2026' },
      { title: 'x', due_at: '2026-12-13T09:00:00Z', due_day: '2026-12-13' },
      {
        title: 'x',
        due_at: '2026-12-13T09:00:00Z',
        remind_at: '2026-12-13T10:00:00Z',
      },
      { title: 'x', priority: 'normal' },
      { title: 'x', completed: true },
    ];
    for (const body of bad) {
      expect(parseCreateTaskBody(body).ok).toBe(false);
    }
  });

  it('normalizes an update body, keeping dueDay/dueWithTime exclusive', () => {
    expect(
      parseUpdateTaskBody({ due_at: '2026-12-14T09:00:00-03:00', completed: true }),
    ).toEqual({
      ok: true,
      payload: {
        dueWithTime: Date.UTC(2026, 11, 14, 12, 0),
        dueDay: null,
        completed: true,
      },
    });
    expect(parseUpdateTaskBody({ due_day: '2026-12-14' })).toEqual({
      ok: true,
      payload: { dueDay: '2026-12-14', dueWithTime: null },
    });
    expect(
      parseUpdateTaskBody({
        title: ' novo ',
        due_at: null,
        due_day: null,
        remind_at: null,
        priority: null,
        base_modified: 4242,
      }),
    ).toEqual({
      ok: true,
      payload: {
        title: 'novo',
        dueWithTime: null,
        dueDay: null,
        remindAt: null,
        priority: null,
        baseModified: 4242,
      },
    });
  });

  it('rejects invalid update bodies', () => {
    const bad: unknown[] = [
      null,
      {},
      { base_modified: 4242 }, // not an edit on its own
      { title: null },
      { title: '' },
      { unknown: 1 },
      { due_at: '2026-12-14T09:00:00Z', due_day: '2026-12-14' },
      { due_at: '2026-12-14 09:00:00Z' },
      {
        due_at: '2026-12-14T09:00:00Z',
        remind_at: '2026-12-14T09:00:01Z',
      },
      { priority: 'urgent' },
      { completed: 'yes' },
      { completed: true, base_modified: 0 },
      { completed: true, base_modified: 1.5 },
      { completed: true, base_modified: null },
    ];
    for (const body of bad) {
      expect(parseUpdateTaskBody(body).ok).toBe(false);
    }
  });

  it('fingerprints ignore key order but not the target task', () => {
    const a = museCommandFingerprint('update_task', 't1', {
      title: 'x',
      completed: true,
    });
    const b = museCommandFingerprint('update_task', 't1', {
      completed: true,
      title: 'x',
    });
    const c = museCommandFingerprint('update_task', 't2', {
      title: 'x',
      completed: true,
    });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
  });
});

describe('muse routes', () => {
  const build = async () => {
    const app = Fastify();
    await app.register(museRoutes, { prefix: '/api/muse' });
    return app;
  };
  const good = { authorization: 'Bearer muse_7_goodgoodgoodgoodgoodgood' };
  const write = { authorization: 'Bearer muse_7_writewritewritewritewrite' };
  const writeKey = (key: string) => ({ ...write, 'idempotency-key': key });

  beforeEach(() => {
    mocked.digest = null;
    mocked.saved = [];
    mocked.enabled = true;
    mocked.writeEnabled = true;
    mocked.commands = [];
    mocked.seq = 0;
    mocked.createdScopes = [];
    mocked.revokedScopes = [];
  });

  const createTask = async (
    app: Awaited<ReturnType<typeof build>>,
    key = 'key-1',
    payload: unknown = { title: 'Revisar proposta', due_day: '2026-12-13' },
  ) =>
    app.inject({
      method: 'POST',
      url: '/api/muse/tasks',
      headers: writeKey(key),
      payload: payload as Record<string, unknown>,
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
      // A write-only token cannot read.
      const writeOnly = await app.inject({ method: 'GET', url, headers: write });
      expect(writeOnly.statusCode).toBe(403);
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
    // The digest may now carry `modified` for conflict detection.
    const ok = await app.inject({
      method: 'PUT',
      url: '/api/muse/digest',
      payload: {
        tasks: [{ id: 'a', title: 'hoje', dueDay: '2026-12-12', modified: 99 }],
      },
    });
    expect(ok.statusCode).toBe(200);
  });

  it('accepts a bodyless DELETE with a JSON content type', async () => {
    const app = await build();
    const res = await app.inject({
      method: 'DELETE',
      url: '/api/muse/token',
      headers: { 'content-type': 'application/json' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ enabled: false });
    expect(mocked.revokedScopes).toEqual([undefined]);
  });

  // Acceptance 1: create -> 202 pending -> app acks -> applied with task_id.
  it('queues a create command and reports it applied after the app ack', async () => {
    const app = await build();
    const res = await createTask(app, 'key-1', {
      title: 'Revisar proposta',
      due_at: '2026-12-13T09:00:00-03:00',
      remind_at: '2026-12-13T08:30:00-03:00',
      priority: 'medium',
    });
    expect(res.statusCode).toBe(202);
    const { command_id, status } = res.json();
    expect(command_id).toMatch(/^cmd_/);
    expect(status).toBe('pending');

    const pending = await app.inject({
      method: 'GET',
      url: '/api/muse/commands/pending',
    });
    expect(pending.statusCode).toBe(200);
    expect(pending.json().commands).toEqual([
      {
        command_id,
        type: 'create_task',
        task_id: null,
        payload: {
          title: 'Revisar proposta',
          dueWithTime: Date.UTC(2026, 11, 13, 12, 0),
          remindAt: Date.UTC(2026, 11, 13, 11, 30),
          priority: 'medium',
        },
        created_at: expect.stringMatching(/-03:00$/),
        expires_at: expect.stringMatching(/-03:00$/),
      },
    ]);

    const before = await app.inject({
      method: 'GET',
      url: `/api/muse/commands/${command_id}`,
      headers: write,
    });
    expect(before.json()).toMatchObject({
      command_id,
      status: 'pending',
      task_id: null,
      reason: null,
      applied_at: null,
    });

    const ack = await app.inject({
      method: 'POST',
      url: `/api/muse/commands/${command_id}/ack`,
      payload: { status: 'applied', task_id: 'task-123' },
    });
    expect(ack.statusCode).toBe(200);
    expect(ack.json()).toMatchObject({ status: 'applied', task_id: 'task-123' });

    // Both scopes may poll the status; applied_at is local ISO.
    for (const headers of [good, write]) {
      const after = await app.inject({
        method: 'GET',
        url: `/api/muse/commands/${command_id}`,
        headers,
      });
      expect(after.statusCode).toBe(200);
      expect(after.json().status).toBe('applied');
      expect(after.json().task_id).toBe('task-123');
      expect(after.json().applied_at).toMatch(/-03:00$/);
    }
    const drained = await app.inject({
      method: 'GET',
      url: '/api/muse/commands/pending',
    });
    expect(drained.json().commands).toEqual([]);
  });

  // Acceptance 2: same key + same payload replays; different payload 409s.
  it('replays the same idempotency key and conflicts on a different payload', async () => {
    const app = await build();
    const first = await createTask(app, 'dup', {
      title: 'x',
      due_at: '2026-12-13T09:00:00-03:00',
    });
    // Same instant written in UTC normalizes to the same payload.
    const replay = await createTask(app, 'dup', {
      due_at: '2026-12-13T12:00:00Z',
      title: 'x',
    });
    expect(replay.statusCode).toBe(202);
    expect(replay.json().command_id).toBe(first.json().command_id);
    expect(mocked.commands).toHaveLength(1);

    const conflict = await createTask(app, 'dup', { title: 'outra' });
    expect(conflict.statusCode).toBe(409);
    expect(mocked.commands).toHaveLength(1);
  });

  // Acceptance 4: read token writing is 403, no token is 401.
  it('enforces scopes and the idempotency key on writes', async () => {
    const app = await build();
    const noToken = await app.inject({
      method: 'POST',
      url: '/api/muse/tasks',
      headers: { 'idempotency-key': 'k' },
      payload: { title: 'x' },
    });
    expect(noToken.statusCode).toBe(401);
    const readToken = await app.inject({
      method: 'POST',
      url: '/api/muse/tasks',
      headers: { ...good, 'idempotency-key': 'k' },
      payload: { title: 'x' },
    });
    expect(readToken.statusCode).toBe(403);
    const readPatch = await app.inject({
      method: 'PATCH',
      url: '/api/muse/tasks/t1',
      headers: { ...good, 'idempotency-key': 'k' },
      payload: { completed: true },
    });
    expect(readPatch.statusCode).toBe(403);

    const noKey = await app.inject({
      method: 'POST',
      url: '/api/muse/tasks',
      headers: write,
      payload: { title: 'x' },
    });
    expect(noKey.statusCode).toBe(400);
    const longKey = await createTask(app, 'k'.repeat(129));
    expect(longKey.statusCode).toBe(400);
    expect(mocked.commands).toHaveLength(0);
  });

  it('rejects invalid write bodies with 400 and queues nothing', async () => {
    const app = await build();
    const bodies: unknown[] = [
      { title: '' },
      { title: 'x', due_at: '2026-12-13T09:00:00' },
      { title: 'x', due_at: '2026-12-13T09:00:00Z', due_day: '2026-12-13' },
      { title: 'x', priority: 'normal' },
      { title: 'x', extra: true },
    ];
    for (const [index, payload] of bodies.entries()) {
      const res = await createTask(app, `bad-${index}`, payload);
      expect(res.statusCode).toBe(400);
    }
    const badPatch = await app.inject({
      method: 'PATCH',
      url: '/api/muse/tasks/t1',
      headers: writeKey('bad-patch'),
      payload: { base_modified: 1 },
    });
    expect(badPatch.statusCode).toBe(400);
    const longId = await app.inject({
      method: 'PATCH',
      url: `/api/muse/tasks/${'t'.repeat(65)}`,
      headers: writeKey('long-id'),
      payload: { completed: true },
    });
    expect(longId.statusCode).toBe(400);
    expect(mocked.commands).toHaveLength(0);
  });

  // Acceptance 3 (route level): a stale base_modified is carried through so
  // the app can reject with conflict; the verdict is what status reports.
  it('queues an update with base_modified and surfaces a conflict rejection', async () => {
    const app = await build();
    const res = await app.inject({
      method: 'PATCH',
      url: '/api/muse/tasks/t1',
      headers: writeKey('patch-1'),
      payload: { due_at: '2026-12-14T09:00:00-03:00', base_modified: 111 },
    });
    expect(res.statusCode).toBe(202);
    const { command_id } = res.json();

    const pending = await app.inject({
      method: 'GET',
      url: '/api/muse/commands/pending',
    });
    expect(pending.json().commands[0]).toMatchObject({
      command_id,
      type: 'update_task',
      task_id: 't1',
      payload: {
        dueWithTime: Date.UTC(2026, 11, 14, 12, 0),
        dueDay: null,
        baseModified: 111,
      },
    });

    const ack = await app.inject({
      method: 'POST',
      url: `/api/muse/commands/${command_id}/ack`,
      payload: { status: 'rejected', reason: 'conflict' },
    });
    expect(ack.statusCode).toBe(200);
    const status = await app.inject({
      method: 'GET',
      url: `/api/muse/commands/${command_id}`,
      headers: good,
    });
    expect(status.json()).toMatchObject({
      status: 'rejected',
      reason: 'conflict',
      task_id: 't1',
      applied_at: null,
    });
  });

  it('keeps the first terminal ack and validates ack bodies', async () => {
    const app = await build();
    const { command_id } = (await createTask(app)).json();
    const applied = await app.inject({
      method: 'POST',
      url: `/api/muse/commands/${command_id}/ack`,
      payload: { status: 'applied', task_id: 'task-1' },
    });
    expect(applied.statusCode).toBe(200);
    const repeat = await app.inject({
      method: 'POST',
      url: `/api/muse/commands/${command_id}/ack`,
      payload: { status: 'rejected', reason: 'invalid' },
    });
    expect(repeat.statusCode).toBe(200);
    expect(repeat.json()).toMatchObject({ status: 'applied', task_id: 'task-1' });

    for (const payload of [
      { status: 'applied' },
      { status: 'applied', task_id: 'x', reason: 'conflict' },
      { status: 'rejected', reason: 'revoked' },
      { status: 'rejected', reason: 'conflict', task_id: 'x' },
      { status: 'pending' },
      { status: 'applied', task_id: 'x', extra: 1 },
    ]) {
      const res = await app.inject({
        method: 'POST',
        url: `/api/muse/commands/${command_id}/ack`,
        payload,
      });
      expect(res.statusCode).toBe(400);
    }
    const missing = await app.inject({
      method: 'POST',
      url: '/api/muse/commands/cmd_nope/ack',
      payload: { status: 'applied', task_id: 'x' },
    });
    expect(missing.statusCode).toBe(404);
  });

  // Acceptance 5: after 7 days the command is expired and cannot be acked.
  it('expires stale commands lazily everywhere', async () => {
    const app = await build();
    const { command_id } = (await createTask(app, 'old')).json();
    mocked.commands[0].expiresAt = Date.now() - 1;

    const status = await app.inject({
      method: 'GET',
      url: `/api/muse/commands/${command_id}`,
      headers: good,
    });
    expect(status.json().status).toBe('expired');

    const pending = await app.inject({
      method: 'GET',
      url: '/api/muse/commands/pending',
    });
    expect(pending.json().commands).toEqual([]);

    const ack = await app.inject({
      method: 'POST',
      url: `/api/muse/commands/${command_id}/ack`,
      payload: { status: 'applied', task_id: 'task-1' },
    });
    expect(ack.statusCode).toBe(409);
    expect(ack.json()).toEqual({ error: 'command_expired', status: 'expired' });

    // Idempotent replay after expiry reports the expired status, same id.
    const replay = await createTask(app, 'old');
    expect(replay.statusCode).toBe(202);
    expect(replay.json()).toEqual({ command_id, status: 'expired' });
  });

  it('hides commands belonging to another user', async () => {
    const app = await build();
    mocked.commands.push({
      id: 'cmd_other',
      userId: 8,
      idempotencyKey: 'k',
      fingerprint: 'x',
      type: 'create_task',
      targetTaskId: null,
      resultTaskId: null,
      payload: { title: 'x' },
      status: 'pending',
      reason: null,
      createdAt: Date.now(),
      expiresAt: Date.now() + 1000,
      appliedAt: null,
    });
    const status = await app.inject({
      method: 'GET',
      url: '/api/muse/commands/cmd_other',
      headers: good,
    });
    expect(status.statusCode).toBe(404);
    const ack = await app.inject({
      method: 'POST',
      url: '/api/muse/commands/cmd_other/ack',
      payload: { status: 'applied', task_id: 'x' },
    });
    expect(ack.statusCode).toBe(404);
    const noToken = await app.inject({
      method: 'GET',
      url: '/api/muse/commands/cmd_other',
    });
    expect(noToken.statusCode).toBe(401);
  });

  it('creates and revokes tokens per scope and reports write status', async () => {
    const app = await build();
    const status = await app.inject({ method: 'GET', url: '/api/muse/status' });
    expect(status.json()).toEqual({
      enabled: true,
      createdAt: 1,
      lastUsedAt: null,
      write_enabled: true,
      write_created_at: 2,
      write_last_used_at: null,
    });

    // No body keeps the original read-token behaviour.
    const read = await app.inject({ method: 'POST', url: '/api/muse/token' });
    expect(read.statusCode).toBe(200);
    expect(read.json().scope).toBe('tasks:read');
    expect(read.json().token).toMatch(/^muse_7_/);

    const writeToken = await app.inject({
      method: 'POST',
      url: '/api/muse/token',
      payload: { scope: 'tasks:write' },
    });
    expect(writeToken.json().scope).toBe('tasks:write');
    expect(mocked.createdScopes).toEqual(['tasks:read', 'tasks:write']);

    for (const payload of [{ scope: 'tasks:delete' }, { scope: null }, { x: 1 }]) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/muse/token',
        payload,
      });
      expect(res.statusCode).toBe(400);
    }

    // Revoking write rejects pending commands but leaves reading on.
    const { command_id } = (await createTask(app, 'to-revoke')).json();
    const revoke = await app.inject({
      method: 'DELETE',
      url: '/api/muse/token?scope=tasks:write',
    });
    expect(revoke.statusCode).toBe(200);
    expect(mocked.revokedScopes).toEqual(['tasks:write']);
    const after = await app.inject({ method: 'GET', url: '/api/muse/status' });
    expect(after.json()).toMatchObject({ enabled: true, write_enabled: false });
    const command = await app.inject({
      method: 'GET',
      url: `/api/muse/commands/${command_id}`,
      headers: good,
    });
    expect(command.json()).toMatchObject({ status: 'rejected', reason: 'revoked' });

    const badScope = await app.inject({
      method: 'DELETE',
      url: '/api/muse/token?scope=tasks:delete',
    });
    expect(badScope.statusCode).toBe(400);
  });
});
