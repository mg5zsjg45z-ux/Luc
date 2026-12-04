import { FastifyInstance, FastifyReply } from 'fastify';
import { z } from 'zod';
import { authenticate, getAuthUser } from './middleware';
import { Logger } from './logger';
import {
  completeTwoFactorLogin,
  disableTwoFactor,
  enableTwoFactor,
  getTwoFactorStatus,
  regenerateRecoveryCodes,
  startTwoFactorSetup,
  TwoFactorError,
} from './two-factor';

const CodeSchema = z.object({ code: z.string().trim().min(6).max(20) });
const LoginSchema = z.object({
  ticket: z.string().min(10).max(2000),
  code: z.string().trim().min(6).max(20),
});

const limit = (max: number) => ({ rateLimit: { max, timeWindow: '15 minutes' } });

const fail = (reply: FastifyReply, err: unknown, context: string): FastifyReply => {
  if (err instanceof TwoFactorError) {
    return reply.status(err.status).send({ error: err.message });
  }
  Logger.error(`${context}: ${err instanceof Error ? err.message : 'Unknown error'}`);
  return reply.status(500).send({ error: 'Algo deu errado. Tente de novo.' });
};

/** Two-factor (authenticator app) endpoints, mounted at /api. */
export const twoFactorRoutes = async (fastify: FastifyInstance): Promise<void> => {
  fastify.addHook('onRequest', async (_req, reply) => {
    reply.header('Cache-Control', 'no-store');
  });

  // Second step of login: ticket from the first step + code.
  fastify.post('/login/2fa', { config: limit(30) }, async (req, reply) => {
    const parsed = LoginSchema.safeParse(req.body);
    if (!parsed.success) {
      return reply.status(400).send({ error: 'Digite o código de 6 dígitos.' });
    }
    try {
      return reply.send(
        await completeTwoFactorLogin(parsed.data.ticket, parsed.data.code),
      );
    } catch (err) {
      return fail(reply, err, 'Two-factor login error');
    }
  });

  fastify.get(
    '/2fa/status',
    { preHandler: authenticate, config: limit(60) },
    async (req, reply) => {
      try {
        return reply.send(await getTwoFactorStatus(getAuthUser(req).userId));
      } catch (err) {
        return fail(reply, err, 'Two-factor status error');
      }
    },
  );

  fastify.post(
    '/2fa/setup',
    { preHandler: authenticate, config: limit(20) },
    async (req, reply) => {
      try {
        return reply.send(await startTwoFactorSetup(getAuthUser(req).userId));
      } catch (err) {
        return fail(reply, err, 'Two-factor setup error');
      }
    },
  );

  const codeRoute = (
    path: string,
    run: (userId: number, code: string) => Promise<unknown>,
    context: string,
  ): void => {
    fastify.post(
      path,
      { preHandler: authenticate, config: limit(20) },
      async (req, reply) => {
        const parsed = CodeSchema.safeParse(req.body);
        if (!parsed.success) {
          return reply.status(400).send({ error: 'Digite o código de 6 dígitos.' });
        }
        try {
          return reply.send((await run(getAuthUser(req).userId, parsed.data.code)) ?? {});
        } catch (err) {
          return fail(reply, err, context);
        }
      },
    );
  };

  codeRoute('/2fa/enable', enableTwoFactor, 'Two-factor enable error');
  codeRoute('/2fa/disable', disableTwoFactor, 'Two-factor disable error');
  codeRoute('/2fa/recovery-codes', regenerateRecoveryCodes, 'Two-factor codes error');
};
