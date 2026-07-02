-- AlterEnum
ALTER TYPE "KillSwitchFeature" ADD VALUE 'PAYMENT';

-- AlterTable
ALTER TABLE "PaymentIntent" ADD COLUMN     "failureCode" TEXT,
ADD COLUMN     "failureMessage" TEXT,
ADD COLUMN     "merchantReference" TEXT,
ADD COLUMN     "provider" TEXT,
ADD COLUMN     "providerMode" TEXT,
ADD COLUMN     "webhookProcessedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "UnitEconomics" DROP COLUMN "ebirrTransactionCost",
ADD COLUMN     "paymentProviderCost" DECIMAL(10,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "WebhookEvent" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "eventType" TEXT,
    "merchantRef" TEXT,
    "providerRef" TEXT,
    "payloadHash" TEXT NOT NULL,
    "signatureValid" BOOLEAN NOT NULL DEFAULT false,
    "processingStatus" TEXT NOT NULL DEFAULT 'PENDING',
    "processedAt" TIMESTAMP(3),
    "processingError" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WebhookEvent_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "WebhookEvent_merchantRef_idx" ON "WebhookEvent"("merchantRef");

-- CreateIndex
CREATE UNIQUE INDEX "WebhookEvent_provider_payloadHash_key" ON "WebhookEvent"("provider", "payloadHash");

-- CreateIndex
CREATE UNIQUE INDEX "PaymentIntent_merchantReference_key" ON "PaymentIntent"("merchantReference");

-- CreateIndex
CREATE INDEX "PaymentIntent_merchantReference_idx" ON "PaymentIntent"("merchantReference");
