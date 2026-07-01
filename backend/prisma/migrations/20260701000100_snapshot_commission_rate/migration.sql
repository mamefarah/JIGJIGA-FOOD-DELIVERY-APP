-- Add appliedCommissionRate to UnitEconomics so the rate used per order is
-- preserved even if a restaurant later updates their commissionRate.
-- Nullable with default 0 so existing rows are not broken.
ALTER TABLE "UnitEconomics"
  ADD COLUMN "appliedCommissionRate" DECIMAL(5, 4) NOT NULL DEFAULT 0;
