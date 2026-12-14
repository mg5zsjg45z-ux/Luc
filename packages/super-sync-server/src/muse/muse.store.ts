import { createHash, randomBytes, timingSafeEqual } from 'crypto';
import { prisma } from '../db';
import { MuseDigest, MuseDigestSchema } from './muse';

/** Token: `muse_<userId>_<secret>`. Only the SHA-256 of the secret is stored. */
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

/** Creates (or replaces) the user's token. The plain token is returned only here. */
export const createMuseToken = async (
  userId: number,
  now: number = Date.now(),
): Promise<string> => {
  const secret = randomBytes(32).toString('base64url');
  const tokenHash = hashSecret(secret);
  await prisma.museToken.upsert({
    where: { userId },
    create: { userId, tokenHash, createdAt: BigInt(now) },
    update: { tokenHash, createdAt: BigInt(now), lastUsedAt: null },
  });
  return `${MUSE_TOKEN_PREFIX}${userId}_${secret}`;
};

export const revokeMuseToken = async (userId: number): Promise<void> => {
  await prisma.museToken.deleteMany({ where: { userId } });
  await prisma.museDigest.deleteMany({ where: { userId } });
};

export const getMuseStatus = async (
  userId: number,
): Promise<{ enabled: boolean; createdAt: number | null; lastUsedAt: number | null }> => {
  const row = await prisma.museToken.findUnique({ where: { userId } });
  return {
    enabled: !!row,
    createdAt: row ? Number(row.createdAt) : null,
    lastUsedAt: row?.lastUsedAt != null ? Number(row.lastUsedAt) : null,
  };
};

/** The user id a valid token belongs to, or null. */
export const authenticateMuseToken = async (
  token: string,
  now: number = Date.now(),
): Promise<number | null> => {
  const parsed = parseMuseToken(token);
  if (!parsed) return null;
  const row = await prisma.museToken.findUnique({ where: { userId: parsed.userId } });
  if (!row) return null;
  const actual = Buffer.from(hashSecret(parsed.secret), 'hex');
  const expected = Buffer.from(row.tokenHash, 'hex');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    return null;
  }
  if (
    row.lastUsedAt === null ||
    now - Number(row.lastUsedAt) > LAST_USED_WRITE_INTERVAL_MS
  ) {
    await prisma.museToken.update({
      where: { userId: parsed.userId },
      data: { lastUsedAt: BigInt(now) },
    });
  }
  return parsed.userId;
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
