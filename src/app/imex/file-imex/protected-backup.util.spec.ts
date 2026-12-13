import {
  isBackupPasswordValid,
  isProtectedBackup,
  protectBackup,
  PROTECTED_BACKUP_PREFIX,
  unprotectBackup,
} from './protected-backup.util';

describe('protected manual backup', () => {
  const password = 'frase exclusiva de teste';
  const data = JSON.stringify({
    pluginUserData: [{ id: 'luc-finance:cfg', data: 'segredo' }],
  });

  it('rejects PINs and blank passwords', () => {
    expect(isBackupPasswordValid('1234')).toBeFalse();
    expect(isBackupPasswordValid('            ')).toBeFalse();
    expect(isBackupPasswordValid(password)).toBeTrue();
  });

  it('preserves the original backup and encrypts with a fresh IV', async () => {
    const encrypted = await protectBackup(data, password);
    const other = await protectBackup(data, password);
    expect(isProtectedBackup(encrypted)).toBeTrue();
    expect(encrypted).not.toContain('luc-finance');
    expect(other).not.toBe(encrypted);
    expect(await unprotectBackup(encrypted, password)).toBe(data);
  }, 30000);

  it('fails closed on invalid passwords, plaintext or altered ciphertext', async () => {
    const encrypted = await protectBackup(data, password);
    const offset = PROTECTED_BACKUP_PREFIX.length + 48;
    const changed =
      encrypted.slice(0, offset) +
      (encrypted[offset] === 'A' ? 'B' : 'A') +
      encrypted.slice(offset + 1);
    await expectAsync(unprotectBackup(encrypted, 'outra senha de teste')).toBeRejected();
    await expectAsync(unprotectBackup(changed, password)).toBeRejected();
    await expectAsync(unprotectBackup(data, password)).toBeRejected();
    await expectAsync(protectBackup(data, '1234')).toBeRejected();
  }, 30000);
});
