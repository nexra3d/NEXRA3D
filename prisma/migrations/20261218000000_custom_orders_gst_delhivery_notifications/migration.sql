-- Non-destructive migration for Custom Orders GST, Delivery/Package Details, Cashfree Tracking, Notifications, Order GST breakdown, and Cashfree Webhook Idempotency

ALTER TABLE "orders"
  ADD COLUMN IF NOT EXISTS "deliveryMethod" TEXT NOT NULL DEFAULT 'HOME_DELIVERY',
  ADD COLUMN IF NOT EXISTS "gstMode" TEXT NOT NULL DEFAULT 'EXCLUSIVE',
  ADD COLUMN IF NOT EXISTS "supplierState" TEXT NOT NULL DEFAULT 'Telangana',
  ADD COLUMN IF NOT EXISTS "placeOfSupplyState" TEXT,
  ADD COLUMN IF NOT EXISTS "taxableAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "cgstAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "sgstAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "igstAmount" DECIMAL(65,30) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "deliveryGstAmount" DECIMAL(65,30) NOT NULL DEFAULT 0;

ALTER TABLE "custom_orders"
  ADD COLUMN IF NOT EXISTS "quantity" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS "unitPrice" DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS "productSubtotal" DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS "discountAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "taxableAmount" DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS "gstMode" TEXT NOT NULL DEFAULT 'EXCLUSIVE',
  ADD COLUMN IF NOT EXISTS "gstRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "supplierState" TEXT NOT NULL DEFAULT 'Telangana',
  ADD COLUMN IF NOT EXISTS "placeOfSupplyState" TEXT,
  ADD COLUMN IF NOT EXISTS "cgstAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "sgstAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "igstAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "totalGstAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "deliveryCharges" DECIMAL(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "deliveryGstRate" DECIMAL(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "deliveryGstAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "finalPayableAmount" DECIMAL(10,2),
  ADD COLUMN IF NOT EXISTS "deliveryAddressLine1" TEXT,
  ADD COLUMN IF NOT EXISTS "deliveryAddressLine2" TEXT,
  ADD COLUMN IF NOT EXISTS "deliveryLandmark" TEXT,
  ADD COLUMN IF NOT EXISTS "deliveryCity" TEXT,
  ADD COLUMN IF NOT EXISTS "deliveryState" TEXT,
  ADD COLUMN IF NOT EXISTS "deliveryPincode" TEXT,
  ADD COLUMN IF NOT EXISTS "packageLengthCm" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "packageWidthCm" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "packageHeightCm" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "actualWeightKg" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "volumetricWeightKg" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "chargeableWeightKg" DOUBLE PRECISION,
  ADD COLUMN IF NOT EXISTS "volumetricDivisor" INTEGER,
  ADD COLUMN IF NOT EXISTS "delhiveryServiceable" BOOLEAN,
  ADD COLUMN IF NOT EXISTS "delhiveryServiceType" TEXT,
  ADD COLUMN IF NOT EXISTS "delhiveryEstimatedDays" INTEGER,
  ADD COLUMN IF NOT EXISTS "delhiveryEstimatedText" TEXT,
  ADD COLUMN IF NOT EXISTS "previewApprovedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "previewApprovalHash" TEXT,
  ADD COLUMN IF NOT EXISTS "cashfreeOrderId" TEXT,
  ADD COLUMN IF NOT EXISTS "cashfreePaymentId" TEXT,
  ADD COLUMN IF NOT EXISTS "cashfreeLinkId" TEXT,
  ADD COLUMN IF NOT EXISTS "qrRegeneratedCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "emailNotificationStatus" TEXT NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS "emailSentAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "emailError" TEXT,
  ADD COLUMN IF NOT EXISTS "emailMessageId" TEXT,
  ADD COLUMN IF NOT EXISTS "smsNotificationStatus" TEXT NOT NULL DEFAULT 'PENDING',
  ADD COLUMN IF NOT EXISTS "smsSentAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "smsError" TEXT,
  ADD COLUMN IF NOT EXISTS "smsMessageId" TEXT,
  ADD COLUMN IF NOT EXISTS "smsProvider" TEXT;

CREATE INDEX IF NOT EXISTS "custom_orders_cashfreeOrderId_idx" ON "custom_orders"("cashfreeOrderId");
CREATE INDEX IF NOT EXISTS "custom_orders_cashfreeLinkId_idx" ON "custom_orders"("cashfreeLinkId");

CREATE TABLE IF NOT EXISTS "cashfree_webhook_events" (
  "id" TEXT NOT NULL,
  "eventKey" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "orderId" TEXT,
  "customOrderId" TEXT,
  "cfPaymentId" TEXT,
  "amount" DECIMAL(10,2),
  "status" TEXT NOT NULL DEFAULT 'PROCESSED',
  "payload" JSONB,
  "processedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "cashfree_webhook_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "cashfree_webhook_events_eventKey_key" ON "cashfree_webhook_events"("eventKey");
CREATE INDEX IF NOT EXISTS "cashfree_webhook_events_eventType_idx" ON "cashfree_webhook_events"("eventType");
CREATE INDEX IF NOT EXISTS "cashfree_webhook_events_orderId_idx" ON "cashfree_webhook_events"("orderId");
CREATE INDEX IF NOT EXISTS "cashfree_webhook_events_customOrderId_idx" ON "cashfree_webhook_events"("customOrderId");
