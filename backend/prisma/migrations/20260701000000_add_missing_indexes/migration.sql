-- Add indexes for common FoodOrder query patterns:
-- (customerId, status): customer's own orders filtered by status
CREATE INDEX "FoodOrder_customerId_status_idx" ON "FoodOrder"("customerId", "status");
-- (riderId, status): rider's active/history orders
CREATE INDEX "FoodOrder_riderId_status_idx" ON "FoodOrder"("riderId", "status");
-- (status, createdAt): admin all-orders view ordered by time
CREATE INDEX "FoodOrder_status_createdAt_idx" ON "FoodOrder"("status", "createdAt");

-- Add indexes for AuditLog query patterns:
-- orderId: fetch audit trail for a specific order
CREATE INDEX "AuditLog_orderId_idx" ON "AuditLog"("orderId");
-- (actorId, createdAt): suspicious-refund detection queries by admin+date
CREATE INDEX "AuditLog_actorId_createdAt_idx" ON "AuditLog"("actorId", "createdAt");
