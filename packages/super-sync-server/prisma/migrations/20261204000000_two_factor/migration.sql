-- Two-factor login with an authenticator app (TOTP). All columns are optional,
-- so accounts without 2FA are unaffected.
ALTER TABLE "users" ADD COLUMN "totp_secret_enc" TEXT;
ALTER TABLE "users" ADD COLUMN "totp_enabled_at" BIGINT;
ALTER TABLE "users" ADD COLUMN "totp_recovery_hashes" TEXT;
ALTER TABLE "users" ADD COLUMN "totp_last_step" BIGINT;
ALTER TABLE "users" ADD COLUMN "totp_failed_attempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "users" ADD COLUMN "totp_locked_until" BIGINT;
