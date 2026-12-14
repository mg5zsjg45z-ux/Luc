-- Muse write access: separate read/write tokens and a queue of task
-- commands the app applies and acks. Existing tokens become tasks:read.
ALTER TABLE "muse_tokens" ADD COLUMN "scope" TEXT NOT NULL DEFAULT 'tasks:read';
ALTER TABLE "muse_tokens" DROP CONSTRAINT "muse_tokens_pkey";
ALTER TABLE "muse_tokens" ADD CONSTRAINT "muse_tokens_pkey" PRIMARY KEY ("user_id", "scope");

CREATE TABLE "muse_commands" (
  "id" TEXT NOT NULL,
  "user_id" INTEGER NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "payload_hash" TEXT NOT NULL,
  "type" TEXT NOT NULL,
  "target_task_id" TEXT,
  "result_task_id" TEXT,
  "payload" JSONB NOT NULL,
  "status" TEXT NOT NULL,
  "reason" TEXT,
  "created_at" BIGINT NOT NULL,
  "expires_at" BIGINT NOT NULL,
  "applied_at" BIGINT,
  CONSTRAINT "muse_commands_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "muse_commands_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "muse_commands_user_id_idempotency_key_key" ON "muse_commands"("user_id", "idempotency_key");
CREATE INDEX "muse_commands_user_id_status_created_at_idx" ON "muse_commands"("user_id", "status", "created_at");
