-- Logical-key idempotency + lease fencing for WebhookEvent.
-- Additive and reversible (rollback: drop the two columns and the unique index).
-- logicalEventKey is nullable so legacy rows are unaffected; Postgres unique
-- indexes permit multiple NULLs.

ALTER TABLE "WebhookEvent" ADD COLUMN "logicalEventKey" TEXT;
ALTER TABLE "WebhookEvent" ADD COLUMN "leaseToken" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "WebhookEvent_provider_logicalEventKey_key" ON "WebhookEvent"("provider", "logicalEventKey");
