-- Additive non-destructive migration for multi-instance database-level idempotency & unique constraints
-- Preserves all existing orders, historical Razorpay records, and NULL Cashfree columns (PostgreSQL treats NULLs as distinct in UNIQUE indexes)

ALTER TABLE "custom_orders"
  ADD COLUMN IF NOT EXISTS "idempotencyKey" TEXT,
  ADD COLUMN IF NOT EXISTS "qrLockUntil" TIMESTAMP(3);

DROP INDEX IF EXISTS "custom_orders_cashfreeOrderId_idx";
DROP INDEX IF EXISTS "custom_orders_cashfreeLinkId_idx";

CREATE UNIQUE INDEX IF NOT EXISTS "custom_orders_idempotencyKey_key" ON "custom_orders"("idempotencyKey");
CREATE UNIQUE INDEX IF NOT EXISTS "custom_orders_cashfreeOrderId_key" ON "custom_orders"("cashfreeOrderId");
CREATE UNIQUE INDEX IF NOT EXISTS "custom_orders_cashfreeLinkId_key" ON "custom_orders"("cashfreeLinkId");
CREATE UNIQUE INDEX IF NOT EXISTS "custom_orders_cashfreePaymentId_key" ON "custom_orders"("cashfreePaymentId");
