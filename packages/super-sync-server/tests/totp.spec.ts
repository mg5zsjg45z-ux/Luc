import { describe, it, expect } from 'vitest';
import {
  base32Decode,
  base32Encode,
  buildOtpAuthUri,
  decryptSecret,
  encryptSecret,
  generateRecoveryCodes,
  hashRecoveryCode,
  looksLikeRecoveryCode,
  totpCodeAt,
  verifyTotp,
} from '../src/totp';
import { encodeQr, qrToSvg } from '../src/qr';

// RFC 6238 test secret "12345678901234567890" (SHA-1)
const RFC_SECRET = base32Encode(Buffer.from('12345678901234567890'));

describe('totp', () => {
  it('matches the RFC 6238 test vectors (last 6 digits)', () => {
    expect(totpCodeAt(RFC_SECRET, Math.floor(59 / 30))).toBe('287082');
    expect(totpCodeAt(RFC_SECRET, Math.floor(1111111109 / 30))).toBe('081804');
    expect(totpCodeAt(RFC_SECRET, Math.floor(1234567890 / 30))).toBe('005924');
    expect(totpCodeAt(RFC_SECRET, Math.floor(2000000000 / 30))).toBe('279037');
  });

  it('round-trips base32', () => {
    const buf = Buffer.from([0, 1, 2, 250, 251, 252, 9, 8, 7, 6]);
    expect(base32Decode(base32Encode(buf))).toEqual(buf);
  });

  it('accepts the current step and one step of drift, nothing else', () => {
    const now = 1234567890 * 1000;
    const step = Math.floor(1234567890 / 30);
    expect(verifyTotp(RFC_SECRET, '005924', now)).toBe(step);
    expect(verifyTotp(RFC_SECRET, totpCodeAt(RFC_SECRET, step - 1), now)).toBe(step - 1);
    expect(verifyTotp(RFC_SECRET, totpCodeAt(RFC_SECRET, step + 1), now)).toBe(step + 1);
    expect(verifyTotp(RFC_SECRET, totpCodeAt(RFC_SECRET, step - 2), now)).toBeNull();
    expect(verifyTotp(RFC_SECRET, '000000', now)).toBeNull();
    expect(verifyTotp(RFC_SECRET, 'abcdef', now)).toBeNull();
  });

  it('ignores spaces in the typed code', () => {
    expect(verifyTotp(RFC_SECRET, '005 924', 1234567890 * 1000)).not.toBeNull();
  });

  it('builds an otpauth link with an encoded account', () => {
    const uri = buildOtpAuthUri('ABC', 'a+b@example.com');
    expect(uri).toBe('otpauth://totp/Luc:a%2Bb%40example.com?secret=ABC&issuer=Luc');
  });

  it('encrypts secrets so they can only be read with the same server key', () => {
    const enc = encryptSecret('JBSWY3DPEHPK3PXP', 'server-secret-1');
    expect(enc).not.toContain('JBSWY3DPEHPK3PXP');
    expect(decryptSecret(enc, 'server-secret-1')).toBe('JBSWY3DPEHPK3PXP');
    expect(() => decryptSecret(enc, 'another-secret')).toThrow();
  });

  it('makes 10 distinct, readable recovery codes', () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(10);
    expect(new Set(codes).size).toBe(10);
    for (const c of codes) {
      expect(c).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}$/);
      expect(looksLikeRecoveryCode(c)).toBe(true);
      expect(hashRecoveryCode(c.toLowerCase().replace('-', ' '))).toBe(
        hashRecoveryCode(c),
      );
    }
    expect(looksLikeRecoveryCode('123456')).toBe(false);
  });
});

describe('qr', () => {
  it('produces a square matrix with finder patterns', () => {
    const m = encodeQr('hello');
    expect(m.length).toBe(21);
    // top-left finder: dark corner, light ring, dark core
    expect(m[0][0]).toBe(true);
    expect(m[1][1]).toBe(false);
    expect(m[3][3]).toBe(true);
  });

  it('grows with the text and rejects text that is too long', () => {
    expect(encodeQr('x'.repeat(100)).length).toBe(17 + 4 * 5);
    expect(() => encodeQr('x'.repeat(200))).toThrow();
  });

  it('renders an SVG', () => {
    expect(qrToSvg('hello')).toMatch(/^<svg[\s\S]*<\/svg>$/);
  });
});
