/**
 * Minimal TOTP (RFC 6238) helpers for authenticator apps such as Microsoft or Google
 * Authenticator: 6 digits, 30 second steps, HMAC-SHA1. No external dependency.
 */
import {
  createCipheriv,
  createDecipheriv,
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from 'crypto';

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export const TOTP_STEP_SECONDS = 30;
export const TOTP_DIGITS = 6;
/** Accept the previous and next step too, to tolerate clock drift. */
const TOTP_WINDOW = 1;

export const base32Encode = (buf: Buffer): string => {
  let bits = 0;
  let value = 0;
  let out = '';
  for (const byte of buf) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return out;
};

export const base32Decode = (str: string): Buffer => {
  const clean = str.replace(/[\s=-]/g, '').toUpperCase();
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (const ch of clean) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    if (idx < 0) throw new Error('Invalid base32 character');
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
};

/** 160-bit random secret, base32 encoded (32 characters). */
export const generateTotpSecret = (): string => base32Encode(randomBytes(20));

export const totpCodeAt = (secretBase32: string, step: number): string => {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hmac = createHmac('sha1', base32Decode(secretBase32)).update(counter).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    (hmac[offset + 1] << 16) |
    (hmac[offset + 2] << 8) |
    hmac[offset + 3];
  return (binary % 10 ** TOTP_DIGITS).toString().padStart(TOTP_DIGITS, '0');
};

const safeEqualStr = (a: string, b: string): boolean => {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
};

/**
 * Checks a 6-digit code. Returns the matching time step (so the caller can refuse
 * to accept the same step twice), or null when the code is wrong.
 */
export const verifyTotp = (
  secretBase32: string,
  code: string,
  nowMs: number = Date.now(),
): number | null => {
  const cleaned = code.replace(/\s/g, '');
  if (!/^\d{6}$/.test(cleaned)) return null;
  const current = Math.floor(nowMs / 1000 / TOTP_STEP_SECONDS);
  let match: number | null = null;
  // No early exit: keep timing independent of which step matched.
  for (let step = current - TOTP_WINDOW; step <= current + TOTP_WINDOW; step++) {
    if (safeEqualStr(totpCodeAt(secretBase32, step), cleaned)) match = step;
  }
  return match;
};

export const buildOtpAuthUri = (
  secretBase32: string,
  accountEmail: string,
  issuer = 'Luc',
): string => {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(accountEmail)}`;
  // SHA1 / 6 digits / 30 s are the defaults every authenticator app assumes, so they
  // are left out to keep the QR code small.
  return `otpauth://totp/${label}?secret=${secretBase32}&issuer=${encodeURIComponent(issuer)}`;
};

// --- Secret storage (AES-256-GCM, key derived from the server secret) ---

const deriveKey = (serverSecret: string): Buffer =>
  createHash('sha256').update(`luc-totp-v1:${serverSecret}`).digest();

export const encryptSecret = (plain: string, serverSecret: string): string => {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', deriveKey(serverSecret), iv);
  const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), enc].map((b) => b.toString('base64')).join('.');
};

export const decryptSecret = (stored: string, serverSecret: string): string => {
  const [iv, tag, enc] = stored.split('.').map((p) => Buffer.from(p, 'base64'));
  const decipher = createDecipheriv('aes-256-gcm', deriveKey(serverSecret), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString('utf8');
};

// --- Recovery codes ---

const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
export const RECOVERY_CODE_COUNT = 10;

/** Codes look like `K7QM-2XFD`. */
export const generateRecoveryCodes = (): string[] =>
  Array.from({ length: RECOVERY_CODE_COUNT }, () => {
    const bytes = randomBytes(8);
    const chars = Array.from(
      bytes,
      (b) => RECOVERY_ALPHABET[b % RECOVERY_ALPHABET.length],
    );
    return `${chars.slice(0, 4).join('')}-${chars.slice(4).join('')}`;
  });

export const normalizeRecoveryCode = (code: string): string =>
  code.replace(/[\s-]/g, '').toUpperCase();

export const hashRecoveryCode = (code: string): string =>
  createHash('sha256').update(normalizeRecoveryCode(code)).digest('hex');

export const looksLikeRecoveryCode = (code: string): boolean =>
  /^[A-Z2-9]{8}$/.test(normalizeRecoveryCode(code));
