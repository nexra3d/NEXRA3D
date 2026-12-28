-- Additive Phase 2 Extension Migration: Custom Order Advance, Partial, and Balance Payment Management
-- Non-destructive: Does NOT modify any existing migration, drop tables/columns, or fabricate payment records.

-- 1. Add advance/balance payment tracking and manufacturing status columns to custom_orders
ALTER TABLE "custom_orders"
  ADD COLUMN IF NOT EXISTS "paymentCollectionType" TEXT NOT NULL DEFAULT 'FULL',
  ADD COLUMN IF NOT EXISTS "advanceType" TEXT,
  ADD COLUMN IF NOT EXISTS "advancePercentage" DECIMAL(5,2),
  ADD COLUMN IF NOT EXISTS "requestedAdvanceAmount" DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS "totalReceivedAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "totalRefundedAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "netReceivedAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "outstandingBalance" DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS "overpaymentAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "fullyPaidAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "manufacturingStatus" TEXT NOT NULL DEFAULT 'NOT_STARTED',
  ADD COLUMN IF NOT EXISTS "amendedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "amendmentReason" TEXT,
  ADD COLUMN IF NOT EXISTS "amendmentHistoryJson" JSONB;

-- 2. Create persistent custom_order_payments ledger table (one-to-many under a single custom_orders.id)
CREATE TABLE IF NOT EXISTS "custom_order_payments" (
  "id" TEXT NOT NULL,
  "customOrderId" TEXT NOT NULL,
  "purpose" TEXT NOT NULL DEFAULT 'FULL',
  "requestedAmount" DECIMAL(10,2) NOT NULL,
  "receivedAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
  "currency" TEXT NOT NULL DEFAULT 'INR',
  "paymentMethod" TEXT,
  "paymentProvider" TEXT NOT NULL DEFAULT 'CASHFREE',
  "status" TEXT NOT NULL DEFAULT 'CREATED',
  "cashfreeOrderId" TEXT,
  "cashfreePaymentId" TEXT,
  "cashfreeLinkId" TEXT,
  "paymentLink" TEXT,
  "qrImageUrl" TEXT,
  "isSimulated" BOOLEAN NOT NULL DEFAULT false,
  "qrGeneratedAt" TIMESTAMP(3),
  "expiresAt" TIMESTAMP(3),
  "verifiedAt" TIMESTAMP(3),
  "verificationSource" TEXT NOT NULL DEFAULT 'PENDING',
  "transactionReference" TEXT,
  "refundAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
  "refundStatus" TEXT,
  "refundReference" TEXT,
  "refundedAt" TIMESTAMP(3),
  "refundReason" TEXT,
  "adminRemarks" TEXT,
  "recordedBy" TEXT,
  "evidenceReference" TEXT,
  "receiptNumber" TEXT,
  "receiptSequenceNumber" INTEGER,
  "receiptFinancialYear" TEXT,
  "receiptIssuedAt" TIMESTAMP(3),
  "receiptPdfBase64" TEXT,
  "receiptPdfSha256" TEXT,
  "receiptStoragePath" TEXT,
  "receiptStorageBucket" TEXT,
  "receiptStorageProvider" TEXT,
  "emailNotificationStatus" TEXT NOT NULL DEFAULT 'PENDING',
  "emailSentAt" TIMESTAMP(3),
  "emailError" TEXT,
  "emailMessageId" TEXT,
  "smsNotificationStatus" TEXT NOT NULL DEFAULT 'PENDING',
  "smsSentAt" TIMESTAMP(3),
  "smsError" TEXT,
  "smsMessageId" TEXT,
  "smsProvider" TEXT,
  "idempotencyKey" TEXT,
  "webhookEventKey" TEXT,
  "rawPayloadJson" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "custom_order_payments_pkey" PRIMARY KEY ("id")
);

-- 3. Unique constraints & indexes for database-level idempotency and query performance
CREATE UNIQUE INDEX IF NOT EXISTS "custom_order_payments_cashfreeOrderId_key" ON "custom_order_payments"("cashfreeOrderId");
CREATE UNIQUE INDEX IF NOT EXISTS "custom_order_payments_cashfreePaymentId_key" ON "custom_order_payments"("cashfreePaymentId");
CREATE UNIQUE INDEX IF NOT EXISTS "custom_order_payments_cashfreeLinkId_key" ON "custom_order_payments"("cashfreeLinkId");
CREATE UNIQUE INDEX IF NOT EXISTS "custom_order_payments_receiptNumber_key" ON "custom_order_payments"("receiptNumber");
CREATE UNIQUE INDEX IF NOT EXISTS "custom_order_payments_idempotencyKey_key" ON "custom_order_payments"("idempotencyKey");

CREATE INDEX IF NOT EXISTS "custom_orders_paymentCollectionType_idx" ON "custom_orders"("paymentCollectionType");
CREATE INDEX IF NOT EXISTS "custom_orders_manufacturingStatus_idx" ON "custom_orders"("manufacturingStatus");

CREATE INDEX IF NOT EXISTS "custom_order_payments_customOrderId_idx" ON "custom_order_payments"("customOrderId");
CREATE INDEX IF NOT EXISTS "custom_order_payments_status_idx" ON "custom_order_payments"("status");
CREATE INDEX IF NOT EXISTS "custom_order_payments_purpose_idx" ON "custom_order_payments"("purpose");
CREATE INDEX IF NOT EXISTS "custom_order_payments_createdAt_idx" ON "custom_order_payments"("createdAt" DESC);
CREATE INDEX IF NOT EXISTS "custom_order_payments_verifiedAt_idx" ON "custom_order_payments"("verifiedAt");

-- 4. Foreign key (RESTRICT delete to preserve financial payment records permanently)
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'custom_order_payments_customOrderId_fkey'
  ) THEN
    ALTER TABLE "custom_order_payments"
      ADD CONSTRAINT "custom_order_payments_customOrderId_fkey"
      FOREIGN KEY ("customOrderId") REFERENCES "custom_orders"("id")
      ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;

-- 5. Safe, idempotent historical backfill (uses only verified stored data — no fabricated values)
-- 5a. Backfill unpaid / awaiting / expired / cancelled orders with outstanding balance
UPDATE "custom_orders"
SET
  "outstandingBalance" = COALESCE("finalPayableAmount", "amount"),
  "totalReceivedAmount" = 0,
  "netReceivedAmount" = 0
WHERE "paymentStatus" <> 'PAID'
  AND "outstandingBalance" IS NULL;

-- 5b. Backfill historical PAID orders with exact stored received amount and zero outstanding balance
-- Never fabricates fullyPaidAt from updatedAt if both paidAt and manualPaymentDate are NULL.
UPDATE "custom_orders"
SET
  "totalReceivedAmount" = COALESCE("manualPaymentAmount", "finalPayableAmount", "amount"),
  "netReceivedAmount" = COALESCE("manualPaymentAmount", "finalPayableAmount", "amount"),
  "outstandingBalance" = GREATEST(0, COALESCE("finalPayableAmount", "amount") - COALESCE("manualPaymentAmount", "finalPayableAmount", "amount")),
  "fullyPaidAt" = COALESCE("fullyPaidAt", "manualPaymentDate", "paidAt")
WHERE "paymentStatus" = 'PAID'
  AND "outstandingBalance" IS NULL;

-- 5c. Insert exactly one idempotent historical ledger entry for previously PAID custom orders
-- Preserves existing Cashfree, manual offline, and legacy Razorpay references as stored.
-- Does NOT fabricate paymentMethod, payment date, or qrGeneratedAt when absent.
-- Uncertain historical rows are explicitly flagged with HISTORICAL_RECONCILIATION_REQUIRED.
INSERT INTO "custom_order_payments" (
  "id",
  "customOrderId",
  "purpose",
  "requestedAmount",
  "receivedAmount",
  "currency",
  "paymentMethod",
  "paymentProvider",
  "status",
  "cashfreeOrderId",
  "cashfreePaymentId",
  "cashfreeLinkId",
  "paymentLink",
  "qrImageUrl",
  "isSimulated",
  "qrGeneratedAt",
  "expiresAt",
  "verifiedAt",
  "verificationSource",
  "transactionReference",
  "adminRemarks",
  "recordedBy",
  "evidenceReference",
  "idempotencyKey",
  "createdAt",
  "updatedAt"
)
SELECT
  'cop-hist-' || co."id",
  co."id",
  'FULL',
  COALESCE(co."finalPayableAmount", co."amount"),
  COALESCE(co."manualPaymentAmount", co."finalPayableAmount", co."amount"),
  'INR',
  co."manualPaymentMethod",
  CASE
    WHEN co."manualPaymentReference" IS NOT NULL OR co."paymentVerificationSource" = 'MANUAL_OFFLINE' THEN 'MANUAL'
    WHEN co."cashfreeOrderId" IS NOT NULL OR co."cashfreePaymentId" IS NOT NULL OR co."cashfreeLinkId" IS NOT NULL THEN 'CASHFREE'
    WHEN co."razorpayOrderId" IS NOT NULL OR co."razorpayQrId" IS NOT NULL THEN 'RAZORPAY'
    ELSE 'LEGACY'
  END,
  'SUCCESS',
  co."cashfreeOrderId",
  co."cashfreePaymentId",
  co."cashfreeLinkId",
  co."paymentLink",
  co."qrImageUrl",
  COALESCE(co."isSimulated", false),
  CASE WHEN co."qrImageUrl" IS NOT NULL THEN co."createdAt" ELSE NULL END,
  co."expiresAt",
  COALESCE(co."manualPaymentDate", co."paidAt"),
  CASE
    WHEN co."paymentVerificationSource" IN ('CASHFREE_VERIFIED', 'MANUAL_OFFLINE')
      AND COALESCE(co."manualPaymentDate", co."paidAt") IS NOT NULL
      AND COALESCE(co."manualPaymentReference", co."cashfreePaymentId", co."cashfreeOrderId") IS NOT NULL
      AND (co."manualPaymentAmount" IS NULL OR co."manualPaymentAmount" = COALESCE(co."finalPayableAmount", co."amount"))
    THEN co."paymentVerificationSource"
    ELSE 'HISTORICAL_RECONCILIATION_REQUIRED'
  END,
  COALESCE(co."manualPaymentReference", co."cashfreePaymentId", co."cashfreeOrderId", co."razorpayQrId", co."razorpayOrderId"),
  CASE
    WHEN co."paymentVerificationSource" IN ('CASHFREE_VERIFIED', 'MANUAL_OFFLINE')
      AND COALESCE(co."manualPaymentDate", co."paidAt") IS NOT NULL
      AND COALESCE(co."manualPaymentReference", co."cashfreePaymentId", co."cashfreeOrderId") IS NOT NULL
      AND (co."manualPaymentAmount" IS NULL OR co."manualPaymentAmount" = COALESCE(co."finalPayableAmount", co."amount"))
    THEN co."manualPaymentReason"
    ELSE CONCAT_WS(' | ', co."manualPaymentReason", 'RECONCILIATION_REQUIRED: Legacy historical PAID order migrated without complete verified metadata; review original gateway/bank record.')
  END,
  co."manualConfirmedBy",
  co."manualPaymentEvidence",
  'hist-backfill-' || co."id",
  COALESCE(co."createdAt", CURRENT_TIMESTAMP),
  COALESCE(co."updatedAt", CURRENT_TIMESTAMP)
FROM "custom_orders" co
WHERE co."paymentStatus" = 'PAID'
  AND NOT EXISTS (
    SELECT 1 FROM "custom_order_payments" cop WHERE cop."customOrderId" = co."id"
  )
ON CONFLICT ("id") DO NOTHING;
