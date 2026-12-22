-- Phase 2 Final GST Compliance & Production-Readiness Additive Migration
-- Preserves all three prior migrations untouched and does not delete or alter existing data.
-- Adds:
--   1. Supplier registration type, shipping tax treatment, strict HSN flag, and e-invoicing applicability settings
--   2. HSN/SAC defaultUnit, source reference, effective date window, approval status & rate history
--   3. Manual payment confirmation audit columns & place-of-supply rule tracking on orders / custom_orders / invoices
--   4. Item-level credit tracking (creditedQuantity, creditedAmount, isShipping) on invoice_items
--   5. Credit note classification (creditNoteType, reversesGst) & private storage metadata
--   6. Persistent transactional outbox table: invoice_generation_jobs
--   7. Secure guest invoice token table (SHA-256 hashed): invoice_access_tokens
--   8. Immutable audit trail table: invoice_audit_logs

ALTER TABLE "company_gst_settings"
  ADD COLUMN IF NOT EXISTS "defaultDeliveryGstRate" DECIMAL(5,2),
  ADD COLUMN IF NOT EXISTS "defaultDeliveryPricingMode" TEXT NOT NULL DEFAULT 'EXCLUSIVE',
  ADD COLUMN IF NOT EXISTS "shippingTaxTreatment" TEXT NOT NULL DEFAULT 'COMPOSITE_PRINCIPAL',
  ADD COLUMN IF NOT EXISTS "registrationType" TEXT NOT NULL DEFAULT 'UNREGISTERED',
  ADD COLUMN IF NOT EXISTS "strictHsnEnforcement" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "aggregateAnnualTurnoverInr" DECIMAL(15,2),
  ADD COLUMN IF NOT EXISTS "eInvoiceApplicable" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "eInvoiceThresholdInr" DECIMAL(15,2) NOT NULL DEFAULT 50000000,
  ADD COLUMN IF NOT EXISTS "eWayBillThresholdInr" DECIMAL(12,2) NOT NULL DEFAULT 50000,
  ADD COLUMN IF NOT EXISTS "eInvoiceProviderStatus" TEXT NOT NULL DEFAULT 'NOT_CONFIGURED';

ALTER TABLE "hsn_sac_master"
  ADD COLUMN IF NOT EXISTS "defaultUnit" TEXT NOT NULL DEFAULT 'NOS',
  ADD COLUMN IF NOT EXISTS "sourceReference" TEXT,
  ADD COLUMN IF NOT EXISTS "effectiveFrom" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "effectiveTo" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "approvalStatus" TEXT NOT NULL DEFAULT 'APPROVED',
  ADD COLUMN IF NOT EXISTS "approvedBy" TEXT,
  ADD COLUMN IF NOT EXISTS "approvedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "rateHistoryJson" JSONB;

CREATE INDEX IF NOT EXISTS "hsn_sac_master_approvalStatus_idx" ON "hsn_sac_master"("approvalStatus");

ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "placeOfSupplyRule" TEXT,
  ADD COLUMN IF NOT EXISTS "shippingTaxTreatment" TEXT;

ALTER TABLE "custom_orders"
  ADD COLUMN IF NOT EXISTS "paymentVerificationSource" TEXT NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS "manualPaymentMethod" TEXT,
  ADD COLUMN IF NOT EXISTS "manualPaymentReference" TEXT,
  ADD COLUMN IF NOT EXISTS "manualPaymentAmount" DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS "manualPaymentDate" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "manualPaymentReason" TEXT,
  ADD COLUMN IF NOT EXISTS "manualPaymentEvidence" TEXT,
  ADD COLUMN IF NOT EXISTS "manualConfirmedBy" TEXT,
  ADD COLUMN IF NOT EXISTS "manualConfirmedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "placeOfSupplyRule" TEXT,
  ADD COLUMN IF NOT EXISTS "shippingTaxTreatment" TEXT;

ALTER TABLE "invoices"
  ADD COLUMN IF NOT EXISTS "pdfStorageProvider" TEXT,
  ADD COLUMN IF NOT EXISTS "pdfStorageBucket" TEXT,
  ADD COLUMN IF NOT EXISTS "paymentVerificationSource" TEXT,
  ADD COLUMN IF NOT EXISTS "placeOfSupplyRule" TEXT,
  ADD COLUMN IF NOT EXISTS "shippingTaxTreatment" TEXT,
  ADD COLUMN IF NOT EXISTS "eInvoiceStatus" TEXT NOT NULL DEFAULT 'NOT_APPLICABLE',
  ADD COLUMN IF NOT EXISTS "emailAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "emailIdempotencyKey" TEXT,
  ADD COLUMN IF NOT EXISTS "whatsappAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "whatsappIdempotencyKey" TEXT,
  ADD COLUMN IF NOT EXISTS "voidReason" TEXT,
  ADD COLUMN IF NOT EXISTS "voidedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "voidedBy" TEXT;

ALTER TABLE "invoice_items"
  ADD COLUMN IF NOT EXISTS "creditedQuantity" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "creditedAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "isShipping" BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE "credit_notes"
  ADD COLUMN IF NOT EXISTS "creditNoteType" TEXT NOT NULL DEFAULT 'GST_CREDIT_NOTE',
  ADD COLUMN IF NOT EXISTS "reversesGst" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS "pdfStorageProvider" TEXT,
  ADD COLUMN IF NOT EXISTS "pdfStorageBucket" TEXT,
  ADD COLUMN IF NOT EXISTS "pdfStoragePath" TEXT;

CREATE INDEX IF NOT EXISTS "credit_notes_creditNoteType_idx" ON "credit_notes"("creditNoteType");

CREATE TABLE IF NOT EXISTS "invoice_generation_jobs" (
  "id" TEXT NOT NULL,
  "jobType" TEXT NOT NULL,
  "orderId" TEXT,
  "customOrderId" TEXT,
  "trigger" TEXT NOT NULL DEFAULT 'PAYMENT_VERIFIED',
  "paymentReference" TEXT,
  "publicOrigin" TEXT,
  "status" TEXT NOT NULL DEFAULT 'PENDING',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "maxAttempts" INTEGER NOT NULL DEFAULT 5,
  "nextRetryAt" TIMESTAMP(3),
  "leaseExpiresAt" TIMESTAMP(3),
  "claimedBy" TEXT,
  "lastError" TEXT,
  "invoiceId" TEXT,
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "invoice_generation_jobs_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "invoice_generation_jobs_orderId_key" ON "invoice_generation_jobs"("orderId");
CREATE UNIQUE INDEX IF NOT EXISTS "invoice_generation_jobs_customOrderId_key" ON "invoice_generation_jobs"("customOrderId");
CREATE INDEX IF NOT EXISTS "invoice_generation_jobs_status_nextRetryAt_idx" ON "invoice_generation_jobs"("status", "nextRetryAt");
CREATE INDEX IF NOT EXISTS "invoice_generation_jobs_leaseExpiresAt_idx" ON "invoice_generation_jobs"("leaseExpiresAt");
CREATE INDEX IF NOT EXISTS "invoice_generation_jobs_createdAt_idx" ON "invoice_generation_jobs"("createdAt" DESC);

CREATE TABLE IF NOT EXISTS "invoice_access_tokens" (
  "id" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "tokenHash" TEXT NOT NULL,
  "label" TEXT,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "revokedAt" TIMESTAMP(3),
  "revokedBy" TEXT,
  "accessCount" INTEGER NOT NULL DEFAULT 0,
  "lastAccessedAt" TIMESTAMP(3),
  "createdBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "invoice_access_tokens_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "invoice_access_tokens_tokenHash_key" ON "invoice_access_tokens"("tokenHash");
CREATE INDEX IF NOT EXISTS "invoice_access_tokens_invoiceId_idx" ON "invoice_access_tokens"("invoiceId");
CREATE INDEX IF NOT EXISTS "invoice_access_tokens_expiresAt_idx" ON "invoice_access_tokens"("expiresAt");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoice_access_tokens_invoiceId_fkey') THEN
    ALTER TABLE "invoice_access_tokens"
      ADD CONSTRAINT "invoice_access_tokens_invoiceId_fkey"
      FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "invoice_audit_logs" (
  "id" TEXT NOT NULL,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "actorId" TEXT,
  "actorEmail" TEXT,
  "reason" TEXT,
  "metadata" JSONB,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "invoice_audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "invoice_audit_logs_entityType_entityId_idx" ON "invoice_audit_logs"("entityType", "entityId");
CREATE INDEX IF NOT EXISTS "invoice_audit_logs_createdAt_idx" ON "invoice_audit_logs"("createdAt" DESC);
