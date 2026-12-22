-- Phase 2 Additive Non-Destructive Migration
-- Company GST Settings, HSN/SAC Master, Atomic Invoice Numbering, Invoices, Invoice Items, Credit Notes,
-- and optional HSN/SAC & B2B/B2C billing columns on existing tables.
-- Does NOT modify or reset any existing records or previously applied migrations.

CREATE TABLE IF NOT EXISTS "company_gst_settings" (
  "id" TEXT NOT NULL DEFAULT 'default',
  "key" TEXT NOT NULL DEFAULT 'default',
  "legalName" TEXT NOT NULL DEFAULT 'NEXRA 3D',
  "tradeName" TEXT DEFAULT 'NEXRA 3D',
  "gstin" TEXT,
  "pan" TEXT,
  "state" TEXT NOT NULL DEFAULT 'Telangana',
  "stateCode" TEXT DEFAULT '36',
  "addressLine1" TEXT NOT NULL DEFAULT 'Flat No - 202, Road No 10, ALEAP Industrial Area, Pragati Nagar',
  "addressLine2" TEXT,
  "city" TEXT NOT NULL DEFAULT 'Hyderabad',
  "pincode" TEXT NOT NULL DEFAULT '500090',
  "country" TEXT NOT NULL DEFAULT 'India',
  "phone" TEXT,
  "email" TEXT,
  "website" TEXT DEFAULT 'https://nexra3d.in',
  "bankName" TEXT,
  "bankAccountNumber" TEXT,
  "bankIfsc" TEXT,
  "bankBranch" TEXT,
  "upiId" TEXT,
  "invoicePrefix" TEXT NOT NULL DEFAULT 'N3D',
  "creditNotePrefix" TEXT NOT NULL DEFAULT 'CN',
  "invoiceStartSequence" INTEGER NOT NULL DEFAULT 1,
  "creditNoteStartSequence" INTEGER NOT NULL DEFAULT 1,
  "invoiceIssuanceTiming" TEXT NOT NULL DEFAULT 'ON_PAYMENT',
  "defaultDeliverySacCode" TEXT,
  "defaultGstMode" TEXT NOT NULL DEFAULT 'EXCLUSIVE',
  "termsAndConditions" TEXT,
  "declarationText" TEXT,
  "authorizedSignatoryName" TEXT,
  "signatoryDesignation" TEXT,
  "logoUrl" TEXT,
  "updatedBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "company_gst_settings_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "company_gst_settings_key_key" ON "company_gst_settings"("key");

CREATE TABLE IF NOT EXISTS "hsn_sac_master" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "codeType" TEXT NOT NULL DEFAULT 'HSN',
  "description" TEXT NOT NULL,
  "gstRate" DECIMAL(5,2) NOT NULL,
  "cessRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "hsn_sac_master_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "hsn_sac_master_code_key" ON "hsn_sac_master"("code");
CREATE INDEX IF NOT EXISTS "hsn_sac_master_codeType_idx" ON "hsn_sac_master"("codeType");
CREATE INDEX IF NOT EXISTS "hsn_sac_master_isActive_idx" ON "hsn_sac_master"("isActive");

CREATE TABLE IF NOT EXISTS "invoice_sequences" (
  "id" TEXT NOT NULL,
  "docType" TEXT NOT NULL,
  "financialYear" TEXT NOT NULL,
  "prefix" TEXT NOT NULL,
  "lastNumber" INTEGER NOT NULL DEFAULT 0,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "invoice_sequences_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "invoice_sequences_docType_financialYear_key" ON "invoice_sequences"("docType", "financialYear");

ALTER TABLE "products"
  ADD COLUMN IF NOT EXISTS "hsnSacId" TEXT,
  ADD COLUMN IF NOT EXISTS "hsnSacCode" TEXT,
  ADD COLUMN IF NOT EXISTS "gstMode" TEXT;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'products_hsnSacId_fkey') THEN
    ALTER TABLE "products"
      ADD CONSTRAINT "products_hsnSacId_fkey"
      FOREIGN KEY ("hsnSacId") REFERENCES "hsn_sac_master"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "customerBillingType" TEXT NOT NULL DEFAULT 'B2C',
  ADD COLUMN IF NOT EXISTS "customerLegalName" TEXT,
  ADD COLUMN IF NOT EXISTS "customerGstin" TEXT,
  ADD COLUMN IF NOT EXISTS "billingState" TEXT,
  ADD COLUMN IF NOT EXISTS "billingPincode" TEXT;

ALTER TABLE "order_items"
  ADD COLUMN IF NOT EXISTS "hsnSacCode" TEXT,
  ADD COLUMN IF NOT EXISTS "gstRate" DECIMAL(5,2),
  ADD COLUMN IF NOT EXISTS "taxableAmount" DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS "gstAmount" DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS "cgstAmount" DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS "sgstAmount" DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS "igstAmount" DECIMAL(10,2);

ALTER TABLE "custom_orders"
  ADD COLUMN IF NOT EXISTS "hsnSacId" TEXT,
  ADD COLUMN IF NOT EXISTS "hsnSacCode" TEXT,
  ADD COLUMN IF NOT EXISTS "customerBillingType" TEXT NOT NULL DEFAULT 'B2C',
  ADD COLUMN IF NOT EXISTS "customerLegalName" TEXT,
  ADD COLUMN IF NOT EXISTS "customerGstin" TEXT,
  ADD COLUMN IF NOT EXISTS "billingAddressLine1" TEXT,
  ADD COLUMN IF NOT EXISTS "billingAddressLine2" TEXT,
  ADD COLUMN IF NOT EXISTS "billingCity" TEXT,
  ADD COLUMN IF NOT EXISTS "billingState" TEXT,
  ADD COLUMN IF NOT EXISTS "billingPincode" TEXT,
  ADD COLUMN IF NOT EXISTS "itemsJson" JSONB;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'custom_orders_hsnSacId_fkey') THEN
    ALTER TABLE "custom_orders"
      ADD CONSTRAINT "custom_orders_hsnSacId_fkey"
      FOREIGN KEY ("hsnSacId") REFERENCES "hsn_sac_master"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "invoices" (
  "id" TEXT NOT NULL,
  "invoiceNumber" TEXT NOT NULL,
  "sequenceNumber" INTEGER NOT NULL,
  "financialYear" TEXT NOT NULL,
  "sourceType" TEXT NOT NULL,
  "orderId" TEXT,
  "customOrderId" TEXT,
  "userId" TEXT,
  "status" TEXT NOT NULL DEFAULT 'ISSUED',
  "invoiceType" TEXT NOT NULL DEFAULT 'TAX_INVOICE',
  "supplyType" TEXT NOT NULL DEFAULT 'B2C',
  "reverseCharge" BOOLEAN NOT NULL DEFAULT false,
  "issueDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "paymentDate" TIMESTAMP(3),
  "paymentReference" TEXT,
  "paymentMethod" TEXT,
  "supplierSnapshot" JSONB NOT NULL,
  "customerSnapshot" JSONB NOT NULL,
  "placeOfSupplyState" TEXT NOT NULL,
  "placeOfSupplyCode" TEXT,
  "isIntraState" BOOLEAN NOT NULL DEFAULT true,
  "gstMode" TEXT NOT NULL DEFAULT 'EXCLUSIVE',
  "subtotalAmount" DECIMAL(12,2) NOT NULL,
  "discountAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "deliveryCharges" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "deliverySacCode" TEXT,
  "deliveryGstRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "deliveryGstAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "taxableAmount" DECIMAL(12,2) NOT NULL,
  "cgstAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "sgstAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "igstAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "cessAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "totalGstAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "roundOffAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
  "totalAmount" DECIMAL(12,2) NOT NULL,
  "amountInWords" TEXT,
  "hsnSummary" JSONB NOT NULL,
  "pdfStoragePath" TEXT,
  "pdfBase64" TEXT,
  "pdfSha256" TEXT,
  "pdfSizeBytes" INTEGER,
  "emailNotificationStatus" TEXT NOT NULL DEFAULT 'PENDING',
  "emailSentAt" TIMESTAMP(3),
  "emailMessageId" TEXT,
  "emailError" TEXT,
  "whatsappNotificationStatus" TEXT NOT NULL DEFAULT 'PENDING',
  "whatsappSentAt" TIMESTAMP(3),
  "whatsappMessageId" TEXT,
  "whatsappProvider" TEXT,
  "whatsappError" TEXT,
  "notes" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "invoices_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "invoices_invoiceNumber_key" ON "invoices"("invoiceNumber");
CREATE UNIQUE INDEX IF NOT EXISTS "invoices_orderId_key" ON "invoices"("orderId");
CREATE UNIQUE INDEX IF NOT EXISTS "invoices_customOrderId_key" ON "invoices"("customOrderId");
CREATE INDEX IF NOT EXISTS "invoices_financialYear_idx" ON "invoices"("financialYear");
CREATE INDEX IF NOT EXISTS "invoices_supplyType_idx" ON "invoices"("supplyType");
CREATE INDEX IF NOT EXISTS "invoices_sourceType_idx" ON "invoices"("sourceType");
CREATE INDEX IF NOT EXISTS "invoices_status_idx" ON "invoices"("status");
CREATE INDEX IF NOT EXISTS "invoices_userId_idx" ON "invoices"("userId");
CREATE INDEX IF NOT EXISTS "invoices_issueDate_idx" ON "invoices"("issueDate" DESC);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoices_orderId_fkey') THEN
    ALTER TABLE "invoices"
      ADD CONSTRAINT "invoices_orderId_fkey"
      FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoices_customOrderId_fkey') THEN
    ALTER TABLE "invoices"
      ADD CONSTRAINT "invoices_customOrderId_fkey"
      FOREIGN KEY ("customOrderId") REFERENCES "custom_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "invoice_items" (
  "id" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "productId" TEXT,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "hsnSacCode" TEXT,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "unit" TEXT NOT NULL DEFAULT 'NOS',
  "unitPrice" DECIMAL(12,2) NOT NULL,
  "grossAmount" DECIMAL(12,2) NOT NULL,
  "discountAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "taxableAmount" DECIMAL(12,2) NOT NULL,
  "gstRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "cgstRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "cgstAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "sgstRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "sgstAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "igstRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "igstAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "cessRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "cessAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "totalGstAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "lineTotal" DECIMAL(12,2) NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "invoice_items_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "invoice_items_invoiceId_idx" ON "invoice_items"("invoiceId");
CREATE INDEX IF NOT EXISTS "invoice_items_hsnSacCode_idx" ON "invoice_items"("hsnSacCode");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'invoice_items_invoiceId_fkey') THEN
    ALTER TABLE "invoice_items"
      ADD CONSTRAINT "invoice_items_invoiceId_fkey"
      FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE CASCADE ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "credit_notes" (
  "id" TEXT NOT NULL,
  "creditNoteNumber" TEXT NOT NULL,
  "sequenceNumber" INTEGER NOT NULL,
  "financialYear" TEXT NOT NULL,
  "invoiceId" TEXT NOT NULL,
  "orderId" TEXT,
  "customOrderId" TEXT,
  "userId" TEXT,
  "reason" TEXT NOT NULL,
  "reasonDetails" TEXT,
  "issueDate" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "refundReference" TEXT,
  "isFullReversal" BOOLEAN NOT NULL DEFAULT false,
  "supplierSnapshot" JSONB NOT NULL,
  "customerSnapshot" JSONB NOT NULL,
  "placeOfSupplyState" TEXT NOT NULL,
  "isIntraState" BOOLEAN NOT NULL DEFAULT true,
  "taxableAmount" DECIMAL(12,2) NOT NULL,
  "cgstAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "sgstAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "igstAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "cessAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "totalGstAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
  "totalAmount" DECIMAL(12,2) NOT NULL,
  "amountInWords" TEXT,
  "hsnSummary" JSONB NOT NULL,
  "itemsJson" JSONB NOT NULL,
  "pdfBase64" TEXT,
  "pdfSha256" TEXT,
  "pdfSizeBytes" INTEGER,
  "emailNotificationStatus" TEXT NOT NULL DEFAULT 'PENDING',
  "emailSentAt" TIMESTAMP(3),
  "emailMessageId" TEXT,
  "emailError" TEXT,
  "createdBy" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "credit_notes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "credit_notes_creditNoteNumber_key" ON "credit_notes"("creditNoteNumber");
CREATE INDEX IF NOT EXISTS "credit_notes_invoiceId_idx" ON "credit_notes"("invoiceId");
CREATE INDEX IF NOT EXISTS "credit_notes_financialYear_idx" ON "credit_notes"("financialYear");
CREATE INDEX IF NOT EXISTS "credit_notes_orderId_idx" ON "credit_notes"("orderId");
CREATE INDEX IF NOT EXISTS "credit_notes_customOrderId_idx" ON "credit_notes"("customOrderId");
CREATE INDEX IF NOT EXISTS "credit_notes_userId_idx" ON "credit_notes"("userId");
CREATE INDEX IF NOT EXISTS "credit_notes_issueDate_idx" ON "credit_notes"("issueDate" DESC);

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'credit_notes_invoiceId_fkey') THEN
    ALTER TABLE "credit_notes"
      ADD CONSTRAINT "credit_notes_invoiceId_fkey"
      FOREIGN KEY ("invoiceId") REFERENCES "invoices"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
  END IF;
END $$;
