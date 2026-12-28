import dotenv from 'dotenv';
import fs from 'fs';
import path from 'path';

dotenv.config();

try {
  const devEnvPath = path.resolve('/app/.dev.env.json');
  if (fs.existsSync(devEnvPath)) {
    const raw = JSON.parse(fs.readFileSync(devEnvPath, 'utf8'));
    for (const [k, v] of Object.entries(raw)) {
      if (!process.env[k] && typeof v === 'string') {
        process.env[k] = v;
      }
    }
  }
} catch (_) {}

import { PrismaClient } from '@prisma/client';
import { memoryStore } from './memoryDb.js';
import { supabaseAdmin, getSupabaseAdmin, isSupabaseConfigured } from './supabase.js';

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient;
};

function sanitizeDbError(message: string): string {
  return String(message || '')
    .replace(/postgres(?:ql)?:\/\/[^@\s]+@/gi, 'postgresql://***:***@')
    .slice(0, 300);
}

function normalizeDatabaseUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (
    (trimmed.includes(':6543') || trimmed.includes('pooler.supabase.com')) &&
    !/[?&]pgbouncer=true/i.test(trimmed)
  ) {
    const separator = trimmed.includes('?') ? '&' : '?';
    return `${trimmed}${separator}pgbouncer=true`;
  }
  return trimmed;
}

const rawDbUrl = (
  process.env.DATABASE_URL ||
  process.env.DIRECT_URL ||
  process.env.POSTGRES_URL ||
  process.env.POSTGRES_PRISMA_URL ||
  process.env.SUPABASE_DB_URL ||
  ''
).trim();

const isPlaceholderDbUrl =
  !rawDbUrl ||
  rawDbUrl.includes('user:password') ||
  rawDbUrl.startsWith('file:') ||
  rawDbUrl.includes('sample');

const hasDatabaseUrl = !isPlaceholderDbUrl;
const dbUrl = hasDatabaseUrl ? normalizeDatabaseUrl(rawDbUrl) : '';

if (hasDatabaseUrl) {
  process.env.DATABASE_URL = dbUrl;
}

export function isStrictProductionMode(): boolean {
  return process.env.NODE_ENV === 'production' && !process.env.VITEST;
}

export function isRuntimeDdlAllowed(): boolean {
  if (!hasDatabaseUrl) return false;
  if (isStrictProductionMode()) {
    return process.env.ALLOW_RUNTIME_DDL === 'true';
  }
  return true;
}

let lastDbError: string | null = hasDatabaseUrl
  ? null
  : 'DATABASE_URL environment variable is not configured.';

export async function getDatabaseStatus(): Promise<{
  configured: boolean;
  connected: boolean;
  mode: 'postgresql' | 'memory_fallback';
  error: string | null;
}> {
  const strictProd = isStrictProductionMode();
  if (!hasDatabaseUrl) {
    return {
      configured: false,
      connected: false,
      mode: strictProd ? 'postgresql' : 'memory_fallback',
      error: strictProd
        ? 'DATABASE_URL is not configured. Production requires a PostgreSQL connection.'
        : 'DATABASE_URL is not configured in environment variables. Running in local fallback mode with sample data.'
    };
  }

  try {
    await rawPrisma.$queryRawUnsafe('SELECT 1');
    lastDbError = null;
    return {
      configured: true,
      connected: true,
      mode: 'postgresql',
      error: null
    };
  } catch (err: any) {
    const msg = sanitizeDbError(err?.message || String(err));
    lastDbError = msg;
    return {
      configured: true,
      connected: false,
      mode: strictProd ? 'postgresql' : 'memory_fallback',
      error: msg
    };
  }
}

let rawPrisma: any;
try {
  rawPrisma =
    globalForPrisma.prisma ??
    new PrismaClient({
      datasources: hasDatabaseUrl ? { db: { url: dbUrl } } : undefined,
      log: ['error'],
    });
} catch (e: any) {
  console.warn('[AI Studio] PrismaClient initialization warning:', e);
  lastDbError = sanitizeDbError(e?.message || String(e));
  rawPrisma = {};
}

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = rawPrisma;
}

let dbSchemaEnsured = false;

export async function ensureDbSchema(): Promise<void> {
  if (!hasDatabaseUrl) {
    return;
  }
  if (!isRuntimeDdlAllowed()) {
    dbSchemaEnsured = true;
    return;
  }
  if (dbSchemaEnsured) return;

  try {
    // 1. Create custom_orders table if not exists
    await rawPrisma.$executeRawUnsafe(`
      CREATE TABLE IF NOT EXISTS "custom_orders" (
        "id" TEXT NOT NULL,
        "customerName" TEXT NOT NULL,
        "phone" TEXT NOT NULL,
        "email" TEXT,
        "description" TEXT,
        "customOrderName" TEXT,
        "imageUrl" TEXT,
        "isPublic" BOOLEAN NOT NULL DEFAULT false,
        "amount" DECIMAL(10,2) NOT NULL,
        "deliveryType" TEXT NOT NULL DEFAULT 'STORE_PICKUP',
        "notes" TEXT,
        "paymentStatus" TEXT NOT NULL DEFAULT 'AWAITING_PAYMENT',
        "razorpayOrderId" TEXT,
        "razorpayQrId" TEXT,
        "qrImageUrl" TEXT,
        "paymentLink" TEXT,
        "isSimulated" BOOLEAN NOT NULL DEFAULT false,
        "expiresAt" TIMESTAMP(3),
        "paidAt" TIMESTAMP(3),
        "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT "custom_orders_pkey" PRIMARY KEY ("id")
      );
    `).catch(() => {});

    // 2. Ensure both camelCase and snake_case columns exist on existing databases
    const alterColStatements = [
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "customOrderName" TEXT;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "custom_order_name" TEXT;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "imageUrl" TEXT;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "image_url" TEXT;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "isPublic" BOOLEAN NOT NULL DEFAULT false;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "is_public" BOOLEAN NOT NULL DEFAULT false;`,
      `ALTER TABLE custom_orders ADD COLUMN IF NOT EXISTS "customOrderName" TEXT;`,
      `ALTER TABLE custom_orders ADD COLUMN IF NOT EXISTS "custom_order_name" TEXT;`,
      `ALTER TABLE custom_orders ADD COLUMN IF NOT EXISTS "imageUrl" TEXT;`,
      `ALTER TABLE custom_orders ADD COLUMN IF NOT EXISTS "image_url" TEXT;`,
      `ALTER TABLE custom_orders ADD COLUMN IF NOT EXISTS "isPublic" BOOLEAN NOT NULL DEFAULT false;`,
      `ALTER TABLE custom_orders ADD COLUMN IF NOT EXISTS "is_public" BOOLEAN NOT NULL DEFAULT false;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "quantity" INTEGER NOT NULL DEFAULT 1;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "unitPrice" DECIMAL(10,2);`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "productSubtotal" DECIMAL(10,2);`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "discountAmount" DECIMAL(10,2) NOT NULL DEFAULT 0;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "taxableAmount" DECIMAL(10,2);`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "gstMode" TEXT NOT NULL DEFAULT 'EXCLUSIVE';`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "gstRate" DECIMAL(5,2) NOT NULL DEFAULT 0;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "supplierState" TEXT NOT NULL DEFAULT 'Telangana';`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "placeOfSupplyState" TEXT;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "cgstAmount" DECIMAL(10,2) NOT NULL DEFAULT 0;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "sgstAmount" DECIMAL(10,2) NOT NULL DEFAULT 0;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "igstAmount" DECIMAL(10,2) NOT NULL DEFAULT 0;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "totalGstAmount" DECIMAL(10,2) NOT NULL DEFAULT 0;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "deliveryCharges" DECIMAL(10,2) NOT NULL DEFAULT 0;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "deliveryGstRate" DECIMAL(5,2) NOT NULL DEFAULT 0;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "deliveryGstAmount" DECIMAL(10,2) NOT NULL DEFAULT 0;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "finalPayableAmount" DECIMAL(10,2);`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "deliveryAddressLine1" TEXT;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "deliveryAddressLine2" TEXT;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "deliveryLandmark" TEXT;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "deliveryCity" TEXT;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "deliveryState" TEXT;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "deliveryPincode" TEXT;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "packageLengthCm" DOUBLE PRECISION;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "packageWidthCm" DOUBLE PRECISION;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "packageHeightCm" DOUBLE PRECISION;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "actualWeightKg" DOUBLE PRECISION;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "volumetricWeightKg" DOUBLE PRECISION;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "chargeableWeightKg" DOUBLE PRECISION;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "volumetricDivisor" INTEGER;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "delhiveryServiceable" BOOLEAN;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "delhiveryServiceType" TEXT;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "delhiveryEstimatedDays" INTEGER;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "delhiveryEstimatedText" TEXT;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "previewApprovedAt" TIMESTAMP(3);`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "previewApprovalHash" TEXT;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "idempotencyKey" TEXT;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "qrLockUntil" TIMESTAMP(3);`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "cashfreeOrderId" TEXT;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "cashfreePaymentId" TEXT;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "cashfreeLinkId" TEXT;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "qrRegeneratedCount" INTEGER NOT NULL DEFAULT 0;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "emailNotificationStatus" TEXT NOT NULL DEFAULT 'PENDING';`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "emailSentAt" TIMESTAMP(3);`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "emailError" TEXT;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "emailMessageId" TEXT;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "smsNotificationStatus" TEXT NOT NULL DEFAULT 'PENDING';`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "smsSentAt" TIMESTAMP(3);`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "smsError" TEXT;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "smsMessageId" TEXT;`,
      `ALTER TABLE "custom_orders" ADD COLUMN IF NOT EXISTS "smsProvider" TEXT;`,
      `ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "deliveryMethod" TEXT NOT NULL DEFAULT 'HOME_DELIVERY';`,
      `ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "gstMode" TEXT NOT NULL DEFAULT 'EXCLUSIVE';`,
      `ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "supplierState" TEXT NOT NULL DEFAULT 'Telangana';`,
      `ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "placeOfSupplyState" TEXT;`,
      `ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "taxableAmount" DECIMAL(65,30) NOT NULL DEFAULT 0;`,
      `ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "cgstAmount" DECIMAL(65,30) NOT NULL DEFAULT 0;`,
      `ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "sgstAmount" DECIMAL(65,30) NOT NULL DEFAULT 0;`,
      `ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "igstAmount" DECIMAL(65,30) NOT NULL DEFAULT 0;`,
      `ALTER TABLE "orders" ADD COLUMN IF NOT EXISTS "deliveryGstAmount" DECIMAL(65,30) NOT NULL DEFAULT 0;`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "custom_orders_idempotencyKey_key" ON "custom_orders"("idempotencyKey");`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "custom_orders_cashfreeOrderId_key" ON "custom_orders"("cashfreeOrderId");`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "custom_orders_cashfreeLinkId_key" ON "custom_orders"("cashfreeLinkId");`,
      `CREATE UNIQUE INDEX IF NOT EXISTS "custom_orders_cashfreePaymentId_key" ON "custom_orders"("cashfreePaymentId");`
    ];

    for (const sql of alterColStatements) {
      try {
        await rawPrisma.$executeRawUnsafe(sql);
      } catch (_) {}
    }

    // 2B. Ensure cashfree_webhook_events table exists for webhook idempotency
    try {
      await rawPrisma.$executeRawUnsafe(`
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
      `);
      await rawPrisma.$executeRawUnsafe(`CREATE UNIQUE INDEX IF NOT EXISTS "cashfree_webhook_events_eventKey_key" ON "cashfree_webhook_events"("eventKey");`);
      await rawPrisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "cashfree_webhook_events_orderId_idx" ON "cashfree_webhook_events"("orderId");`);
      await rawPrisma.$executeRawUnsafe(`CREATE INDEX IF NOT EXISTS "cashfree_webhook_events_customOrderId_idx" ON "cashfree_webhook_events"("customOrderId");`);
    } catch (_) {}

    // 3. Mirror data across both column casings if both exist
    const syncStatements = [
      `UPDATE "custom_orders" SET "customOrderName" = "custom_order_name" WHERE "customOrderName" IS NULL AND "custom_order_name" IS NOT NULL;`,
      `UPDATE "custom_orders" SET "custom_order_name" = "customOrderName" WHERE "custom_order_name" IS NULL AND "customOrderName" IS NOT NULL;`,
      `UPDATE "custom_orders" SET "imageUrl" = "image_url" WHERE "imageUrl" IS NULL AND "image_url" IS NOT NULL;`,
      `UPDATE "custom_orders" SET "image_url" = "imageUrl" WHERE "image_url" IS NULL AND "imageUrl" IS NOT NULL;`,
      `UPDATE "custom_orders" SET "isPublic" = "is_public" WHERE "isPublic" IS NOT TRUE AND "is_public" IS TRUE;`,
      `UPDATE "custom_orders" SET "is_public" = "isPublic" WHERE "is_public" IS NOT TRUE AND "isPublic" IS TRUE;`
    ];
    for (const sql of syncStatements) {
      try {
        await rawPrisma.$executeRawUnsafe(sql);
      } catch (_) {}
    }

    // 4. Ensure custom_order_reviews table and columns
    try {
      await rawPrisma.$executeRawUnsafe(`
        CREATE TABLE IF NOT EXISTS "custom_order_reviews" (
          "id" TEXT NOT NULL,
          "customOrderId" TEXT NOT NULL,
          "userId" TEXT,
          "userName" TEXT,
          "rating" INTEGER NOT NULL DEFAULT 5,
          "title" TEXT,
          "comment" TEXT NOT NULL,
          "isApproved" BOOLEAN NOT NULL DEFAULT true,
          "status" TEXT NOT NULL DEFAULT 'APPROVED',
          "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
          CONSTRAINT "custom_order_reviews_pkey" PRIMARY KEY ("id")
        );
      `);
    } catch (_) {}

    // Drop restrictive foreign key constraint if it exists so general reviews and dynamic IDs work smoothly
    try {
      await rawPrisma.$executeRawUnsafe(`
        ALTER TABLE "custom_order_reviews" DROP CONSTRAINT IF EXISTS "custom_order_reviews_customOrderId_fkey";
      `);
    } catch (_) {}

    // Ensure general custom_order exists for any legacy foreign key requirements
    try {
      await rawPrisma.$executeRawUnsafe(`
        INSERT INTO "custom_orders" ("id", "customerName", "phone", "amount", "description", "customOrderName", "isPublic")
        VALUES ('general', 'General NEXRA 3D Order', '0000000000', 0, 'General Order Review Target', 'General Review', false)
        ON CONFLICT ("id") DO NOTHING;
      `);
    } catch (_) {}

    const reviewAlters = [
      `ALTER TABLE "custom_order_reviews" ADD COLUMN IF NOT EXISTS "status" TEXT NOT NULL DEFAULT 'APPROVED';`,
      `ALTER TABLE "custom_order_reviews" ADD COLUMN IF NOT EXISTS "userName" TEXT;`,
      `ALTER TABLE "custom_order_reviews" ADD COLUMN IF NOT EXISTS "user_name" TEXT;`,
      `ALTER TABLE "custom_order_reviews" ADD COLUMN IF NOT EXISTS "customOrderId" TEXT;`,
      `ALTER TABLE "custom_order_reviews" ADD COLUMN IF NOT EXISTS "custom_order_id" TEXT;`,
      `ALTER TABLE "custom_order_reviews" ADD COLUMN IF NOT EXISTS "isApproved" BOOLEAN NOT NULL DEFAULT true;`,
      `ALTER TABLE "custom_order_reviews" ADD COLUMN IF NOT EXISTS "is_approved" BOOLEAN NOT NULL DEFAULT true;`
    ];
    for (const sql of reviewAlters) {
      try {
        await rawPrisma.$executeRawUnsafe(sql);
      } catch (_) {}
    }

    // Sync review columns & ensure all submitted reviews are approved
    const reviewSync = [
      `UPDATE "custom_order_reviews" SET "userName" = "user_name" WHERE "userName" IS NULL AND "user_name" IS NOT NULL;`,
      `UPDATE "custom_order_reviews" SET "user_name" = "userName" WHERE "user_name" IS NULL AND "userName" IS NOT NULL;`,
      `UPDATE "custom_order_reviews" SET "customOrderId" = "custom_order_id" WHERE "customOrderId" IS NULL AND "custom_order_id" IS NOT NULL;`,
      `UPDATE "custom_order_reviews" SET "custom_order_id" = "customOrderId" WHERE "custom_order_id" IS NULL AND "customOrderId" IS NOT NULL;`,
      `UPDATE "custom_order_reviews" SET "isApproved" = "is_approved" WHERE "isApproved" IS NOT TRUE AND "is_approved" IS TRUE;`,
      `UPDATE "custom_order_reviews" SET "is_approved" = "isApproved" WHERE "is_approved" IS NOT TRUE AND "isApproved" IS TRUE;`,
      `UPDATE "custom_order_reviews" SET "isApproved" = true, "status" = 'APPROVED' WHERE "status" = 'PENDING' OR "isApproved" IS FALSE;`
    ];
    for (const sql of reviewSync) {
      try {
        await rawPrisma.$executeRawUnsafe(sql);
      } catch (_) {}
    }

    // 5. Ensure indexes
    const indexList = [
      `CREATE INDEX IF NOT EXISTS "custom_orders_phone_idx" ON "custom_orders"("phone");`,
      `CREATE INDEX IF NOT EXISTS "custom_orders_paymentStatus_idx" ON "custom_orders"("paymentStatus");`,
      `CREATE INDEX IF NOT EXISTS "custom_orders_isPublic_idx" ON "custom_orders"("isPublic");`,
      `CREATE INDEX IF NOT EXISTS "custom_orders_razorpayOrderId_idx" ON "custom_orders"("razorpayOrderId");`,
      `CREATE INDEX IF NOT EXISTS "custom_orders_razorpayQrId_idx" ON "custom_orders"("razorpayQrId");`,
      `CREATE INDEX IF NOT EXISTS "custom_orders_createdAt_idx" ON "custom_orders"("createdAt" DESC);`,
      `CREATE INDEX IF NOT EXISTS "custom_order_reviews_order_idx" ON "custom_order_reviews"("customOrderId");`,
      `CREATE INDEX IF NOT EXISTS "custom_order_reviews_isApproved_createdAt_idx" ON "custom_order_reviews"("isApproved", "createdAt" DESC);`,
      `CREATE INDEX IF NOT EXISTS "custom_order_reviews_status_idx" ON "custom_order_reviews"("status");`,
      `CREATE INDEX IF NOT EXISTS "orders_razorpayOrderId_idx" ON "orders"("razorpayOrderId");`,
      `CREATE INDEX IF NOT EXISTS "orders_awbNumber_idx" ON "orders"("awbNumber");`,
      `CREATE INDEX IF NOT EXISTS "orders_trackingNumber_idx" ON "orders"("trackingNumber");`,
      `CREATE INDEX IF NOT EXISTS "orders_shipmentId_idx" ON "orders"("shipmentId");`,
      `CREATE INDEX IF NOT EXISTS "orders_paymentStatus_idx" ON "orders"("paymentStatus");`,
      `CREATE INDEX IF NOT EXISTS "orders_userId_paymentStatus_idx" ON "orders"("userId", "paymentStatus");`,
      `CREATE INDEX IF NOT EXISTS "orders_createdAt_idx" ON "orders"("createdAt" DESC);`,
      `CREATE INDEX IF NOT EXISTS "order_items_variantId_idx" ON "order_items"("variantId");`,
      `CREATE INDEX IF NOT EXISTS "addresses_userId_isDefault_idx" ON "addresses"("userId", "isDefault");`,
      `CREATE INDEX IF NOT EXISTS "email_verification_otps_lookup_idx" ON "email_verification_otps"("email", "usedAt", "expiresAt");`,
      `CREATE INDEX IF NOT EXISTS "users_phone_idx" ON "users"("phone");`
    ];
    for (const sql of indexList) {
      try {
        await rawPrisma.$executeRawUnsafe(sql);
      } catch (_) {}
    }

    dbSchemaEnsured = true;
    console.log('[Database] custom_orders and reviews schema verified & ensured successfully.');
  } catch (err: any) {
    console.warn('[Database] Notice during custom_orders schema verification:', err?.message || err);
  }
}

export function normalizeCustomOrder(row: any): any {
  if (!row || typeof row !== 'object') return row;

  const id = String(row.id || row.order_id || row.orderId || '');
  const customerName = String(row.customerName ?? row.customer_name ?? row.name ?? 'Valued Customer');
  const phone = String(row.phone ?? row.phoneNumber ?? row.phone_number ?? '');
  const email = row.email ?? row.customerEmail ?? row.customer_email ?? null;
  const description = row.description ?? row.desc ?? row.customOrderName ?? row.custom_order_name ?? '';
  const customOrderName = String(row.customOrderName ?? row.custom_order_name ?? row.title ?? row.description ?? 'Custom 3D Print');
  const imageUrl = row.imageUrl ?? row.image_url ?? row.image ?? null;
  const isPublic = Boolean(row.isPublic ?? row.is_public ?? false);

  const amount = Number(row.finalPayableAmount ?? row.amount ?? row.totalAmount ?? row.total ?? 0);
  const quantity = Math.max(1, Number(row.quantity ?? 1) || 1);
  const gstRate = Number(row.gstRate ?? row.gst_rate ?? 0);
  const cgstAmount = Number(row.cgstAmount ?? row.cgst_amount ?? 0);
  const sgstAmount = Number(row.sgstAmount ?? row.sgst_amount ?? 0);
  const igstAmount = Number(row.igstAmount ?? row.igst_amount ?? 0);
  const totalGstAmount = Number(row.totalGstAmount ?? row.total_gst_amount ?? (cgstAmount + sgstAmount + igstAmount));
  const deliveryCharges = Number(row.deliveryCharges ?? row.delivery_charges ?? 0);
  const deliveryGstRate = Number(row.deliveryGstRate ?? row.delivery_gst_rate ?? 0);
  const deliveryGstAmount = Number(row.deliveryGstAmount ?? row.delivery_gst_amount ?? 0);
  const discountAmount = Number(row.discountAmount ?? row.discount_amount ?? 0);
  const productSubtotal = row.productSubtotal !== undefined && row.productSubtotal !== null
    ? Number(row.productSubtotal)
    : Number(Math.max(0, amount - totalGstAmount - deliveryCharges));
  const unitPrice = row.unitPrice !== undefined && row.unitPrice !== null
    ? Number(row.unitPrice)
    : Number((productSubtotal / quantity).toFixed(2));
  const taxableAmount = row.taxableAmount !== undefined && row.taxableAmount !== null
    ? Number(row.taxableAmount)
    : Number((Math.max(0, amount - totalGstAmount)).toFixed(2));
  const finalPayableAmount = row.finalPayableAmount !== undefined && row.finalPayableAmount !== null
    ? Number(row.finalPayableAmount)
    : amount;
  const gstMode = String(row.gstMode ?? row.gst_mode ?? 'EXCLUSIVE').toUpperCase() === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE';
  const supplierState = String(row.supplierState ?? row.supplier_state ?? 'Telangana');
  const deliveryType = String(row.deliveryType ?? row.delivery_type ?? 'STORE_PICKUP');
  const deliveryState = row.deliveryState ?? row.delivery_state ?? null;
  const placeOfSupplyState = row.placeOfSupplyState ?? row.place_of_supply_state ?? (deliveryType === 'STORE_PICKUP' ? supplierState : deliveryState || supplierState);

  const notes = row.notes ?? row.note ?? null;
  const paymentStatus = String(row.paymentStatus ?? row.payment_status ?? 'AWAITING_PAYMENT').toUpperCase();
  const razorpayOrderId = row.razorpayOrderId ?? row.razorpay_order_id ?? row.cashfreeOrderId ?? null;
  const razorpayQrId = row.razorpayQrId ?? row.razorpay_qr_id ?? row.cashfreeLinkId ?? null;
  const cashfreeOrderId = row.cashfreeOrderId ?? razorpayOrderId;
  const cashfreeLinkId = row.cashfreeLinkId ?? razorpayQrId;
  const cashfreePaymentId = row.cashfreePaymentId ?? null;
  const qrImageUrl = row.qrImageUrl ?? row.qr_image_url ?? null;
  const paymentLink = row.paymentLink ?? row.payment_link ?? null;
  const isSimulated = Boolean(row.isSimulated ?? row.is_simulated ?? false);
  const qrRegeneratedCount = Number(row.qrRegeneratedCount ?? row.qr_regenerated_count ?? 0);
  const emailNotificationStatus = String(row.emailNotificationStatus ?? 'PENDING').toUpperCase();
  const smsNotificationStatus = String(row.smsNotificationStatus ?? 'PENDING').toUpperCase();
  const expiresAt = row.expiresAt ?? row.expires_at ?? null;
  const paidAt = row.paidAt ?? row.paid_at ?? null;
  const createdAt = row.createdAt ?? row.created_at ?? new Date().toISOString();
  const updatedAt = row.updatedAt ?? row.updated_at ?? createdAt;

  return {
    id,
    customerName,
    phone,
    email,
    description,
    customOrderName,
    imageUrl,
    isPublic,
    quantity,
    unitPrice,
    productSubtotal,
    discountAmount,
    taxableAmount,
    gstMode,
    gstRate,
    hsnSacId: row.hsnSacId ?? row.hsn_sac_id ?? null,
    hsnSacCode: row.hsnSacCode ?? row.hsn_sac_code ?? null,
    customerBillingType: row.customerBillingType ?? row.customer_billing_type ?? 'B2C',
    customerLegalName: row.customerLegalName ?? row.customer_legal_name ?? null,
    customerGstin: row.customerGstin ?? row.customer_gstin ?? null,
    billingAddressLine1: row.billingAddressLine1 ?? null,
    billingAddressLine2: row.billingAddressLine2 ?? null,
    billingCity: row.billingCity ?? null,
    billingState: row.billingState ?? null,
    billingPincode: row.billingPincode ?? null,
    itemsJson: row.itemsJson ?? null,
    supplierState,
    placeOfSupplyState,
    cgstAmount,
    sgstAmount,
    igstAmount,
    totalGstAmount,
    deliveryCharges,
    deliveryGstRate,
    deliveryGstAmount,
    finalPayableAmount,
    amount,
    deliveryType,
    deliveryAddressLine1: row.deliveryAddressLine1 ?? null,
    deliveryAddressLine2: row.deliveryAddressLine2 ?? null,
    deliveryLandmark: row.deliveryLandmark ?? null,
    deliveryCity: row.deliveryCity ?? null,
    deliveryState,
    deliveryPincode: row.deliveryPincode ?? null,
    packageLengthCm: row.packageLengthCm !== undefined && row.packageLengthCm !== null ? Number(row.packageLengthCm) : null,
    packageWidthCm: row.packageWidthCm !== undefined && row.packageWidthCm !== null ? Number(row.packageWidthCm) : null,
    packageHeightCm: row.packageHeightCm !== undefined && row.packageHeightCm !== null ? Number(row.packageHeightCm) : null,
    actualWeightKg: row.actualWeightKg !== undefined && row.actualWeightKg !== null ? Number(row.actualWeightKg) : null,
    volumetricWeightKg: row.volumetricWeightKg !== undefined && row.volumetricWeightKg !== null ? Number(row.volumetricWeightKg) : null,
    chargeableWeightKg: row.chargeableWeightKg !== undefined && row.chargeableWeightKg !== null ? Number(row.chargeableWeightKg) : null,
    volumetricDivisor: row.volumetricDivisor !== undefined && row.volumetricDivisor !== null ? Number(row.volumetricDivisor) : null,
    delhiveryServiceable: row.delhiveryServiceable ?? null,
    delhiveryServiceType: row.delhiveryServiceType ?? null,
    delhiveryEstimatedDays: row.delhiveryEstimatedDays !== undefined && row.delhiveryEstimatedDays !== null ? Number(row.delhiveryEstimatedDays) : null,
    delhiveryEstimatedText: row.delhiveryEstimatedText ?? null,
    previewApprovedAt: row.previewApprovedAt ?? null,
    previewApprovalHash: row.previewApprovalHash ?? null,
    idempotencyKey: row.idempotencyKey ?? null,
    qrLockUntil: row.qrLockUntil ?? null,
    notes,
    paymentStatus,
    razorpayOrderId,
    razorpayQrId,
    cashfreeOrderId,
    cashfreePaymentId,
    cashfreeLinkId,
    qrImageUrl,
    paymentLink,
    isSimulated,
    qrRegeneratedCount,
    emailNotificationStatus,
    emailSentAt: row.emailSentAt ?? null,
    emailError: row.emailError ?? null,
    emailMessageId: row.emailMessageId ?? null,
    smsNotificationStatus,
    smsSentAt: row.smsSentAt ?? null,
    smsError: row.smsError ?? null,
    smsMessageId: row.smsMessageId ?? null,
    smsProvider: row.smsProvider ?? null,
    paymentVerificationSource: row.paymentVerificationSource ?? row.payment_verification_source ?? null,
    manualPaymentMethod: row.manualPaymentMethod ?? row.manual_payment_method ?? null,
    manualPaymentReference: row.manualPaymentReference ?? row.manual_payment_reference ?? null,
    manualPaymentAmount: row.manualPaymentAmount !== undefined && row.manualPaymentAmount !== null ? Number(row.manualPaymentAmount) : null,
    manualPaymentDate: row.manualPaymentDate ?? row.manual_payment_date ?? null,
    manualPaymentReason: row.manualPaymentReason ?? row.manual_payment_reason ?? null,
    manualPaymentEvidence: row.manualPaymentEvidence ?? row.manual_payment_evidence ?? null,
    manualConfirmedBy: row.manualConfirmedBy ?? row.manual_confirmed_by ?? null,
    manualConfirmedAt: row.manualConfirmedAt ?? row.manual_confirmed_at ?? null,
    paymentCollectionType: String(row.paymentCollectionType ?? row.payment_collection_type ?? 'FULL').toUpperCase(),
    advanceType: row.advanceType ?? row.advance_type ?? null,
    advancePercentage: row.advancePercentage !== undefined && row.advancePercentage !== null ? Number(row.advancePercentage) : null,
    requestedAdvanceAmount: row.requestedAdvanceAmount !== undefined && row.requestedAdvanceAmount !== null ? Number(row.requestedAdvanceAmount) : null,
    totalReceivedAmount: row.totalReceivedAmount !== undefined && row.totalReceivedAmount !== null ? Number(row.totalReceivedAmount) : 0,
    totalRefundedAmount: row.totalRefundedAmount !== undefined && row.totalRefundedAmount !== null ? Number(row.totalRefundedAmount) : 0,
    netReceivedAmount: row.netReceivedAmount !== undefined && row.netReceivedAmount !== null ? Number(row.netReceivedAmount) : 0,
    outstandingBalance:
      row.outstandingBalance !== undefined && row.outstandingBalance !== null
        ? Number(row.outstandingBalance)
        : paymentStatus === 'PAID'
          ? 0
          : finalPayableAmount,
    overpaymentAmount: row.overpaymentAmount !== undefined && row.overpaymentAmount !== null ? Number(row.overpaymentAmount) : 0,
    fullyPaidAt: row.fullyPaidAt ?? row.fully_paid_at ?? null,
    manufacturingStatus: row.manufacturingStatus ?? row.manufacturing_status ?? null,
    amendedAt: row.amendedAt ?? row.amended_at ?? null,
    amendmentReason: row.amendmentReason ?? row.amendment_reason ?? null,
    amendmentHistoryJson: row.amendmentHistoryJson ?? row.amendment_history_json ?? null,
    ...(row.payments !== undefined ? { payments: row.payments } : {}),
    ...(row.invoice !== undefined ? { invoice: row.invoice } : {}),
    expiresAt,
    paidAt,
    createdAt,
    updatedAt,
    // Provide snake_case mirrors for 100% database & component compatibility
    customer_name: customerName,
    custom_order_name: customOrderName,
    image_url: imageUrl,
    is_public: isPublic,
    delivery_type: deliveryType,
    payment_status: paymentStatus,
    razorpay_order_id: razorpayOrderId,
    razorpay_qr_id: razorpayQrId,
    qr_image_url: qrImageUrl,
    payment_link: paymentLink,
    is_simulated: isSimulated,
    expires_at: expiresAt,
    paid_at: paidAt,
    created_at: createdAt,
    updated_at: updatedAt
  };
}

export function normalizeCustomOrderReview(row: any): any {
  if (!row || typeof row !== 'object') return row;

  const id = String(row.id || '');
  const customOrderId = String(row.customOrderId ?? row.custom_order_id ?? '');
  const userId = row.userId ?? row.user_id ?? null;
  const userName = String(row.userName ?? row.user_name ?? row.reviewerName ?? row.reviewer_name ?? 'Anonymous Reviewer');
  const rating = Number(row.rating ?? 5);
  const title = row.title ?? null;
  const comment = String(row.comment ?? '');
  const isApproved = Boolean(row.isApproved ?? row.is_approved ?? (row.status === 'APPROVED'));
  const status = String(row.status ?? (isApproved ? 'APPROVED' : 'PENDING')).toUpperCase();
  const createdAt = row.createdAt ?? row.created_at ?? new Date().toISOString();

  return {
    id,
    customOrderId,
    userId,
    userName,
    reviewerName: userName,
    rating,
    title,
    comment,
    isApproved,
    status,
    createdAt,
    // snake_case mirrors
    custom_order_id: customOrderId,
    user_id: userId,
    user_name: userName,
    reviewer_name: userName,
    is_approved: isApproved,
    created_at: createdAt
  };
}

const VALID_PRISMA_CUSTOM_ORDER_KEYS = new Set([
  'id',
  'customerName',
  'phone',
  'email',
  'description',
  'customOrderName',
  'imageUrl',
  'isPublic',
  'quantity',
  'unitPrice',
  'productSubtotal',
  'discountAmount',
  'taxableAmount',
  'gstMode',
  'gstRate',
  'hsnSacId',
  'hsnSacCode',
  'customerBillingType',
  'customerLegalName',
  'customerGstin',
  'billingAddressLine1',
  'billingAddressLine2',
  'billingCity',
  'billingState',
  'billingPincode',
  'itemsJson',
  'supplierState',
  'placeOfSupplyState',
  'cgstAmount',
  'sgstAmount',
  'igstAmount',
  'totalGstAmount',
  'deliveryCharges',
  'deliveryGstRate',
  'deliveryGstAmount',
  'finalPayableAmount',
  'amount',
  'deliveryType',
  'deliveryAddressLine1',
  'deliveryAddressLine2',
  'deliveryLandmark',
  'deliveryCity',
  'deliveryState',
  'deliveryPincode',
  'packageLengthCm',
  'packageWidthCm',
  'packageHeightCm',
  'actualWeightKg',
  'volumetricWeightKg',
  'chargeableWeightKg',
  'volumetricDivisor',
  'delhiveryServiceable',
  'delhiveryServiceType',
  'delhiveryEstimatedDays',
  'delhiveryEstimatedText',
  'previewApprovedAt',
  'previewApprovalHash',
  'idempotencyKey',
  'qrLockUntil',
  'notes',
  'paymentStatus',
  'razorpayOrderId',
  'razorpayQrId',
  'cashfreeOrderId',
  'cashfreePaymentId',
  'cashfreeLinkId',
  'qrImageUrl',
  'paymentLink',
  'isSimulated',
  'qrRegeneratedCount',
  'emailNotificationStatus',
  'emailSentAt',
  'emailError',
  'emailMessageId',
  'smsNotificationStatus',
  'smsSentAt',
  'smsError',
  'smsMessageId',
  'smsProvider',
  'paymentVerificationSource',
  'manualPaymentMethod',
  'manualPaymentReference',
  'manualPaymentAmount',
  'manualPaymentDate',
  'manualPaymentReason',
  'manualPaymentEvidence',
  'manualConfirmedBy',
  'manualConfirmedAt',
  'paymentCollectionType',
  'advanceType',
  'advancePercentage',
  'requestedAdvanceAmount',
  'totalReceivedAmount',
  'totalRefundedAmount',
  'netReceivedAmount',
  'outstandingBalance',
  'overpaymentAmount',
  'fullyPaidAt',
  'manufacturingStatus',
  'amendedAt',
  'amendmentReason',
  'amendmentHistoryJson',
  'expiresAt',
  'paidAt',
  'createdAt',
  'updatedAt'
]);

const DATE_KEYS = new Set([
  'expiresAt',
  'paidAt',
  'createdAt',
  'updatedAt',
  'previewApprovedAt',
  'qrLockUntil',
  'emailSentAt',
  'smsSentAt',
  'manualPaymentDate',
  'manualConfirmedAt',
  'fullyPaidAt',
  'amendedAt'
]);

export function cleanPrismaCustomOrderData(data: any): any {
  if (!data || typeof data !== 'object') return data;
  const clean: any = {};
  const source = {
    ...data,
    customerName: data.customerName ?? data.customer_name,
    customOrderName: data.customOrderName ?? data.custom_order_name,
    imageUrl: data.imageUrl ?? data.image_url,
    isPublic: data.isPublic !== undefined ? Boolean(data.isPublic) : (data.is_public !== undefined ? Boolean(data.is_public) : undefined),
    deliveryType: data.deliveryType ?? data.delivery_type,
    paymentStatus: data.paymentStatus ?? data.payment_status,
    razorpayOrderId: data.razorpayOrderId ?? data.razorpay_order_id,
    razorpayQrId: data.razorpayQrId ?? data.razorpay_qr_id,
    qrImageUrl: data.qrImageUrl ?? data.qr_image_url,
    paymentLink: data.paymentLink ?? data.payment_link,
    isSimulated: data.isSimulated !== undefined ? Boolean(data.isSimulated) : (data.is_simulated !== undefined ? Boolean(data.is_simulated) : undefined),
    expiresAt: data.expiresAt ?? data.expires_at,
    paidAt: data.paidAt ?? data.paid_at,
    createdAt: data.createdAt ?? data.created_at,
    updatedAt: data.updatedAt ?? data.updated_at
  };

  for (const k of Object.keys(source)) {
    if (VALID_PRISMA_CUSTOM_ORDER_KEYS.has(k) && source[k] !== undefined) {
      let v = source[k];
      if (DATE_KEYS.has(k) && v) {
        if (typeof v === 'string' || typeof v === 'number') {
          const d = new Date(v);
          if (!isNaN(d.getTime())) v = d;
        }
      }
      clean[k] = v;
    }
  }
  return clean;
}

const CUSTOM_ORDER_DB_COLUMN_MAP: Record<string, string> = {
  customerName: 'customer_name',
  customOrderName: 'custom_order_name',
  imageUrl: 'image_url',
  isPublic: 'is_public',
  deliveryType: 'delivery_type',
  paymentStatus: 'payment_status',
  razorpayOrderId: 'razorpay_order_id',
  razorpayQrId: 'razorpay_qr_id',
  qrImageUrl: 'qr_image_url',
  paymentLink: 'payment_link',
  isSimulated: 'is_simulated',
  expiresAt: 'expires_at',
  paidAt: 'paid_at',
  createdAt: 'created_at',
  updatedAt: 'updated_at',
  phone: 'phone',
  email: 'email',
  description: 'description',
  amount: 'amount',
  notes: 'notes',
  id: 'id'
};

async function executeResilientCustomOrderQuery(prop: string, args: any[]): Promise<any> {
  const memoryHandler = memoryStore.createModelHandler('customOrder');
  const strictProd = isStrictProductionMode();
  let lastPostgresError: any = null;

  if (strictProd && !hasDatabaseUrl) {
    throw new Error('PostgreSQL DATABASE_URL is required in production. In-memory fallback is disabled.');
  }

  // Strategy 1: If database URL is available, attempt Prisma first
  if (hasDatabaseUrl) {
    if (!dbSchemaEnsured && isRuntimeDdlAllowed()) {
      await ensureDbSchema().catch(() => {});
    }

    try {
      const rawModel = (rawPrisma as any).customOrder;
      if (rawModel && typeof rawModel[prop] === 'function') {
        const sanitizedArgs = args.map((arg: any) => {
          if (!arg || typeof arg !== 'object') return arg;
          const cloned = { ...arg };
          if (cloned.data) {
            cloned.data = cleanPrismaCustomOrderData(cloned.data);
          }
          if (cloned.create) {
            cloned.create = cleanPrismaCustomOrderData(cloned.create);
          }
          if (cloned.update) {
            cloned.update = cleanPrismaCustomOrderData(cloned.update);
          }
          return cloned;
        });

        const result = await rawModel[prop](...sanitizedArgs);
        if (prop === 'count') {
          return Number(result || 0);
        }
        if (prop === 'updateMany' || prop === 'deleteMany' || prop === 'createMany') {
          return { count: Number(result?.count ?? 0) };
        }
        if (prop === 'findMany') {
          return Array.isArray(result) ? result.map(normalizeCustomOrder) : [];
        }
        if (prop === 'findUnique' || prop === 'findFirst') {
          return result ? normalizeCustomOrder(result) : null;
        }
        if (Array.isArray(result)) {
          return result.map(normalizeCustomOrder);
        }
        if (result && typeof result === 'object' && !Array.isArray(result)) {
          const normalized = normalizeCustomOrder(result);
          if (!strictProd) {
            try {
              if (prop === 'update') {
                await (memoryHandler as any).update({ where: args[0]?.where, data: sanitizedArgs[0]?.data || args[0]?.data });
              } else if (prop === 'create' || prop === 'upsert') {
                await (memoryHandler as any).upsert({ where: { id: normalized.id }, update: normalized, create: normalized });
              } else if (prop === 'delete') {
                await (memoryHandler as any).delete({ where: args[0]?.where });
              }
            } catch (_) {}
          }
          return normalized;
        }
        return result;
      }
    } catch (prismaErr: any) {
      lastPostgresError = prismaErr;
      console.warn('[Prisma Custom Order] Standard Prisma model call threw:', sanitizeDbError(prismaErr?.message || prismaErr));
      if (
        prismaErr?.code === 'P2002' ||
        (strictProd && prismaErr?.name === 'PrismaClientValidationError')
      ) {
        throw prismaErr;
      }
    }

    // Raw SQL fallback directly targeting PostgreSQL
    if (prop === 'findMany') {
      const queries = [
        'SELECT * FROM "custom_orders" ORDER BY "created_at" DESC',
        'SELECT * FROM "custom_orders" ORDER BY "createdAt" DESC',
        'SELECT * FROM custom_orders ORDER BY created_at DESC',
        'SELECT * FROM "custom_orders"',
        'SELECT * FROM custom_orders'
      ];
      for (const q of queries) {
        try {
          const rawRows = await rawPrisma.$queryRawUnsafe(q);
          if (Array.isArray(rawRows) && rawRows.length > 0) {
            let list = rawRows.map(normalizeCustomOrder);
            const filter = args[0]?.where;
            if (filter?.isPublic !== undefined) {
              list = list.filter((item: any) => item.isPublic === filter.isPublic);
            }
            if (filter?.paymentStatus !== undefined) {
              list = list.filter((item: any) => item.paymentStatus === filter.paymentStatus);
            }
            return list;
          }
        } catch (_) {}
      }
    } else if (prop === 'findUnique' || prop === 'findFirst') {
      const whereId = args[0]?.where?.id;
      const whereIdempotencyKey = args[0]?.where?.idempotencyKey;
      if (whereId) {
        const queries = [
          'SELECT * FROM "custom_orders" WHERE "id" = $1 LIMIT 1',
          'SELECT * FROM custom_orders WHERE id = $1 LIMIT 1'
        ];
        for (const q of queries) {
          try {
            const rawRows: any = await rawPrisma.$queryRawUnsafe(q, whereId);
            if (Array.isArray(rawRows) && rawRows.length > 0) {
              return normalizeCustomOrder(rawRows[0]);
            }
          } catch (_) {}
        }
      } else if (whereIdempotencyKey) {
        const queries = [
          'SELECT * FROM "custom_orders" WHERE "idempotencyKey" = $1 LIMIT 1',
          'SELECT * FROM "custom_orders" WHERE "idempotency_key" = $1 LIMIT 1'
        ];
        for (const q of queries) {
          try {
            const rawRows: any = await rawPrisma.$queryRawUnsafe(q, whereIdempotencyKey);
            if (Array.isArray(rawRows) && rawRows.length > 0) {
              return normalizeCustomOrder(rawRows[0]);
            }
          } catch (_) {}
        }
      }
    } else if (prop === 'update' || prop === 'upsert') {
      const whereId = args[0]?.where?.id;
      const rawData = prop === 'upsert' ? { ...(args[0]?.create || {}), ...(args[0]?.update || {}) } : (args[0]?.data || {});
      const cleanData = cleanPrismaCustomOrderData(rawData);
      if (whereId && Object.keys(cleanData).length > 0) {
        // 1. Detect which columns exist in PostgreSQL
        let existingCols = new Set<string>();
        try {
          const colRows: any = await rawPrisma.$queryRawUnsafe(
            `SELECT column_name FROM information_schema.columns WHERE table_name = 'custom_orders' OR table_name = 'CustomOrder'`
          );
          if (Array.isArray(colRows)) {
            for (const r of colRows) {
              if (r?.column_name) existingCols.add(String(r.column_name));
            }
          }
        } catch (_) {}

        // If columns detected, write to all matching columns (both camelCase and snake_case)
        if (existingCols.size > 0) {
          const setClauses: string[] = [];
          const values: any[] = [];
          let idx = 1;

          for (const [field, val] of Object.entries(cleanData)) {
            const camelCol = field;
            const snakeCol = CUSTOM_ORDER_DB_COLUMN_MAP[field] || field;

            if (existingCols.has(camelCol)) {
              setClauses.push(`"${camelCol}" = $${idx++}`);
              values.push(val);
            }
            if (snakeCol !== camelCol && existingCols.has(snakeCol)) {
              setClauses.push(`"${snakeCol}" = $${idx++}`);
              values.push(val);
            }
          }

          if (setClauses.length > 0) {
            values.push(whereId);
            const sql = `UPDATE "custom_orders" SET ${setClauses.join(', ')} WHERE "id" = $${idx} RETURNING *`;
            try {
              const rawResult: any = await rawPrisma.$queryRawUnsafe(sql, ...values);
              if (Array.isArray(rawResult) && rawResult.length > 0) {
                const normalized = normalizeCustomOrder(rawResult[0]);
                try { await (memoryHandler as any).update({ where: { id: whereId }, data: cleanData }); } catch (_) {}
                return normalized;
              }
            } catch (err: any) {
              console.warn('[Raw SQL Update with column detection error]:', err?.message || err);
            }
          }
        }

        // Fallback A: Direct camelCase columns
        try {
          const setClausesCamel: string[] = [];
          const valuesCamel: any[] = [];
          let idx = 1;
          for (const [field, val] of Object.entries(cleanData)) {
            setClausesCamel.push(`"${field}" = $${idx++}`);
            valuesCamel.push(val);
          }
          valuesCamel.push(whereId);
          const sql = `UPDATE "custom_orders" SET ${setClausesCamel.join(', ')} WHERE "id" = $${idx} RETURNING *`;
          const rawResult: any = await rawPrisma.$queryRawUnsafe(sql, ...valuesCamel);
          if (Array.isArray(rawResult) && rawResult.length > 0) {
            const normalized = normalizeCustomOrder(rawResult[0]);
            try { await (memoryHandler as any).update({ where: { id: whereId }, data: cleanData }); } catch (_) {}
            return normalized;
          }
        } catch (_) {}

        // Fallback B: Direct snake_case columns
        try {
          const setClausesSnake: string[] = [];
          const valuesSnake: any[] = [];
          let idx = 1;
          for (const [field, val] of Object.entries(cleanData)) {
            const col = CUSTOM_ORDER_DB_COLUMN_MAP[field] || field;
            setClausesSnake.push(`"${col}" = $${idx++}`);
            valuesSnake.push(val);
          }
          valuesSnake.push(whereId);
          const sql = `UPDATE "custom_orders" SET ${setClausesSnake.join(', ')} WHERE "id" = $${idx} RETURNING *`;
          const rawResult: any = await rawPrisma.$queryRawUnsafe(sql, ...valuesSnake);
          if (Array.isArray(rawResult) && rawResult.length > 0) {
            const normalized = normalizeCustomOrder(rawResult[0]);
            try { await (memoryHandler as any).update({ where: { id: whereId }, data: cleanData }); } catch (_) {}
            return normalized;
          }
        } catch (_) {}
      }
    } else if (prop === 'create') {
      const cleanData = cleanPrismaCustomOrderData(args[0]?.data || {});
      const id = cleanData.id || `co-${Date.now()}`;
      cleanData.id = id;

      // Try camelCase insert
      try {
        const cols: string[] = [];
        const placeholders: string[] = [];
        const values: any[] = [];
        let idx = 1;
        for (const [field, val] of Object.entries(cleanData)) {
          cols.push(`"${field}"`);
          placeholders.push(`$${idx++}`);
          values.push(val);
        }
        const sql = `INSERT INTO "custom_orders" (${cols.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING *`;
        const rawResult: any = await rawPrisma.$queryRawUnsafe(sql, ...values);
        if (Array.isArray(rawResult) && rawResult.length > 0) {
          const normalized = normalizeCustomOrder(rawResult[0]);
          try { await (memoryHandler as any).create({ data: cleanData }); } catch (_) {}
          return normalized;
        }
      } catch (_) {}

      // Try snake_case insert
      try {
        const cols: string[] = [];
        const placeholders: string[] = [];
        const values: any[] = [];
        let idx = 1;
        for (const [field, val] of Object.entries(cleanData)) {
          const col = CUSTOM_ORDER_DB_COLUMN_MAP[field] || field;
          cols.push(`"${col}"`);
          placeholders.push(`$${idx++}`);
          values.push(val);
        }
        const sql = `INSERT INTO "custom_orders" (${cols.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING *`;
        const rawResult: any = await rawPrisma.$queryRawUnsafe(sql, ...values);
        if (Array.isArray(rawResult) && rawResult.length > 0) {
          const normalized = normalizeCustomOrder(rawResult[0]);
          try { await (memoryHandler as any).create({ data: cleanData }); } catch (_) {}
          return normalized;
        }
      } catch (_) {}
    } else if (prop === 'delete') {
      const whereId = args[0]?.where?.id;
      if (whereId) {
        try {
          await rawPrisma.$executeRawUnsafe('DELETE FROM "custom_orders" WHERE "id" = $1', whereId);
          try { await (memoryHandler as any).delete({ where: { id: whereId } }); } catch (_) {}
          return { id: whereId };
        } catch (_) {}
      }
    }
  }

  // Strategy 2: Direct Supabase PostgREST client if configured
  const adminClientForOrders = supabaseAdmin || (await getSupabaseAdmin().catch(() => null));
  if (isSupabaseConfigured && adminClientForOrders) {
    try {
      if (prop === 'findMany') {
        const { data, error } = await (adminClientForOrders as any).from('custom_orders').select('*');
        if (!error && Array.isArray(data) && data.length > 0) {
          let list = data.map(normalizeCustomOrder);
          const filter = args[0]?.where;
          if (filter?.isPublic !== undefined) {
            list = list.filter((item: any) => item.isPublic === filter.isPublic);
          }
          if (filter?.paymentStatus !== undefined) {
            list = list.filter((item: any) => item.paymentStatus === filter.paymentStatus);
          }
          if (args[0]?.orderBy?.createdAt === 'desc') {
            list.sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
          }
          return list;
        }
      } else if (prop === 'findUnique' || prop === 'findFirst') {
        const whereId = args[0]?.where?.id;
        if (whereId) {
          const { data, error } = await (adminClientForOrders as any).from('custom_orders').select('*').eq('id', whereId).maybeSingle();
          if (!error && data) return normalizeCustomOrder(data);
        }
      } else if (prop === 'create') {
        const clean = cleanPrismaCustomOrderData(args[0]?.data);
        const supaData: any = {};
        for (const [k, v] of Object.entries(clean)) {
          const col = CUSTOM_ORDER_DB_COLUMN_MAP[k] || k;
          supaData[col] = v;
        }
        let { data: created, error } = await (adminClientForOrders as any).from('custom_orders').insert(supaData).select().maybeSingle();
        if (error) {
          // Retry with direct camelCase keys
          const camelData: any = {};
          for (const [k, v] of Object.entries(clean)) {
            camelData[k] = v;
          }
          const retry = await (adminClientForOrders as any).from('custom_orders').insert(camelData).select().maybeSingle();
          if (!retry.error && retry.data) {
            created = retry.data;
            error = null;
          }
        }
        if (!error && created) {
          const normalized = normalizeCustomOrder(created);
          try { await (memoryHandler as any).create({ data: clean }); } catch (_) {}
          return normalized;
        }
      } else if (prop === 'update') {
        const whereId = args[0]?.where?.id;
        const clean = cleanPrismaCustomOrderData(args[0]?.data);
        const supaData: any = {};
        for (const [k, v] of Object.entries(clean)) {
          const col = CUSTOM_ORDER_DB_COLUMN_MAP[k] || k;
          supaData[col] = v;
        }
        if (whereId) {
          let { data: updated, error } = await (adminClientForOrders as any).from('custom_orders').update(supaData).eq('id', whereId).select().maybeSingle();
          if (error) {
            // Retry with direct camelCase keys
            const camelData: any = {};
            for (const [k, v] of Object.entries(clean)) {
              camelData[k] = v;
            }
            const retry = await (adminClientForOrders as any).from('custom_orders').update(camelData).eq('id', whereId).select().maybeSingle();
            if (!retry.error && retry.data) {
              updated = retry.data;
              error = null;
            }
          }
          if (!error && updated) {
            const normalized = normalizeCustomOrder(updated);
            try { await (memoryHandler as any).update({ where: { id: whereId }, data: clean }); } catch (_) {}
            return normalized;
          }
        }
      } else if (prop === 'delete') {
        const whereId = args[0]?.where?.id;
        if (whereId) {
          await (adminClientForOrders as any).from('custom_orders').delete().eq('id', whereId);
          try { await (memoryHandler as any).delete({ where: { id: whereId } }); } catch (_) {}
          return { id: whereId };
        }
      }
    } catch (supaErr) {
      console.warn('[Supabase Bridge] Custom order error:', supaErr);
    }
  }

  if (strictProd) {
    throw new Error(
      `PostgreSQL customOrder.${prop} failed in production: ${sanitizeDbError(lastPostgresError?.message || lastDbError || 'Database unavailable')}`
    );
  }

  // Strategy 3: In-memory store fallback (restricted strictly to development/test)
  const fn = (memoryHandler as any)[prop];
  if (typeof fn === 'function') {
    const memResult = await fn(...args);
    if (prop === 'count') {
      return Number(memResult || 0);
    }
    if (prop === 'updateMany' || prop === 'deleteMany' || prop === 'createMany') {
      return { count: Number(memResult?.count ?? 0) };
    }
    if (Array.isArray(memResult)) {
      return memResult.map(normalizeCustomOrder);
    }
    if (memResult && typeof memResult === 'object') {
      return normalizeCustomOrder(memResult);
    }
    return memResult;
  }
  return null;
}

const VALID_PRISMA_CUSTOM_ORDER_REVIEW_KEYS = new Set([
  'id',
  'customOrderId',
  'userId',
  'userName',
  'rating',
  'title',
  'comment',
  'isApproved',
  'status',
  'createdAt'
]);

const CUSTOM_ORDER_REVIEW_DB_COLUMN_MAP: Record<string, string> = {
  customOrderId: 'custom_order_id',
  userId: 'user_id',
  userName: 'user_name',
  isApproved: 'is_approved'
};

export function cleanPrismaCustomOrderReviewData(data: any): any {
  if (!data || typeof data !== 'object') return data;
  const clean: any = {};
  const source = {
    ...data,
    customOrderId: data.customOrderId ?? data.custom_order_id,
    userId: data.userId ?? data.user_id,
    userName: data.userName ?? data.user_name ?? data.reviewerName ?? data.reviewer_name,
    isApproved: data.isApproved !== undefined ? Boolean(data.isApproved) : (data.is_approved !== undefined ? Boolean(data.is_approved) : true),
    status: data.status ? String(data.status).toUpperCase() : (data.isApproved === false ? 'PENDING' : 'APPROVED'),
    createdAt: data.createdAt ?? data.created_at
  };

  for (const k of Object.keys(source)) {
    if (VALID_PRISMA_CUSTOM_ORDER_REVIEW_KEYS.has(k) && source[k] !== undefined) {
      let v = source[k];
      if (k === 'createdAt' && v) {
        if (typeof v === 'string' || typeof v === 'number') {
          const d = new Date(v);
          if (!isNaN(d.getTime())) v = d;
        }
      }
      clean[k] = v;
    }
  }
  return clean;
}

async function executeResilientCustomOrderReviewQuery(prop: string, args: any[]): Promise<any> {
  const memoryHandler = memoryStore.createModelHandler('customOrderReview');
  const strictProd = isStrictProductionMode();
  let lastPostgresError: any = null;

  if (strictProd && !hasDatabaseUrl) {
    throw new Error('PostgreSQL DATABASE_URL is required in production. In-memory fallback is disabled.');
  }

  if (hasDatabaseUrl) {
    if (!dbSchemaEnsured && isRuntimeDdlAllowed()) {
      await ensureDbSchema().catch(() => {});
    }

    try {
      const rawModel = (rawPrisma as any).customOrderReview;
      if (rawModel && typeof rawModel[prop] === 'function') {
        const sanitizedArgs = args.map((arg: any) => {
          if (!arg || typeof arg !== 'object') return arg;
          const cloned = { ...arg };
          if (cloned.data) {
            cloned.data = cleanPrismaCustomOrderReviewData(cloned.data);
          }
          if (cloned.create) {
            cloned.create = cleanPrismaCustomOrderReviewData(cloned.create);
          }
          if (cloned.update) {
            cloned.update = cleanPrismaCustomOrderReviewData(cloned.update);
          }
          return cloned;
        });

        const result = await rawModel[prop](...sanitizedArgs);
        if (prop === 'count') {
          return Number(result || 0);
        }
        if (prop === 'findMany') {
          return Array.isArray(result) ? result.map(normalizeCustomOrderReview) : [];
        }
        if (prop === 'findUnique' || prop === 'findFirst') {
          return result ? normalizeCustomOrderReview(result) : null;
        }
        if (Array.isArray(result)) {
          return result.map(normalizeCustomOrderReview);
        }
        if (result && typeof result === 'object' && !Array.isArray(result)) {
          const normalized = normalizeCustomOrderReview(result);
          if (!strictProd) {
            try {
              if (prop === 'create' || prop === 'upsert') {
                await (memoryHandler as any).upsert({ where: { id: normalized.id }, update: normalized, create: normalized });
              } else if (prop === 'update') {
                await (memoryHandler as any).update({ where: args[0]?.where, data: normalized });
              } else if (prop === 'delete') {
                await (memoryHandler as any).delete({ where: args[0]?.where });
              }
            } catch (_) {}
          }
          return normalized;
        }
        return result;
      }
    } catch (prismaErr: any) {
      lastPostgresError = prismaErr;
      console.warn('[Prisma Review] Standard call threw:', sanitizeDbError(prismaErr?.message || prismaErr));
    }

    if (prop === 'findMany') {
      const queries = [
        'SELECT * FROM "custom_order_reviews" ORDER BY "createdAt" DESC',
        'SELECT * FROM "custom_order_reviews" ORDER BY "created_at" DESC',
        'SELECT * FROM custom_order_reviews ORDER BY created_at DESC',
        'SELECT * FROM "custom_order_reviews"',
        'SELECT * FROM custom_order_reviews'
      ];
      for (const q of queries) {
        try {
          const rawRows = await rawPrisma.$queryRawUnsafe(q);
          if (Array.isArray(rawRows) && rawRows.length > 0) {
            let list = rawRows.map(normalizeCustomOrderReview);
            const filter = args[0]?.where;
            if (filter?.isApproved !== undefined) {
              list = list.filter((r: any) => r.isApproved === filter.isApproved);
            }
            if (filter?.customOrderId?.in && Array.isArray(filter.customOrderId.in)) {
              list = list.filter((r: any) => filter.customOrderId.in.includes(r.customOrderId));
            } else if (filter?.customOrderId) {
              list = list.filter((r: any) => r.customOrderId === filter.customOrderId);
            }
            return list;
          }
        } catch (_) {}
      }
    } else if (prop === 'findUnique' || prop === 'findFirst') {
      const whereId = args[0]?.where?.id;
      if (whereId) {
        const queries = [
          'SELECT * FROM "custom_order_reviews" WHERE "id" = $1 LIMIT 1',
          'SELECT * FROM custom_order_reviews WHERE id = $1 LIMIT 1'
        ];
        for (const q of queries) {
          try {
            const rawRows: any = await rawPrisma.$queryRawUnsafe(q, whereId);
            if (Array.isArray(rawRows) && rawRows.length > 0) {
              return normalizeCustomOrderReview(rawRows[0]);
            }
          } catch (_) {}
        }
      }
    } else if (prop === 'create') {
      const cleanData = cleanPrismaCustomOrderReviewData(args[0]?.data || {});
      const id = cleanData.id || `cor-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`;
      cleanData.id = id;

      // Ensure custom_order exists for customOrderId to satisfy any potential foreign key
      const orderId = cleanData.customOrderId || 'general';
      try {
        await rawPrisma.$executeRawUnsafe(
          `INSERT INTO "custom_orders" ("id", "customerName", "phone", "amount", "isPublic") VALUES ($1, $2, $3, $4, $5) ON CONFLICT ("id") DO NOTHING`,
          orderId,
          'Custom Order Customer',
          '0000000000',
          0,
          true
        );
      } catch (_) {}

      // Try camelCase raw SQL insert
      try {
        const cols: string[] = [];
        const placeholders: string[] = [];
        const values: any[] = [];
        let idx = 1;
        for (const [field, val] of Object.entries(cleanData)) {
          cols.push(`"${field}"`);
          placeholders.push(`$${idx++}`);
          values.push(val);
        }
        const sql = `INSERT INTO "custom_order_reviews" (${cols.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING *`;
        const rawResult: any = await rawPrisma.$queryRawUnsafe(sql, ...values);
        if (Array.isArray(rawResult) && rawResult.length > 0) {
          const normalized = normalizeCustomOrderReview(rawResult[0]);
          try { await (memoryHandler as any).create({ data: cleanData }); } catch (_) {}
          return normalized;
        }
      } catch (_) {}

      // Try snake_case raw SQL insert
      try {
        const cols: string[] = [];
        const placeholders: string[] = [];
        const values: any[] = [];
        let idx = 1;
        for (const [field, val] of Object.entries(cleanData)) {
          const col = CUSTOM_ORDER_REVIEW_DB_COLUMN_MAP[field] || field;
          cols.push(`"${col}"`);
          placeholders.push(`$${idx++}`);
          values.push(val);
        }
        const sql = `INSERT INTO "custom_order_reviews" (${cols.join(', ')}) VALUES (${placeholders.join(', ')}) RETURNING *`;
        const rawResult: any = await rawPrisma.$queryRawUnsafe(sql, ...values);
        if (Array.isArray(rawResult) && rawResult.length > 0) {
          const normalized = normalizeCustomOrderReview(rawResult[0]);
          try { await (memoryHandler as any).create({ data: cleanData }); } catch (_) {}
          return normalized;
        }
      } catch (_) {}
    } else if (prop === 'update') {
      const whereId = args[0]?.where?.id;
      const rawData = cleanPrismaCustomOrderReviewData(args[0]?.data || {});
      if (whereId && Object.keys(rawData).length > 0) {
        try {
          const setClauses: string[] = [];
          const values: any[] = [];
          let idx = 1;
          for (const [field, val] of Object.entries(rawData)) {
            setClauses.push(`"${field}" = $${idx++}`);
            values.push(val);
          }
          values.push(whereId);
          const sql = `UPDATE "custom_order_reviews" SET ${setClauses.join(', ')} WHERE "id" = $${idx} RETURNING *`;
          const rawResult: any = await rawPrisma.$queryRawUnsafe(sql, ...values);
          if (Array.isArray(rawResult) && rawResult.length > 0) {
            const normalized = normalizeCustomOrderReview(rawResult[0]);
            try { await (memoryHandler as any).update({ where: { id: whereId }, data: rawData }); } catch (_) {}
            return normalized;
          }
        } catch (_) {}
      }
    } else if (prop === 'delete') {
      const whereId = args[0]?.where?.id;
      if (whereId) {
        try {
          await rawPrisma.$executeRawUnsafe('DELETE FROM "custom_order_reviews" WHERE "id" = $1', whereId);
          try { await (memoryHandler as any).delete({ where: { id: whereId } }); } catch (_) {}
          return { id: whereId };
        } catch (_) {}
      }
    }
  }

  const adminClientForReviews = supabaseAdmin || (await getSupabaseAdmin().catch(() => null));
  if (isSupabaseConfigured && adminClientForReviews) {
    try {
      if (prop === 'findMany') {
        const { data, error } = await (adminClientForReviews as any).from('custom_order_reviews').select('*');
        if (!error && Array.isArray(data) && data.length > 0) {
          let list = data.map(normalizeCustomOrderReview);
          const filter = args[0]?.where;
          if (filter?.isApproved !== undefined) {
            list = list.filter((r: any) => r.isApproved === filter.isApproved);
          }
          if (filter?.customOrderId?.in && Array.isArray(filter.customOrderId.in)) {
            list = list.filter((r: any) => filter.customOrderId.in.includes(r.customOrderId));
          } else if (filter?.customOrderId) {
            list = list.filter((r: any) => r.customOrderId === filter.customOrderId);
          }
          return list;
        }
      } else if (prop === 'create') {
        const itemData = cleanPrismaCustomOrderReviewData(args[0]?.data);
        const { data: created, error } = await (adminClientForReviews as any).from('custom_order_reviews').insert(itemData).select().maybeSingle();
        if (!error && created) {
          const normalized = normalizeCustomOrderReview(created);
          try { await (memoryHandler as any).create({ data: itemData }); } catch (_) {}
          return normalized;
        }
      } else if (prop === 'update') {
        const whereId = args[0]?.where?.id;
        const itemData = cleanPrismaCustomOrderReviewData(args[0]?.data);
        if (whereId) {
          const { data: updated, error } = await (adminClientForReviews as any).from('custom_order_reviews').update(itemData).eq('id', whereId).select().maybeSingle();
          if (!error && updated) {
            const normalized = normalizeCustomOrderReview(updated);
            try { await (memoryHandler as any).update({ where: { id: whereId }, data: itemData }); } catch (_) {}
            return normalized;
          }
        }
      } else if (prop === 'delete') {
        const whereId = args[0]?.where?.id;
        if (whereId) {
          await (adminClientForReviews as any).from('custom_order_reviews').delete().eq('id', whereId);
          try { await (memoryHandler as any).delete({ where: { id: whereId } }); } catch (_) {}
          return { id: whereId };
        }
      }
    } catch (supaErr) {
      console.warn('[Supabase Bridge] Review error:', supaErr);
    }
  }

  if (strictProd) {
    throw new Error(
      `PostgreSQL customOrderReview.${prop} failed in production: ${sanitizeDbError(lastPostgresError?.message || lastDbError || 'Database unavailable')}`
    );
  }

  const fn = (memoryHandler as any)[prop];
  if (typeof fn === 'function') {
    const memResult = await fn(...args);
    if (Array.isArray(memResult)) {
      return memResult.map(normalizeCustomOrderReview);
    }
    if (memResult && typeof memResult === 'object') {
      return normalizeCustomOrderReview(memResult);
    }
    return memResult;
  }
  return null;
}

function createModelProxy(modelName: string | symbol) {
  if (typeof modelName !== 'string') {
    return undefined;
  }
  const memoryHandler = memoryStore.createModelHandler(modelName);

  return new Proxy({}, {
    get(_target, prop: string | symbol) {
      if (typeof prop !== 'string') {
        return undefined;
      }
      return async (...args: any[]) => {
        const strictProd = isStrictProductionMode();

        // High resilience routing for custom orders and reviews
        if (modelName === 'customOrder') {
          return executeResilientCustomOrderQuery(prop, args);
        }
        if (modelName === 'customOrderReview') {
          return executeResilientCustomOrderReviewQuery(prop, args);
        }

        if (!hasDatabaseUrl) {
          if (strictProd) {
            throw new Error(`DATABASE_URL is not configured. Cannot execute ${modelName}.${prop} in production.`);
          }
          const fn = (memoryHandler as any)[prop];
          if (typeof fn === 'function') {
            return fn(...args);
          }
          return null;
        }

        const rawModel = (rawPrisma as any)[modelName];
        if (!rawModel || typeof rawModel[prop] !== 'function') {
          if (!strictProd) {
            const fn = (memoryHandler as any)[prop];
            if (typeof fn === 'function') {
              return fn(...args);
            }
          }
          throw new Error(`Method '${prop}' does not exist on Prisma model '${modelName}'.`);
        }

        const backoffs = [250, 500, 1000];
        let lastError: any;

        for (let attempt = 0; attempt <= backoffs.length; attempt++) {
          try {
            const result = await rawModel[prop](...args);
            lastDbError = null;
            return result;
          } catch (err: any) {
            lastError = err;
            const queryName = `${modelName}.${prop}`;
            const errorMessage = sanitizeDbError(err?.message || String(err));
            const timestamp = new Date().toISOString();

            // Check if table is missing in database (Prisma P2021 or Postgres relation does not exist)
            const isTableMissing =
              err?.code === 'P2021' ||
              errorMessage.toLowerCase().includes('does not exist') ||
              (errorMessage.toLowerCase().includes('relation') && errorMessage.toLowerCase().includes('does not exist'));

            if (isTableMissing) {
              if (!isRuntimeDdlAllowed()) {
                lastDbError = errorMessage;
                console.error(`[${timestamp}] Missing database table/column in production for ${queryName}. Run Prisma migrations (npx prisma migrate deploy). Error: ${errorMessage}`);
                throw err;
              }
              console.warn(`[${timestamp}] Table for model '${modelName}' is missing in database. Attempting dev/test auto-creation...`);
              try {
                await ensureDbSchema();
                const retryResult = await rawModel[prop](...args);
                lastDbError = null;
                return retryResult;
              } catch (retryErr: any) {
                lastDbError = sanitizeDbError(retryErr?.message || String(retryErr));
                if (!strictProd) {
                  console.warn(`[${timestamp}] Auto-creation failed or query retry failed: ${lastDbError}. Falling back to memory store for ${queryName}.`);
                  const fn = (memoryHandler as any)[prop];
                  if (typeof fn === 'function') {
                    return fn(...args);
                  }
                }
                throw retryErr;
              }
            }

            // Check if database server is unreachable, connection refused, or timed out
            const isDbConnectionFailure =
              err?.name === 'PrismaClientInitializationError' ||
              err?.name === 'PrismaClientRustPanicError' ||
              (typeof err?.code === 'string' && (err.code.startsWith('P1') || err.code === 'P2021')) ||
              errorMessage.toLowerCase().includes("can't reach database server") ||
              errorMessage.toLowerCase().includes('connection refused') ||
              errorMessage.toLowerCase().includes('connection terminated') ||
              errorMessage.toLowerCase().includes('connection timeout') ||
              errorMessage.toLowerCase().includes('timed out') ||
              errorMessage.toLowerCase().includes('database does not exist') ||
              errorMessage.toLowerCase().includes('authentication failed');

            if (isDbConnectionFailure) {
              lastDbError = errorMessage;
              if (!strictProd) {
                console.warn(`[${timestamp}] Database connection failure in ${queryName}: ${errorMessage}. Serving from dev/test memory store.`);
                const fn = (memoryHandler as any)[prop];
                if (typeof fn === 'function') {
                  return fn(...args);
                }
              }
            }

            // Do not retry on deterministic request / validation / constraint errors
            const isNonRetryable =
              err?.name === 'PrismaClientKnownRequestError' ||
              err?.name === 'PrismaClientValidationError' ||
              (typeof err?.code === 'string' && err.code.startsWith('P2'));

            if (isNonRetryable) {
              throw err;
            }

            if (attempt < backoffs.length) {
              const retryNumber = attempt + 1;
              const delay = backoffs[attempt];
              console.error(
                `[${timestamp}] Prisma Query Error in ${queryName} | Retry Number: ${retryNumber}/3 | Delay: ${delay}ms | Error: ${errorMessage}`
              );
              await new Promise((resolve) => setTimeout(resolve, delay));
            } else {
              console.error(
                `[${timestamp}] Prisma Query Max Retries Reached for ${queryName} | Final Error: ${errorMessage}`
              );
            }
          }
        }

        // Final fallback: strictly disabled in production; dev/test only
        lastDbError = sanitizeDbError(lastError?.message || 'Database query failed after retries');
        if (!strictProd) {
          const fallbackFn = (memoryHandler as any)[prop];
          if (typeof fallbackFn === 'function') {
            console.warn(`[${new Date().toISOString()}] Failover triggered for ${modelName}.${prop}. Serving from in-memory fallback store.`);
            return fallbackFn(...args);
          }
        }

        throw lastError;
      };
    }
  });
}

export const prisma = new Proxy(rawPrisma, {
  get(target, prop: string | symbol) {
    if (typeof prop === 'symbol') {
      return (target as any)[prop];
    }
    if (prop === '$connect' || prop === '$disconnect') {
      return async () => {};
    }
    if (prop === '$transaction') {
      return async (cbOrArray: any, options?: { maxWait?: number; timeout?: number; isolationLevel?: any }) => {
        if (!hasDatabaseUrl) {
          if (isStrictProductionMode()) {
            throw new Error('DATABASE_URL is not configured. Transactions require PostgreSQL in production.');
          }
          const snapshot = memoryStore.snapshot();
          if (typeof cbOrArray === 'function') {
            try {
              return await cbOrArray(prisma);
            } catch (err) {
              memoryStore.restore(snapshot);
              throw err;
            }
          }
          if (Array.isArray(cbOrArray)) {
            try {
              return await Promise.all(cbOrArray);
            } catch (err) {
              memoryStore.restore(snapshot);
              throw err;
            }
          }
          return null;
        }
        if (typeof cbOrArray === 'function') {
          return rawPrisma.$transaction(
            async (rawTx: any) => {
              return cbOrArray(rawTx);
            },
            { maxWait: 10000, timeout: 25000, ...(options || {}) }
          );
        }
        return rawPrisma.$transaction(cbOrArray, options);
      };
    }
    if (prop in target && typeof (target as any)[prop] === 'function') {
      return (...args: any[]) => {
        if (!hasDatabaseUrl) {
          if (isStrictProductionMode()) {
            throw new Error(`DATABASE_URL is not configured. Cannot run ${String(prop)} in production.`);
          }
          return null;
        }
        return (target as any)[prop](...args);
      };
    }
    return createModelProxy(prop);
  }
}) as PrismaClient;

export default prisma;
