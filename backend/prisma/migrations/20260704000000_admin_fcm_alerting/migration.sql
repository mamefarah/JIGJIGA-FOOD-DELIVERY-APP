-- AlterTable
ALTER TABLE "User" ADD COLUMN     "fcmToken" TEXT;

-- AlterTable
ALTER TABLE "PaymentIntent" ADD COLUMN     "stuckAlertSentAt" TIMESTAMP(3);
