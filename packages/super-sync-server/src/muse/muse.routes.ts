import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { prisma } from '../db';
import { Logger } from '../logger';
import { authenticate, getAuthUser } from '../middleware';
import {
  buildEvents,
  buildToday,
  isMuseScope,
  isValidIdempotencyKey,
  isValidMuseTaskId,
  MuseCommandType,
  MuseDigestSchema,
  MuseScope,
  parseAckBody,
  parseCreateTaskBody,
  parseCursor,
  parseUpdateTaskBody,
  toLocalIso,
  MUSE_TIME_ZONE,
} from './muse';
import {
  ackMuseCommand,
  authenticateMuseToken,
  createMuseToken,
  enqueueMuseCommand,
  getMuseCommand,
  getMuseStatus,
  listPendingMuseCommands,
  loadMuseDigest,
  MuseCommandRecord,
  revokeMuseToken,
  saveMuseDigest,
} from './muse.store';

/** After this long without a push the digest may be out of date (app closed). */
const STALE_AFTER_MS = 6 * 60 * 60 * 1000;
const DIGEST_BODY_LIMIT_BYTES = 1024 * 1024;

const limit = (max: number) => ({ rateLimit: { max, timeWindow: '15 minutes' } });
const writeLimit = { rateLimit: { max: 60, timeWindow: '1 hour' } };

const invalid = (reply: FastifyReply, detail: string): FastifyReply =>
  reply.code(400).send({ error: 'invalid_request', detail });

/**
 * Authenticates a Muse token and checks its scope: no/invalid token is 401,
 * a valid token with the wrong scope is 403. Returns null after replying.
 */
const museUser = async (
  req: FastifyRequest,
  reply: FastifyReply,
  allowedScopes: readonly MuseScope[],
): Promise<{ userId: number; scope: MuseScope } | null> => {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const auth = token ? await authenticateMuseToken(token) : null;
  if (auth === null) {
    void reply.code(401).send({ error: 'Token inválido ou revogado.' });
    return null;
  }
  if (!allowedScopes.includes(auth.scope)) {
    void reply.code(403).send({ error: 'insufficient_scope' });
    return null;
  }
  return auth;
};

const commandStatusJson = (command: MuseCommandRecord) => ({
  command_id: command.id,
  status: command.status,
  task_id: command.resultTaskId ?? command.targetTaskId,
  reason: command.reason,
  applied_at: command.appliedAt !== null ? toLocalIso(command.appliedAt) : null,
  created_at: toLocalIso(command.createdAt),
  expires_at: toLocalIso(command.expiresAt),
});

/**
 * `/api/muse/*`. The Muse side uses its own revocable tokens: `tasks:read`
 * for events/today, `tasks:write` to queue create/update commands (there is
 * no delete in v1). A queued command is only done once the app applies it
 * and acks; the 202 just means "queued". The app side (token, status,
 * digest, pending commands, ack) uses the normal sync login. Notes and
 * finances are never part of the digest.
 */
export const museRoutes = async (fastify: FastifyInstance): Promise<void> => {
  fastify.addHook('onRequest', async (_req, reply) => {
    reply.header('Cache-Control', 'no-store');
  });
  // Bodyless DELETE/POST that still carry a JSON content type must not 400.
  const parseJson = fastify.getDefaultJsonParser('error', 'ignore');
  fastify.addContentTypeParser(
    'application/json',
    { parseAs: 'string' },
    (req, body, done) =>
      body === '' ? done(null, undefined) : parseJson(req, body as string, done),
  );

  // --- For Muse (own token, scoped) ---

  fastify.get('/health', { config: limit(120) }, async (_req, reply) => {
    try {
      await prisma.$queryRaw`SELECT 1`;
      return { status: 'ok', time: toLocalIso(Date.now()), time_zone: MUSE_TIME_ZONE };
    } catch (err) {
      Logger.error('Muse health check failed', err);
      return reply.code(503).send({ status: 'error' });
    }
  });

  fastify.get<{ Querystring: { since?: string } }>(
    '/events',
    { config: limit(120) },
    async (req, reply) => {
      const auth = await museUser(req, reply, ['tasks:read']);
      if (auth === null) return reply;
      const now = Date.now();
      const stored = await loadMuseDigest(auth.userId);
      const result = buildEvents(
        stored?.digest.tasks ?? [],
        parseCursor(req.query.since),
        now,
      );
      return reply.send({
        events: result.events,
        next_cursor: result.next_cursor,
        digest_updated_at: stored ? toLocalIso(stored.updatedAt) : null,
        stale: !stored || now - stored.updatedAt > STALE_AFTER_MS,
      });
    },
  );

  fastify.get('/today', { config: limit(120) }, async (req, reply) => {
    const auth = await museUser(req, reply, ['tasks:read']);
    if (auth === null) return reply;
    const now = Date.now();
    const stored = await loadMuseDigest(auth.userId);
    return reply.send({
      ...buildToday(stored?.digest.tasks ?? [], now),
      generated_at: toLocalIso(now),
      digest_updated_at: stored ? toLocalIso(stored.updatedAt) : null,
      stale: !stored || now - stored.updatedAt > STALE_AFTER_MS,
    });
  });

  const enqueue = async (
    req: FastifyRequest,
    reply: FastifyReply,
    type: MuseCommandType,
    targetTaskId: string | null,
    parsed:
      | ReturnType<typeof parseCreateTaskBody>
      | ReturnType<typeof parseUpdateTaskBody>,
  ): Promise<FastifyReply> => {
    const auth = await museUser(req, reply, ['tasks:write']);
    if (auth === null) return reply;
    if (type === 'update_task' && !isValidMuseTaskId(targetTaskId)) {
      return invalid(reply, 'task id must be 1-64 characters');
    }
    const idempotencyKey = req.headers['idempotency-key'];
    if (!isValidIdempotencyKey(idempotencyKey)) {
      return invalid(reply, 'Idempotency-Key header is required (1-128 chars)');
    }
    if (!parsed.ok) return invalid(reply, parsed.error);
    const result = await enqueueMuseCommand({
      userId: auth.userId,
      idempotencyKey,
      type,
      targetTaskId,
      payload: parsed.payload,
    });
    if (result.kind === 'conflict') {
      return reply.code(409).send({ error: 'idempotency_conflict' });
    }
    // Audit line: ids and outcome only, never the token or the task title.
    Logger.info('Muse command queued', {
      command_id: result.command.id,
      userId: auth.userId,
      type,
      status: result.command.status,
      replay: result.kind === 'replay',
    });
    return reply.code(202).send({
      command_id: result.command.id,
      status: result.command.status,
    });
  };

  fastify.post('/tasks', { config: writeLimit }, async (req, reply) =>
    enqueue(req, reply, 'create_task', null, parseCreateTaskBody(req.body)),
  );

  fastify.patch<{ Params: { id: string } }>(
    '/tasks/:id',
    { config: writeLimit },
    async (req, reply) =>
      enqueue(req, reply, 'update_task', req.params.id, parseUpdateTaskBody(req.body)),
  );

  fastify.get<{ Params: { command_id: string } }>(
    '/commands/:command_id',
    { config: limit(120) },
    async (req, reply) => {
      const auth = await museUser(req, reply, ['tasks:read', 'tasks:write']);
      if (auth === null) return reply;
      const command = await getMuseCommand(auth.userId, req.params.command_id);
      if (!command) return reply.code(404).send({ error: 'not_found' });
      return reply.send(commandStatusJson(command));
    },
  );

  // --- For the app and the account page (normal login) ---

  fastify.register(async (app) => {
    app.addHook('preHandler', authenticate);

    app.get('/status', { config: limit(120) }, async (req) =>
      getMuseStatus(getAuthUser(req).userId),
    );

    // Creating replaces any earlier token of the same scope, so the old one
    // stops working. No body (or no scope) keeps the original read token.
    app.post('/token', { config: limit(10) }, async (req, reply) => {
      const body: unknown = req.body;
      let scope: MuseScope = 'tasks:read';
      if (body !== undefined) {
        if (typeof body !== 'object' || body === null || Array.isArray(body)) {
          return invalid(reply, 'body must be an object');
        }
        const keys = Object.keys(body);
        if (keys.some((key) => key !== 'scope')) {
          return invalid(reply, 'unknown field');
        }
        if ('scope' in body) {
          if (!isMuseScope(body.scope)) {
            return invalid(reply, 'scope must be tasks:read or tasks:write');
          }
          scope = body.scope;
        }
      }
      const token = await createMuseToken(getAuthUser(req).userId, scope);
      return reply.send({ token, scope });
    });

    // With ?scope= only that token is revoked (revoking write also rejects
    // pending commands); without it, everything plus the digest goes.
    app.delete<{ Querystring: { scope?: string } }>(
      '/token',
      { config: limit(20) },
      async (req, reply) => {
        const { scope } = req.query;
        if (scope !== undefined && !isMuseScope(scope)) {
          return invalid(reply, 'scope must be tasks:read or tasks:write');
        }
        await revokeMuseToken(getAuthUser(req).userId, scope);
        return reply.send(scope ? { enabled: false, scope } : { enabled: false });
      },
    );

    app.put(
      '/digest',
      { bodyLimit: DIGEST_BODY_LIMIT_BYTES, config: limit(120) },
      async (req, reply) => {
        const { userId } = getAuthUser(req);
        const status = await getMuseStatus(userId);
        // Nothing is stored unless the user switched reading on.
        if (!status.enabled) return reply.code(409).send({ error: 'muse_disabled' });
        const parsed = MuseDigestSchema.safeParse(req.body);
        if (!parsed.success) return reply.code(400).send({ error: 'Invalid body' });
        await saveMuseDigest(userId, parsed.data);
        return reply.send({ ok: true, count: parsed.data.tasks.length });
      },
    );

    // Static segment wins over /commands/:command_id in the router, so the
    // app's poll never lands on the Muse-token status route.
    app.get('/commands/pending', { config: limit(120) }, async (req, reply) => {
      const commands = await listPendingMuseCommands(getAuthUser(req).userId);
      return reply.send({
        commands: commands.map((command) => ({
          command_id: command.id,
          type: command.type,
          task_id: command.targetTaskId,
          payload: command.payload,
          created_at: toLocalIso(command.createdAt),
          expires_at: toLocalIso(command.expiresAt),
        })),
      });
    });

    app.post<{ Params: { id: string } }>(
      '/commands/:id/ack',
      { config: limit(120) },
      async (req, reply) => {
        const parsed = parseAckBody(req.body);
        if (!parsed.ok) return invalid(reply, parsed.error);
        const { userId } = getAuthUser(req);
        const result = await ackMuseCommand(userId, req.params.id, parsed.payload);
        if (result.kind === 'not_found') {
          return reply.code(404).send({ error: 'not_found' });
        }
        if (result.kind === 'expired') {
          return reply.code(409).send({ error: 'command_expired', status: 'expired' });
        }
        Logger.info('Muse command acked', {
          command_id: result.command.id,
          userId,
          type: result.command.type,
          status: result.command.status,
        });
        return reply.send(commandStatusJson(result.command));
      },
    );
  });
};
