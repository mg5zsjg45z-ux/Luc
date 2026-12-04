import { describe, it, expect, beforeEach, vi } from 'vitest';
import jwt from 'jsonwebtoken';

vi.hoisted(() => {
  process.env.JWT_SECRET = 'test-jwt-secret-that-is-long-enough-for-validation';
});

vi.unmock('../src/auth'); // tests/setup.ts mocks it; the real one is needed here

// A tiny in-memory stand-in for the one user row these flows touch.
type Row = Record<string, unknown> & { id: number };
const h = vi.hoisted(() => ({ row: {} as Record<string, unknown> }));

vi.mock('../src/db', () => {
  const matches = (where: Record<string, unknown>): boolean => {
    const row = h.row;
    return Object.entries(where).every(([k, v]) => {
      if (k === 'OR') return (v as Record<string, unknown>[]).some(matches);
      if (v && typeof v === 'object' && 'lt' in (v as object)) {
        const cur = row[k];
        return (
          cur !== null && cur !== undefined && (cur as bigint) < (v as { lt: bigint }).lt
        );
      }
      return row[k] === v;
    });
  };
  return {
    prisma: {
      user: {
        findUnique: vi.fn(async () => ({ ...h.row })),
        update: vi.fn(async ({ data }: { data: Record<string, unknown> }) => {
          Object.assign(h.row, data);
          return { ...h.row };
        }),
        updateMany: vi.fn(
          async ({ where, data }: { where: Record<string, unknown>; data: object }) => {
            if (!matches(where)) return { count: 0 };
            Object.assign(h.row, data);
            return { count: 1 };
          },
        ),
      },
    },
  };
});

import {
  completeTwoFactorLogin,
  disableTwoFactor,
  enableTwoFactor,
  gateLoginWithTwoFactor,
  getTwoFactorStatus,
  startTwoFactorSetup,
  TwoFactorError,
} from '../src/two-factor';
import { verifyToken } from '../src/auth';
import { totpCodeAt } from '../src/totp';

const SECRET = process.env.JWT_SECRET as string;
const stepNow = (): number => Math.floor(Date.now() / 1000 / 30);

const freshRow = (): Row => ({
  id: 7,
  email: 'a@example.com',
  tokenVersion: 0,
  isVerified: 1,
  totpSecretEnc: null,
  totpEnabledAt: null,
  totpRecoveryHashes: null,
  totpLastStep: null,
  totpFailedAttempts: 0,
  totpLockedUntil: null,
});

const login = { token: 'plain-token', user: { id: 7, email: 'a@example.com' } };

/** Turns 2FA on and returns the base32 secret and recovery codes. */
const enable = async (): Promise<{ secret: string; codes: string[] }> => {
  const { secret } = await startTwoFactorSetup(7);
  const { recoveryCodes } = await enableTwoFactor(7, totpCodeAt(secret, stepNow()));
  return { secret, codes: recoveryCodes };
};

describe('two-factor login', () => {
  beforeEach(() => {
    h.row = freshRow();
  });

  it('does not change login for accounts without 2FA', async () => {
    expect(await gateLoginWithTwoFactor(login)).toEqual(login);
  });

  it('setup returns a QR code and stores the secret encrypted and still inactive', async () => {
    const setup = await startTwoFactorSetup(7);
    expect(setup.qrSvg).toContain('<svg');
    expect(setup.otpauthUri).toContain(setup.secret);
    expect(h.row.totpSecretEnc).toBeTruthy();
    expect(String(h.row.totpSecretEnc)).not.toContain(setup.secret);
    expect(h.row.totpEnabledAt).toBeNull();
    expect(await gateLoginWithTwoFactor(login)).toEqual(login); // pending = not active
  });

  it('refuses to turn on with a wrong code', async () => {
    await startTwoFactorSetup(7);
    await expect(enableTwoFactor(7, '000000')).rejects.toBeInstanceOf(TwoFactorError);
    expect(h.row.totpEnabledAt).toBeNull();
  });

  it('turns on with a valid code and returns 10 recovery codes', async () => {
    const { codes } = await enable();
    expect(codes).toHaveLength(10);
    expect(await getTwoFactorStatus(7)).toEqual({ enabled: true, recoveryCodesLeft: 10 });
  });

  it('login then returns a ticket instead of the token, and the ticket is not an account token', async () => {
    await enable();
    const gated = await gateLoginWithTwoFactor(login);
    expect(gated).toMatchObject({ requires2fa: true });
    expect(JSON.stringify(gated)).not.toContain('plain-token');
    const ticket = (gated as { ticket: string }).ticket;
    // Must not work as a sync token.
    expect(jwt.verify(ticket, `${SECRET}:2fa-ticket`)).toBeTruthy();
    const asToken = await verifyToken(ticket);
    expect(asToken.valid).toBe(false);
  });

  it('completes login with a fresh code, but not the same code twice', async () => {
    const { secret } = await enable(); // consumed the current step while enabling
    const ticket = ((await gateLoginWithTwoFactor(login)) as { ticket: string }).ticket;
    // Same step as the one used to enable: replay must fail.
    await expect(
      completeTwoFactorLogin(ticket, totpCodeAt(secret, stepNow())),
    ).rejects.toMatchObject({ status: 401 });
    // The next step's code (inside the drift window) works once.
    const next = totpCodeAt(secret, stepNow() + 1);
    const done = await completeTwoFactorLogin(ticket, next);
    expect(done.user.email).toBe('a@example.com');
    const payload = jwt.verify(done.token, SECRET) as jwt.JwtPayload;
    expect(payload.userId).toBe(7);
    await expect(completeTwoFactorLogin(ticket, next)).rejects.toBeInstanceOf(
      TwoFactorError,
    );
  });

  it('rejects a bad ticket', async () => {
    await enable();
    await expect(completeTwoFactorLogin('nope', '123456')).rejects.toMatchObject({
      status: 401,
    });
    const accountToken = jwt.sign({ userId: 7, email: 'a@example.com' }, SECRET);
    await expect(completeTwoFactorLogin(accountToken, '123456')).rejects.toMatchObject({
      status: 401,
    });
  });

  it('locks after 5 wrong codes', async () => {
    await enable();
    const ticket = ((await gateLoginWithTwoFactor(login)) as { ticket: string }).ticket;
    for (let i = 0; i < 5; i++) {
      await expect(completeTwoFactorLogin(ticket, '000000')).rejects.toBeInstanceOf(
        TwoFactorError,
      );
    }
    await expect(completeTwoFactorLogin(ticket, '000000')).rejects.toMatchObject({
      status: 429,
    });
  });

  it('a recovery code logs in once and is then used up', async () => {
    const { codes } = await enable();
    const ticket = ((await gateLoginWithTwoFactor(login)) as { ticket: string }).ticket;
    const done = await completeTwoFactorLogin(ticket, codes[0].toLowerCase());
    expect(done.token).toBeTruthy();
    expect(await getTwoFactorStatus(7)).toMatchObject({ recoveryCodesLeft: 9 });
    await expect(completeTwoFactorLogin(ticket, codes[0])).rejects.toBeInstanceOf(
      TwoFactorError,
    );
  });

  it('turning 2FA off needs a valid code and clears everything', async () => {
    const { secret } = await enable();
    await expect(disableTwoFactor(7, '000000')).rejects.toBeInstanceOf(TwoFactorError);
    await disableTwoFactor(7, totpCodeAt(secret, stepNow() + 1));
    expect(await getTwoFactorStatus(7)).toEqual({ enabled: false, recoveryCodesLeft: 0 });
    expect(h.row.totpSecretEnc).toBeNull();
    expect(await gateLoginWithTwoFactor(login)).toEqual(login);
  });
});
