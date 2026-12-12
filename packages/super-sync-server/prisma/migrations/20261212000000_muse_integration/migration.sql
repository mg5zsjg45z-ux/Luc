-- Read-only Muse integration: one revocable token per user (hash only) and the
-- small task digest the app pushes while the integration is on. New tables only.
CREATE TABLE "muse_tokens" (
  "user_id" INTEGER NOT NULL,
  "token_hash" TEXT NOT NULL,
  "created_at" BIGINT NOT NULL,
  "last_used_at" BIGINT,
  CONSTRAINT "muse_tokens_pkey" PRIMARY KEY ("user_id"),
  CONSTRAINT "muse_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE TABLE "muse_digests" (
  "user_id" INTEGER NOT NULL,
  "data" JSONB NOT NULL,
  "updated_at" BIGINT NOT NULL,
  CONSTRAINT "muse_digests_pkey" PRIMARY KEY ("user_id"),
  CONSTRAINT "muse_digests_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);
