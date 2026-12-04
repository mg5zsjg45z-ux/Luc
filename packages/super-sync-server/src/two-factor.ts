/**
 * Two-factor login (TOTP) for the account page.
 *
 * The email link or passkey proves the first factor. When the account has 2FA on,
 * the login endpoints hand out a short-lived "ticket" instead of the sync token, and
 * the token is only issued after a valid 6-digit code (or a recovery code).
 * Tokens that already live on the user's devices keep working.
 */
import jwt from 'jsonwebtoken';
import { prisma } from './db';
import { getJwtSecret, JWT_EXPIRY } from './auth';
import { Logger } from './logger';
import { qrToSvg } from './qr';
import {
  buildOtpAuthUri,
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  generateTotpSecret,
  hashRecoveryCode,
  looksLikeRecoveryCode,
  verifyTotp,
} from './totp';

export const TICKET_EXPIRY = '5m';
export const MAX_2FA_ATTEMPTS = 5;
export const LOCK_MS = 15 * 60 * 1000;

/** Error whose message is written for the end user (Portuguese). */
export class TwoFactorError extends Error {
  constructor(
    message: string,
    readonly status: number = 400,
  ) {
    super(message);
  }
}

export interface LoginResult {
  token: string;
  user: { id: number; email: string };
}
export type GatedLoginResult = LoginResult | { requires2fa: true; ticket: string };

const TICKET_PURPOSE = '2fa-login';

// Signed with a derived key, never the account-token key: otherwise a ticket would
// pass `verifyToken` and work as a login token without the second factor.
const ticketSecret = (): string => `${getJwtSecret()}:2fa-ticket`;

const signTicket = (userId: number): string =>
  jwt.sign({ userId, purpose: TICKET_PURPOSE }, ticketSecret(), {
    expiresIn: TICKET_EXPIRY,
  });

/** Turns a finished first-factor login into a ticket when the account uses 2FA. */
export const gateLoginWithTwoFactor = async (
  result: LoginResult,
): Promise<GatedLoginResult> => {
  const user = await prisma.user.findUnique({
    where: { id: result.user.id },
    select: { totpEnabledAt: true },
  });
  if (user?.totpEnabledAt) {
    return { requires2fa: true, ticket: signTicket(result.user.id) };
  }
  return result;
};

type UserRow = NonNullable<Awaited<ReturnType<typeof loadUser>>>;

const loadUser = (userId: number) =>
  prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      tokenVersion: true,
      totpSecretEnc: true,
      totpEnabledAt: true,
      totpRecoveryHashes: true,
      totpLastStep: true,
      totpFailedAttempts: true,
      totpLockedUntil: true,
    },
  });

const requireUser = async (userId: number): Promise<UserRow> => {
  const user = await loadUser(userId);
  if (!user) throw new TwoFactorError('Conta não encontrada.', 404);
  return user;
};

const parseHashes = (raw: string | null): string[] => {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((h): h is string => typeof h === 'string')
      : [];
  } catch {
    return [];
  }
};

const assertNotLocked = (user: UserRow): void => {
  if (user.totpLockedUntil && user.totpLockedUntil > BigInt(Date.now())) {
    throw new TwoFactorError(
      'Muitas tentativas erradas. Espere 15 minutos e tente de novo.',
      429,
    );
  }
};

const registerFailure = async (user: UserRow): Promise<never> => {
  const attempts = user.totpFailedAttempts + 1;
  const lock = attempts >= MAX_2FA_ATTEMPTS;
  await prisma.user.update({
    where: { id: user.id },
    data: {
      totpFailedAttempts: lock ? 0 : attempts,
      totpLockedUntil: lock ? BigInt(Date.now() + LOCK_MS) : user.totpLockedUntil,
    },
  });
  Logger.warn(`2FA code rejected (ID: ${user.id}, attempt ${attempts})`);
  throw new TwoFactorError(
    lock
      ? 'Muitas tentativas erradas. Espere 15 minutos e tente de novo.'
      : 'Código errado. Confira o código atual no aplicativo.',
    401,
  );
};

const clearFailures = {
  totpFailedAttempts: 0,
  totpLockedUntil: null,
};

/**
 * Accepts a TOTP code (each time step only once) or an unused recovery code.
 * Throws a TwoFactorError and counts the failure when the code is not valid.
 */
const consumeSecondFactor = async (user: UserRow, code: string): Promise<void> => {
  assertNotLocked(user);
  if (!user.totpSecretEnc || !user.totpEnabledAt) {
    throw new TwoFactorError('A verificação em duas etapas não está ativa.', 400);
  }

  if (looksLikeRecoveryCode(code)) {
    const hashes = parseHashes(user.totpRecoveryHashes);
    const hash = hashRecoveryCode(code);
    if (!hashes.includes(hash)) return registerFailure(user);
    // Optimistic lock on the exact stored list: one recovery code, one use.
    const claimed = await prisma.user.updateMany({
      where: { id: user.id, totpRecoveryHashes: user.totpRecoveryHashes },
      data: {
        totpRecoveryHashes: JSON.stringify(hashes.filter((h) => h !== hash)),
        ...clearFailures,
      },
    });
    if (claimed.count !== 1) return registerFailure(user);
    Logger.info(`2FA recovery code used (ID: ${user.id})`);
    return;
  }

  const secret = decryptSecret(user.totpSecretEnc, getJwtSecret());
  const step = verifyTotp(secret, code);
  if (step === null) return registerFailure(user);
  // A code can be used once: the step must be newer than the last accepted one.
  const claimed = await prisma.user.updateMany({
    where: {
      id: user.id,
      OR: [{ totpLastStep: null }, { totpLastStep: { lt: BigInt(step) } }],
    },
    data: { totpLastStep: BigInt(step), ...clearFailures },
  });
  if (claimed.count !== 1) {
    throw new TwoFactorError(
      'Esse código já foi usado. Espere o próximo código aparecer no aplicativo.',
      401,
    );
  }
};

/** Second step of login: ticket + code -> the same result a normal login returns. */
export const completeTwoFactorLogin = async (
  ticket: string,
  code: string,
): Promise<LoginResult> => {
  let userId: number;
  try {
    const payload = jwt.verify(ticket, ticketSecret()) as jwt.JwtPayload;
    if (payload.purpose !== TICKET_PURPOSE || typeof payload.userId !== 'number') {
      throw new Error('wrong purpose');
    }
    userId = payload.userId;
  } catch {
    throw new TwoFactorError('O tempo acabou. Entre de novo pelo link do e-mail.', 401);
  }

  const user = await requireUser(userId);
  await consumeSecondFactor(user, code);

  const token = jwt.sign(
    { userId: user.id, email: user.email, tokenVersion: user.tokenVersion ?? 0 },
    getJwtSecret(),
    { expiresIn: JWT_EXPIRY },
  );
  Logger.info(`User logged in with 2FA (ID: ${user.id})`);
  return { token, user: { id: user.id, email: user.email } };
};

export interface TwoFactorStatus {
  enabled: boolean;
  recoveryCodesLeft: number;
}

export const getTwoFactorStatus = async (userId: number): Promise<TwoFactorStatus> => {
  const user = await requireUser(userId);
  return {
    enabled: !!user.totpEnabledAt,
    recoveryCodesLeft: user.totpEnabledAt
      ? parseHashes(user.totpRecoveryHashes).length
      : 0,
  };
};

export interface TwoFactorSetup {
  secret: string;
  otpauthUri: string;
  qrSvg: string | null;
}

/** Creates a pending secret. It only counts once `enableTwoFactor` gets a valid code. */
export const startTwoFactorSetup = async (userId: number): Promise<TwoFactorSetup> => {
  const user = await requireUser(userId);
  if (user.totpEnabledAt) {
    throw new TwoFactorError('A verificação em duas etapas já está ativa.', 409);
  }
  const secret = generateTotpSecret();
  await prisma.user.update({
    where: { id: userId },
    data: { totpSecretEnc: encryptSecret(secret, getJwtSecret()) },
  });
  const otpauthUri = buildOtpAuthUri(secret, user.email);
  let qrSvg: string | null = null;
  try {
    qrSvg = qrToSvg(otpauthUri);
  } catch {
    // Very long email: the page falls back to typing the key by hand.
  }
  return { secret, otpauthUri, qrSvg };
};

/** Confirms the pending secret with a code and returns the recovery codes (shown once). */
export const enableTwoFactor = async (
  userId: number,
  code: string,
): Promise<{ recoveryCodes: string[] }> => {
  const user = await requireUser(userId);
  if (user.totpEnabledAt) {
    throw new TwoFactorError('A verificação em duas etapas já está ativa.', 409);
  }
  if (!user.totpSecretEnc) {
    throw new TwoFactorError('Comece de novo: gere o QR code primeiro.', 400);
  }
  assertNotLocked(user);
  const step = verifyTotp(decryptSecret(user.totpSecretEnc, getJwtSecret()), code);
  if (step === null) return registerFailure(user);

  const recoveryCodes = generateRecoveryCodes();
  await prisma.user.update({
    where: { id: userId },
    data: {
      totpEnabledAt: BigInt(Date.now()),
      totpLastStep: BigInt(step),
      totpRecoveryHashes: JSON.stringify(recoveryCodes.map(hashRecoveryCode)),
      ...clearFailures,
    },
  });
  Logger.audit({ event: 'TWO_FACTOR_ENABLED', userId });
  return { recoveryCodes };
};

/** Turning 2FA off needs a valid code, so a stolen session cannot remove it. */
export const disableTwoFactor = async (userId: number, code: string): Promise<void> => {
  const user = await requireUser(userId);
  await consumeSecondFactor(user, code);
  await prisma.user.update({
    where: { id: userId },
    data: {
      totpSecretEnc: null,
      totpEnabledAt: null,
      totpRecoveryHashes: null,
      totpLastStep: null,
      ...clearFailures,
    },
  });
  Logger.audit({ event: 'TWO_FACTOR_DISABLED', userId });
};

/** New set of recovery codes (old ones stop working). Needs a valid TOTP code. */
export const regenerateRecoveryCodes = async (
  userId: number,
  code: string,
): Promise<{ recoveryCodes: string[] }> => {
  const user = await requireUser(userId);
  await consumeSecondFactor(user, code);
  const recoveryCodes = generateRecoveryCodes();
  await prisma.user.update({
    where: { id: userId },
    data: { totpRecoveryHashes: JSON.stringify(recoveryCodes.map(hashRecoveryCode)) },
  });
  Logger.audit({ event: 'TWO_FACTOR_RECOVERY_CODES_REGENERATED', userId });
  return { recoveryCodes };
};
