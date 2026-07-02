-- Add durable retry / lease fields to WebhookEvent.
-- All columns are nullable or defaulted: safe, non-destructive, reversible
-- (rollback: drop the five columns and the index).

ALTER TABLE "WebhookEvent" ADD COLUMN "retryCount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "WebhookEvent" ADD COLUMN "nextRetryAt" TIMESTAMP(3);
ALTER TABLE "WebhookEvent" ADD COLUMN "processingStartedAt" TIMESTAMP(3);
ALTER TABLE "WebhookEvent" ADD COLUMN "leaseExpiresAt" TIMESTAMP(3);
ALTER TABLE "WebhookEvent" ADD COLUMN "lastAttemptAt" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "WebhookEvent_processingStatus_nextRetryAt_idx" ON "WebhookEvent"("processingStatus", "nextRetryAt");
