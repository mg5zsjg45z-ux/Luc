import { decrypt, encrypt } from '@sp/sync-core';

export const PROTECTED_BACKUP_PREFIX = 'LUC-ENCRYPTED-BACKUP-V1\n';
const MAX_PASSWORD_LENGTH = 1024;

export const isBackupPasswordValid = (password: string): boolean =>
  password.trim().length >= 12 && password.length <= MAX_PASSWORD_LENGTH;

export const isProtectedBackup = (data: string): boolean =>
  data.startsWith(PROTECTED_BACKUP_PREFIX);

export const protectBackup = async (json: string, password: string): Promise<string> => {
  if (!isBackupPasswordValid(password)) throw new Error('Invalid backup password');
  // Existing Argon2id + AES-GCM implementation; no plaintext fallback.
  return PROTECTED_BACKUP_PREFIX + (await encrypt(json, password));
};

export const unprotectBackup = async (
  data: string,
  password: string,
): Promise<string> => {
  if (!isProtectedBackup(data) || !isBackupPasswordValid(password)) {
    throw new Error('Invalid protected backup');
  }
  return decrypt(data.slice(PROTECTED_BACKUP_PREFIX.length).trim(), password);
};
