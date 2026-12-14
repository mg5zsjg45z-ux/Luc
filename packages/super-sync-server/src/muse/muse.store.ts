import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../db';
import {
  MuseAck,
  MuseCommandPayload,
  MuseCommandStatus,
  MuseCommandType,
  MuseDigest,
  MuseDigestSchema,
  MuseRejectReason,
  MuseScope,
  MUSE_COMMAND_TTL_MS,
  museCommandFingerprint,
} from './muse';

/**
 * Token: `muse_<userId>_<secret>`. Only the SHA-256 of the secret is stored.
 * Read (`tasks:read`) and write (`tasks:write`) tokens are separate rows;
 * the scope of a presented token is the scope of the row whose hash matches.
 */
export const MUSE_TOKEN_PREFIX = 'muse_';
const LAST_USED_WRITE_INTERVAL_MS = 10 * 60 * 1000;

const hashSecret = (secret: string): string =>
  createHash('sha256').update(secret, 'utf8').digest('hex');

export const parseMuseToken = (
  token: string,
): { userId: number; secret: string } | null => {
  if (!token.startsWith(MUSE_TOKEN_PREFIX)) return null;
  const rest = token.slice(MUSE_TOKEN_PREFIX.length);
  const separator = rest.indexOf('_');
  if (separator < 1) return null;
  const idPart = rest.slice(0, separator);
  const secret = rest.slice(separator + 1);
  if (!/^\d{1,9}$/.test(idPart) || secret.length < 20) return null;
  return { userId: Number(idPart), secret };
};

/**
 * Creates (or replaces) the user's token for one scope. The other scope is
 * untouched. The plain token is returned only here.
 */
export const createMuseToken = async (
  userId: number,
  scope: MuseScope = 'tasks:read',
  now: number = Date.now(),
): Promise<string> => {
  const secret = randomBytes(32).toString('base64url');
  const tokenHash = hashSecret(secret);
  await prisma.museToken.upsert({
    where: { userId_scope: { userId, scope } },
    create: { userId, scope, tokenHash, createdAt: BigInt(now) },
    update: { tokenHash, createdAt: BigInt(now), lastUsedAt: null },
  });
  return `${MUSE_TOKEN_PREFIX}${userId}_${secret}`;
};

/** Pending commands past their expiry become `expired` (lazy, on touch). */
const expireMuseCommands = async (userId: number, now: number): Promise<void> => {
  await prisma.museCommand.updateMany({
    where: { userId, status: 'pending', expiresAt: { lte: BigInt(now) } },
    data: { status: 'expired' },
  });
};

/**
 * Revokes one scope's token, or — without a scope — every token plus the
 * stored digest (the original "switch the integration off"). Revoking write
 * access (directly or via revoke-all) also rejects still-pending commands
 * with reason `revoked`, after expiring the ones already past their TTL, so
 * the app never applies a command the user just cut off.
 */
export const revokeMuseToken = async (
  userId: number,
  scope?: MuseScope,
  now: number = Date.now(),
): Promise<void> => {
  if (scope === 'tasks:read') {
    await prisma.museToken.deleteMany({ where: { userId, scope } });
    return;
  }
  await expireMuseCommands(userId, now);
  await prisma.$transaction([
    prisma.museCommand.updateMany({
      where: { userId, status: 'pending' },
      data: { status: 'rejected', reason: 'revoked' },
    }),
    prisma.museToken.deleteMany({
      where: scope ? { userId, scope } : { userId },
    }),
    ...(scope ? [] : [prisma.museDigest.deleteMany({ where: { userId } })]),
  ]);
};

export interface MuseStatus {
  enabled: boolean;
  createdAt: number | null;
  lastUsedAt: number | null;
  write_enabled: boolean;
  write_created_at: number | null;
  write_last_used_at: number | null;
}

export const getMuseStatus = async (userId: number): Promise<MuseStatus> => {
  const rows = await prisma.museToken.findMany({ where: { userId } });
  const read = rows.find((row) => row.scope === 'tasks:read');
  const write = rows.find((row) => row.scope === 'tasks:write');
  return {
    enabled: !!read,
    createdAt: read ? Number(read.createdAt) : null,
    lastUsedAt: read?.lastUsedAt != null ? Number(read.lastUsedAt) : null,
    write_enabled: !!write,
    write_created_at: write ? Number(write.createdAt) : null,
    write_last_used_at: write?.lastUsedAt != null ? Number(write.lastUsedAt) : null,
  };
};

/** The user and scope a valid token belongs to, or null. */
export const authenticateMuseToken = async (
  token: string,
  now: number = Date.now(),
): Promise<{ userId: number; scope: MuseScope } | null> => {
  const parsed = parseMuseToken(token);
  if (!parsed) return null;
  const rows = await prisma.museToken.findMany({
    where: { userId: parsed.userId },
  });
  const actual = Buffer.from(hashSecret(parsed.secret), 'hex');
  const row = rows.find((candidate) => {
    const expected = Buffer.from(candidate.tokenHash, 'hex');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  });
  if (!row || (row.scope !== 'tasks:read' && row.scope !== 'tasks:write')) {
    return null;
  }
  if (
    row.lastUsedAt === null ||
    now - Number(row.lastUsedAt) > LAST_USED_WRITE_INTERVAL_MS
  ) {
    await prisma.museToken.update({
      where: { userId_scope: { userId: parsed.userId, scope: row.scope } },
      data: { lastUsedAt: BigInt(now) },
    });
  }
  return { userId: parsed.userId, scope: row.scope };
};

export const saveMuseDigest = async (
  userId: number,
  digest: MuseDigest,
  now: number = Date.now(),
): Promise<void> => {
  await prisma.museDigest.upsert({
    where: { userId },
    create: { userId, data: digest, updatedAt: BigInt(now) },
    update: { data: digest, updatedAt: BigInt(now) },
  });
};

export const loadMuseDigest = async (
  userId: number,
): Promise<{ digest: MuseDigest; updatedAt: number } | null> => {
  const row = await prisma.museDigest.findUnique({ where: { userId } });
  if (!row) return null;
  const parsed = MuseDigestSchema.safeParse(row.data);
  return parsed.success
    ? { digest: parsed.data, updatedAt: Number(row.updatedAt) }
    : null;
};

// --- Write commands ---------------------------------------------------------
//
// A command row is also the audit record: who queued it, when, the exact
// normalized payload, and how it ended. The app is the source of truth for
// tasks, so nothing here touches a task; the app applies and acks.

export interface MuseCommandRecord {
  id: string;
  userId: number;
  type: MuseCommandType;
  targetTaskId: string | null;
  resultTaskId: string | null;
  payload: MuseCommandPayload;
  status: MuseCommandStatus;
  reason: MuseRejectReason | null;
  createdAt: number;
  expiresAt: number;
  appliedAt: number | null;
}

type MuseCommandRow = NonNullable<
  Awaited<ReturnType<typeof prisma.museCommand.findUnique>>
>;

const toCommandRecord = (row: MuseCommandRow): MuseCommandRecord => ({
  id: row.id,
  userId: row.userId,
  type: row.type as MuseCommandType,
  targetTaskId: row.targetTaskId,
  resultTaskId: row.resultTaskId,
  payload: row.payload as unknown as MuseCommandPayload,
  status: row.status as MuseCommandStatus,
  reason: row.reason as MuseRejectReason | null,
  createdAt: Number(row.createdAt),
  expiresAt: Number(row.expiresAt),
  appliedAt: row.appliedAt != null ? Number(row.appliedAt) : null,
});

const payloadHash = (
  type: MuseCommandType,
  targetTaskId: string | null,
  payload: MuseCommandPayload,
): string =>
  createHash('sha256')
    .update(museCommandFingerprint(type, targetTaskId, payload), 'utf8')
    .digest('hex');

export type EnqueueMuseCommandResult =
  | { kind: 'created' | 'replay'; command: MuseCommandRecord }
  | { kind: 'conflict' };

const replayExisting = async (
  userId: number,
  idempotencyKey: string,
  hash: string,
  now: number,
): Promise<EnqueueMuseCommandResult | null> => {
  const existing = await prisma.museCommand.findUnique({
    where: { userId_idempotencyKey: { userId, idempotencyKey } },
  });
  if (!existing) return null;
  if (existing.payloadHash !== hash) return { kind: 'conflict' };
  await expireMuseCommands(userId, now);
  const fresh = await prisma.museCommand.findUnique({
    where: { id: existing.id },
  });
  return { kind: 'replay', command: toCommandRecord(fresh ?? existing) };
};

/**
 * Queues a command, idempotently per (user, Idempotency-Key): the same key
 * with the same normalized payload returns the existing command (expired
 * first if its TTL passed); the same key with a different payload conflicts.
 */
export const enqueueMuseCommand = async (input: {
  userId: number;
  idempotencyKey: string;
  type: MuseCommandType;
  targetTaskId: string | null;
  payload: MuseCommandPayload;
  now?: number;
}): Promise<EnqueueMuseCommandResult> => {
  const now = input.now ?? Date.now();
  const hash = payloadHash(input.type, input.targetTaskId, input.payload);
  const replay = await replayExisting(input.userId, input.idempotencyKey, hash, now);
  if (replay) return replay;
  try {
    const row = await prisma.museCommand.create({
      data: {
        id: `cmd_${randomBytes(18).toString('base64url')}`,
        userId: input.userId,
        idempotencyKey: input.idempotencyKey,
        payloadHash: hash,
        type: input.type,
        targetTaskId: input.targetTaskId,
        payload: input.payload as unknown as Prisma.InputJsonValue,
        status: 'pending',
        createdAt: BigInt(now),
        expiresAt: BigInt(now + MUSE_COMMAND_TTL_MS),
      },
    });
    return { kind: 'created', command: toCommandRecord(row) };
  } catch (err) {
    // Lost a race against the same key: fall back to the replay path.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      const winner = await replayExisting(input.userId, input.idempotencyKey, hash, now);
      if (winner) return winner;
    }
    throw err;
  }
};

/** One command of the user (expired first if due), or null. */
export const getMuseCommand = async (
  userId: number,
  commandId: string,
  now: number = Date.now(),
): Promise<MuseCommandRecord | null> => {
  await expireMuseCommands(userId, now);
  const row = await prisma.museCommand.findFirst({
    where: { id: commandId, userId },
  });
  return row ? toCommandRecord(row) : null;
};

/** Pending, unexpired commands for the app, oldest first. */
export const listPendingMuseCommands = async (
  userId: number,
  now: number = Date.now(),
): Promise<MuseCommandRecord[]> => {
  await expireMuseCommands(userId, now);
  const rows = await prisma.museCommand.findMany({
    where: { userId, status: 'pending' },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  return rows.map(toCommandRecord);
};

export type AckMuseCommandResult =
  | { kind: 'acked' | 'already' | 'expired'; command: MuseCommandRecord }
  | { kind: 'not_found' };

/**
 * Records the app's verdict. The first terminal ack wins; a repeated ack
 * returns the current status without overwriting. Acking an expired command
 * is reported separately so the route can answer 409.
 */
export const ackMuseCommand = async (
  userId: number,
  commandId: string,
  ack: MuseAck,
  now: number = Date.now(),
): Promise<AckMuseCommandResult> => {
  await expireMuseCommands(userId, now);
  const row = await prisma.museCommand.findFirst({
    where: { id: commandId, userId },
  });
  if (!row) return { kind: 'not_found' };
  if (row.status === 'expired') {
    return { kind: 'expired', command: toCommandRecord(row) };
  }
  if (row.status !== 'pending') {
    return { kind: 'already', command: toCommandRecord(row) };
  }
  // Guard on still-pending so a concurrent ack cannot be overwritten.
  const updated = await prisma.museCommand.updateMany({
    where: { id: commandId, userId, status: 'pending' },
    data:
      ack.status === 'applied'
        ? {
            status: 'applied',
            resultTaskId: ack.taskId,
            reason: null,
            appliedAt: BigInt(now),
          }
        : { status: 'rejected', reason: ack.reason },
  });
  const fresh = await prisma.museCommand.findFirst({
    where: { id: commandId, userId },
  });
  if (!fresh) return { kind: 'not_found' };
  return {
    kind: updated.count === 1 ? 'acked' : 'already',
    command: toCommandRecord(fresh),
  };
};
