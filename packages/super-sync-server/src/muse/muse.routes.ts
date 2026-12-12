import { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { prisma } from '../db';
import { Logger } from '../logger';
import { authenticate, getAuthUser } from '../middleware';
import {
  buildEvents,
  buildToday,
  MuseDigestSchema,
  parseCursor,
  toLocalIso,
  MUSE_TIME_ZONE,
} from './muse';
import {
  authenticateMuseToken,
  createMuseToken,
  getMuseStatus,
  loadMuseDigest,
  revokeMuseToken,
  saveMuseDigest,
} from './muse.store';

/** After this long without a push the digest may be out of date (app closed). */
const STALE_AFTER_MS = 6 * 60 * 60 * 1000;
const DIGEST_BODY_LIMIT_BYTES = 1024 * 1024;

const limit = (max: number) => ({ rateLimit: { max, timeWindow: '15 minutes' } });

const museUser = async (
  req: FastifyRequest,
  reply: FastifyReply,
): Promise<number | null> => {
  const header = req.headers.authorization;
  const token = header?.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const userId = token ? await authenticateMuseToken(token) : null;
  if (userId === null) {
    void reply.code(401).send({ error: 'Token inválido ou revogado.' });
  }
  return userId;
};

/**
 * `/api/muse/*`. The Muse side is read-only and uses its own revocable token.
 * The app side (token, status, digest) uses the normal sync login. Notes and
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

  // --- Read-only, for Muse ---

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
      const userId = await museUser(req, reply);
      if (userId === null) return reply;
      const now = Date.now();
      const stored = await loadMuseDigest(userId);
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
    const userId = await museUser(req, reply);
    if (userId === null) return reply;
    const now = Date.now();
    const stored = await loadMuseDigest(userId);
    return reply.send({
      ...buildToday(stored?.digest.tasks ?? [], now),
      generated_at: toLocalIso(now),
      digest_updated_at: stored ? toLocalIso(stored.updatedAt) : null,
      stale: !stored || now - stored.updatedAt > STALE_AFTER_MS,
    });
  });

  // --- For the app and the account page (normal login) ---

  fastify.register(async (app) => {
    app.addHook('preHandler', authenticate);

    app.get('/status', { config: limit(120) }, async (req) =>
      getMuseStatus(getAuthUser(req).userId),
    );

    // Creating replaces any earlier token, so the old one stops working.
    app.post('/token', { config: limit(10) }, async (req, reply) => {
      const token = await createMuseToken(getAuthUser(req).userId);
      return reply.send({ token });
    });

    app.delete('/token', { config: limit(20) }, async (req, reply) => {
      await revokeMuseToken(getAuthUser(req).userId);
      return reply.send({ enabled: false });
    });

    app.put(
      '/digest',
      { bodyLimit: DIGEST_BODY_LIMIT_BYTES, config: limit(120) },
      async (req, reply) => {
        const { userId } = getAuthUser(req);
        const status = await getMuseStatus(userId);
        // Nothing is stored unless the user switched the integration on.
        if (!status.enabled) return reply.code(409).send({ error: 'muse_disabled' });
        const parsed = MuseDigestSchema.safeParse(req.body);
        if (!parsed.success) return reply.code(400).send({ error: 'Invalid body' });
        await saveMuseDigest(userId, parsed.data);
        return reply.send({ ok: true, count: parsed.data.tasks.length });
      },
    );
  });
};
