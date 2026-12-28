import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { PGlite } from '@electric-sql/pglite';

const MIGRATIONS_DIR = path.resolve('prisma/migrations');
const PENDING_MIGRATIONS = [
  '20261218000000_custom_orders_gst_delhivery_notifications',
  '20261218010000_db_idempotency_unique_constraints',
  '20261222000000_phase2_gst_invoicing_hsn_credit_notes',
  '20261222010000_phase2_gst_compliance_hardening',
  '20261228000000_custom_order_advance_balance_payments'
];

const ALL_MIGRATIONS = fs
  .readdirSync(MIGRATIONS_DIR)
  .filter((f) => fs.statSync(path.join(MIGRATIONS_DIR, f)).isDirectory())
  .sort();

function generateCanonicalPrismaSql(): string {
  const bin = path.resolve('node_modules/.bin/prisma');
  return execSync(
    `${bin} migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script`,
    {
      encoding: 'utf8',
      env: {
        ...process.env,
        DATABASE_URL: 'postgresql://dummy:dummy@localhost:5432/dummy'
      }
    }
  );
}

async function buildPreMigrationBaseline(pg: PGlite, canonicalSql: string) {
  await pg.exec(canonicalSql);

  const tablesCreatedByMigrations = [
    'custom_order_payments',
    'invoice_audit_logs',
    'invoice_access_tokens',
    'invoice_generation_jobs',
    'credit_notes',
    'invoice_items',
    'invoices',
    'invoice_sequences',
    'hsn_sac_master',
    'company_gst_settings',
    'cashfree_webhook_events',
    'custom_order_reviews',
    'custom_orders',
    'order_item_customization_images',
    'cart_item_customization_images'
  ];
  for (const t of tablesCreatedByMigrations) {
    await pg.exec(`DROP TABLE IF EXISTS "${t}" CASCADE;`);
  }

  const preExistingAddedCols: Record<string, string[]> = {
    orders: [
      'shippingProvider', 'awbNumber', 'trackingNumber', 'shipmentId', 'estimatedDelivery', 'shipmentStatus',
      'pickupRequested', 'labelUrl', 'trackingUrl', 'manifestUrl', 'lastTrackingUpdate', 'trackingHistory',
      'deliveryMethod', 'gstMode', 'supplierState', 'placeOfSupplyState', 'taxableAmount', 'cgstAmount',
      'sgstAmount', 'igstAmount', 'deliveryGstAmount',
      'customerBillingType', 'customerLegalName', 'customerGstin', 'billingState', 'billingPincode',
      'placeOfSupplyRule', 'shippingTaxTreatment'
    ],
    products: [
      'weight', 'length', 'width', 'height',
      'requiresCustomization', 'requiresImageUpload', 'minimumImageUploads', 'maximumImageUploads',
      'hsnSacId', 'hsnSacCode', 'gstMode'
    ],
    product_variants: ['colour', 'wattage'],
    order_items: [
      'skuSnapshot', 'selectedColour', 'selectedWattage', 'customizationText',
      'hsnSacCode', 'gstRate', 'taxableAmount', 'gstAmount', 'cgstAmount', 'sgstAmount', 'igstAmount'
    ],
    cart_items: ['customizationText']
  };
  for (const [tbl, cols] of Object.entries(preExistingAddedCols)) {
    for (const c of cols) {
      await pg.exec(`ALTER TABLE "${tbl}" DROP COLUMN IF EXISTS "${c}" CASCADE;`);
    }
  }
}

describe('PostgreSQL Schema & Prisma Migration Chain Audit (PGlite)', () => {
  it('applies all 12 migrations in order with 100% catalog parity, preserves historical data, and idempotently backfills custom_order_payments', async () => {
    expect(ALL_MIGRATIONS.length).toBe(12);
    const canonicalSql = generateCanonicalPrismaSql();

    // Reference DB directly from prisma/schema.prisma
    const refDb = new PGlite();
    await refDb.exec(canonicalSql);

    // Pre-migration DB simulating production prior to 20261218000000
    const migDb = new PGlite();
    await buildPreMigrationBaseline(migDb, canonicalSql);

    // Apply only pre-2026-12-18 migrations first (simulating current production state)
    const olderMigrations = ALL_MIGRATIONS.filter((m) => !PENDING_MIGRATIONS.includes(m));
    for (const folder of olderMigrations) {
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, folder, 'migration.sql'), 'utf8');
      await migDb.exec(sql);
    }

    // Seed historical production data (legacy Razorpay custom orders, user, category, product, order, setting)
    await migDb.exec(`
      INSERT INTO "users" ("id","name","email","password","role","updatedAt")
      VALUES ('u-hist-1','Historical Buyer','hist@example.com','hashed','CUSTOMER',CURRENT_TIMESTAMP);

      INSERT INTO "categories" ("id","name","slug","updatedAt")
      VALUES ('cat-hist-1','Lamps','lamps',CURRENT_TIMESTAMP);

      INSERT INTO "products" ("id","name","slug","sku","price","mrp","categoryId","updatedAt")
      VALUES ('prod-hist-1','Legacy Lamp','legacy-lamp','SKU-HIST-1',1299.00,1499.00,'cat-hist-1',CURRENT_TIMESTAMP);

      INSERT INTO "site_settings" ("id","key","value","updatedAt")
      VALUES ('set-hist-1','gst_settings','{"defaultPricingMode":"INCLUSIVE","supplierState":"Telangana"}'::jsonb,CURRENT_TIMESTAMP);

      INSERT INTO "custom_orders" (
        "id","customerName","phone","email","description","amount","deliveryType",
        "paymentStatus","razorpayOrderId","razorpayQrId","paidAt"
      ) VALUES
      ('N3D-CO-HIST-01','Legacy Buyer 1','9876543210','b1@example.com','Legacy 3D Print',1500.00,'STORE_PICKUP','PAID','order_rzp_001','qr_rzp_001',CURRENT_TIMESTAMP),
      ('N3D-CO-HIST-02','Legacy Buyer 2','9876543211','b2@example.com','Legacy Lithophane',2499.00,'HOME_DELIVERY','AWAITING_PAYMENT','order_rzp_002','qr_rzp_002',NULL);
    `);

    // 1. Reproduce EXACT production error before pending migrations are applied
    await expect(
      migDb.query(`
        INSERT INTO "custom_orders" ("id","customerName","phone","amount","quantity")
        VALUES ('N3D-CO-FAIL-1','Fail Test','9876500002',500.00,2)
      `)
    ).rejects.toThrow(/quantity.*does not exist/i);

    // 2. Apply first 4 pending migrations (simulating Phase 2 production state BEFORE extension)
    for (const folder of PENDING_MIGRATIONS.slice(0, 4)) {
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, folder, 'migration.sql'), 'utf8');
      await migDb.exec(sql);
    }

    // Seed pre-extension Cashfree PAID and Manual PAID orders to test historical backfill
    await migDb.exec(`
      INSERT INTO "custom_orders" (
        "id","customerName","phone","amount","finalPayableAmount","paymentStatus",
        "cashfreeOrderId","cashfreeLinkId","cashfreePaymentId","paymentVerificationSource","paidAt"
      ) VALUES
      ('N3D-CO-HIST-03','Cashfree Buyer','9876543213',3200.00,3200.00,'PAID','cf_hist_003','cf_link_003','cf_pay_003','WEBHOOK',CURRENT_TIMESTAMP),
      ('N3D-CO-HIST-04','Manual Buyer','9876543214',4100.00,4100.00,'PAID',NULL,NULL,NULL,'MANUAL_OFFLINE',CURRENT_TIMESTAMP);
    `);

    // 3. Apply 12th additive migration (advance & balance payments)
    const extSql = fs.readFileSync(path.join(MIGRATIONS_DIR, PENDING_MIGRATIONS[4], 'migration.sql'), 'utf8');
    await migDb.exec(extSql);

    // 4. Verify idempotency: re-running all 5 pending migrations succeeds without error or duplicate backfill rows
    for (const folder of PENDING_MIGRATIONS) {
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, folder, 'migration.sql'), 'utf8');
      await migDb.exec(sql);
    }

    // 5. Verify historical records are 100% preserved & backfilled idempotently into custom_order_payments
    const histRows = await migDb.query<any>(`
      SELECT "id","amount","quantity","unitPrice","razorpayOrderId","razorpayQrId","paymentStatus","cashfreeOrderId","idempotencyKey","totalReceivedAmount","outstandingBalance"
      FROM "custom_orders" WHERE "id" IN ('N3D-CO-HIST-01','N3D-CO-HIST-02','N3D-CO-HIST-03','N3D-CO-HIST-04') ORDER BY "id"
    `);
    expect(histRows.rows).toHaveLength(4);
    expect(histRows.rows[0].razorpayOrderId).toBe('order_rzp_001');
    expect(histRows.rows[0].razorpayQrId).toBe('qr_rzp_001');
    expect(Number(histRows.rows[0].amount)).toBe(1500);
    expect(Number(histRows.rows[0].totalReceivedAmount)).toBe(1500);
    expect(Number(histRows.rows[0].outstandingBalance)).toBe(0);
    expect(Number(histRows.rows[0].quantity)).toBe(1);
    expect(histRows.rows[0].unitPrice).toBeNull();
    expect(histRows.rows[0].cashfreeOrderId).toBeNull();
    expect(histRows.rows[1].razorpayOrderId).toBe('order_rzp_002');
    expect(Number(histRows.rows[1].totalReceivedAmount)).toBe(0);
    expect(Number(histRows.rows[1].outstandingBalance)).toBe(2499);
    expect(histRows.rows[1].idempotencyKey).toBeNull();

    const backfilledLedger = await migDb.query<any>(`
      SELECT "customOrderId","purpose","receivedAmount","paymentProvider","paymentMethod","status","cashfreePaymentId","verificationSource","adminRemarks","qrGeneratedAt","verifiedAt"
      FROM "custom_order_payments" ORDER BY "customOrderId"
    `);
    // Only the 3 PAID historical orders get backfilled SUCCESS rows (unpaid stays without fake payment)
    expect(backfilledLedger.rows).toHaveLength(3);
    expect(backfilledLedger.rows[0].customOrderId).toBe('N3D-CO-HIST-01');
    expect(backfilledLedger.rows[0].paymentProvider).toBe('RAZORPAY');
    expect(backfilledLedger.rows[0].paymentMethod).toBeNull();
    expect(backfilledLedger.rows[0].qrGeneratedAt).toBeNull();
    expect(backfilledLedger.rows[0].verificationSource).toBe('HISTORICAL_RECONCILIATION_REQUIRED');
    expect(backfilledLedger.rows[0].adminRemarks).toContain('RECONCILIATION_REQUIRED');
    expect(Number(backfilledLedger.rows[0].receivedAmount)).toBe(1500);
    expect(backfilledLedger.rows[1].customOrderId).toBe('N3D-CO-HIST-03');
    expect(backfilledLedger.rows[1].paymentProvider).toBe('CASHFREE');
    expect(backfilledLedger.rows[1].cashfreePaymentId).toBe('cf_pay_003');
    expect(backfilledLedger.rows[1].verificationSource).toBe('HISTORICAL_RECONCILIATION_REQUIRED');
    expect(Number(backfilledLedger.rows[1].receivedAmount)).toBe(3200);
    expect(backfilledLedger.rows[2].customOrderId).toBe('N3D-CO-HIST-04');
    expect(backfilledLedger.rows[2].paymentProvider).toBe('MANUAL');
    expect(backfilledLedger.rows[2].verificationSource).toBe('HISTORICAL_RECONCILIATION_REQUIRED');
    expect(Number(backfilledLedger.rows[2].receivedAmount)).toBe(4100);

    // Verify ON DELETE RESTRICT prevents deleting a custom order with ledger payment history
    await expect(
      migDb.query(`DELETE FROM "custom_orders" WHERE "id" = 'N3D-CO-HIST-03'`)
    ).rejects.toThrow();

    // Verify historical product, user, and site_settings untouched
    expect((await migDb.query(`SELECT "sku" FROM "products" WHERE "id"='prod-hist-1'`)).rows[0]).toEqual({ sku: 'SKU-HIST-1' });
    expect((await migDb.query(`SELECT "email" FROM "users" WHERE "id"='u-hist-1'`)).rows[0]).toEqual({ email: 'hist@example.com' });
    expect((await migDb.query(`SELECT "key" FROM "site_settings" WHERE "id"='set-hist-1'`)).rows[0]).toEqual({ key: 'gst_settings' });

    // 5. Verify full catalog parity against prisma/schema.prisma (tables, columns, types, nullability, FKs)
    const getTables = async (db: PGlite) =>
      (await db.query<{ table_name: string }>(`
        SELECT table_name FROM information_schema.tables
        WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name
      `)).rows.map((r) => r.table_name);

    expect(await getTables(migDb)).toEqual(await getTables(refDb));

    const getCols = async (db: PGlite) =>
      (await db.query<any>(`
        SELECT table_name, column_name, udt_name, numeric_precision, numeric_scale, is_nullable
        FROM information_schema.columns WHERE table_schema='public'
      `)).rows;

    const refCols = new Map((await getCols(refDb)).map((c) => [`${c.table_name}.${c.column_name}`, c]));
    const migCols = new Map((await getCols(migDb)).map((c) => [`${c.table_name}.${c.column_name}`, c]));

    const missingCols: string[] = [];
    const mismatchCols: string[] = [];
    for (const [k, rc] of refCols.entries()) {
      const mc = migCols.get(k);
      if (!mc) {
        missingCols.push(k);
      } else if (
        rc.udt_name !== mc.udt_name ||
        rc.numeric_precision !== mc.numeric_precision ||
        rc.numeric_scale !== mc.numeric_scale ||
        rc.is_nullable !== mc.is_nullable
      ) {
        mismatchCols.push(k);
      }
    }
    expect(missingCols).toEqual([]);
    expect(mismatchCols).toEqual([]);

    const getFks = async (db: PGlite) =>
      (await db.query<any>(`
        SELECT tc.table_name, kcu.column_name, ccu.table_name AS ref_tbl, ccu.column_name AS ref_col, rc.delete_rule, rc.update_rule
        FROM information_schema.table_constraints tc
        JOIN information_schema.key_column_usage kcu ON tc.constraint_name=kcu.constraint_name AND tc.table_schema=kcu.table_schema
        JOIN information_schema.constraint_column_usage ccu ON tc.constraint_name=ccu.constraint_name AND tc.table_schema=ccu.table_schema
        JOIN information_schema.referential_constraints rc ON tc.constraint_name=rc.constraint_name AND tc.table_schema=rc.constraint_schema
        WHERE tc.constraint_type='FOREIGN KEY' AND tc.table_schema='public'
      `)).rows
        .map((r) => `${r.table_name}.${r.column_name}->${r.ref_tbl}.${r.ref_col}|${r.delete_rule}|${r.update_rule}`)
        .sort();

    expect(await getFks(migDb)).toEqual(await getFks(refDb));

    // 6. Verify Store Pickup, Home Delivery, and multi-item custom_orders inserts with ALL Prisma create columns
    await migDb.query(`
      INSERT INTO "hsn_sac_master" ("id","code","codeType","description","gstRate")
      VALUES ('hsn-test-1','39269099','HSN','3D Printed Plastic Articles',18.00)
    `);

    await migDb.query(`
      INSERT INTO "custom_orders" (
        "id","idempotencyKey","customerName","phone","email","description","customOrderName",
        "imageUrl","isPublic","quantity","unitPrice","productSubtotal","discountAmount","taxableAmount",
        "gstMode","gstRate","hsnSacId","hsnSacCode","customerBillingType","customerLegalName","customerGstin",
        "billingAddressLine1","billingCity","billingState","billingPincode","itemsJson",
        "supplierState","placeOfSupplyState","cgstAmount","sgstAmount","igstAmount","totalGstAmount",
        "deliveryCharges","deliveryGstRate","deliveryGstAmount","finalPayableAmount","amount",
        "deliveryType","deliveryAddressLine1","deliveryCity","deliveryState","deliveryPincode",
        "packageLengthCm","packageWidthCm","packageHeightCm","actualWeightKg","volumetricWeightKg",
        "chargeableWeightKg","volumetricDivisor","delhiveryServiceable","delhiveryServiceType",
        "delhiveryEstimatedDays","delhiveryEstimatedText","previewApprovedAt","previewApprovalHash",
        "paymentStatus","cashfreeOrderId","cashfreeLinkId","isSimulated","qrRegeneratedCount",
        "emailNotificationStatus","smsNotificationStatus","paymentVerificationSource","placeOfSupplyRule",
        "shippingTaxTreatment"
      ) VALUES (
        'N3D-CO-PG-01','idem-pg-1','PG Buyer','9876500111','pg@example.com','Multi item order','Custom Bike Kit',
        NULL,false,3,500.00,1500.00,0.00,1500.00,
        'EXCLUSIVE',18.00,'hsn-test-1','39269099','B2B','PG Buyer Pvt Ltd','09ABCDE1234F1Z5',
        'Sector 62','Noida','Uttar Pradesh','201301',
        '[{"name":"Frame","quantity":1,"unitPrice":900,"gstRate":18},{"name":"Stand","quantity":2,"unitPrice":300,"gstRate":18}]'::jsonb,
        'Telangana','Uttar Pradesh',0.00,0.00,270.00,270.00,
        120.00,18.00,21.60,1911.60,1911.60,
        'HOME_DELIVERY','Sector 62','Noida','Uttar Pradesh','201301',
        20,15,10,0.8,0.6,0.8,5000,true,'SURFACE',5,'4-5 days',CURRENT_TIMESTAMP,'hash-abc',
        'AWAITING_PAYMENT','cf_pg_001','cf_link_001',false,0,
        'PENDING','PENDING','PENDING','INTER_STATE_DELIVERY','COMPOSITE_PRINCIPAL'
      ) RETURNING *;
    `);

    // 7. Verify UNIQUE constraints enforce idempotency while allowing multiple NULLs
    await expect(
      migDb.query(`
        INSERT INTO "custom_orders" ("id","idempotencyKey","customerName","phone","amount","quantity")
        VALUES ('N3D-CO-PG-DUP','idem-pg-1','Dup Buyer','9876500112',500.00,1)
      `)
    ).rejects.toThrow();

    await expect(
      migDb.query(`
        INSERT INTO "custom_orders" ("id","cashfreeOrderId","customerName","phone","amount","quantity")
        VALUES ('N3D-CO-PG-DUP2','cf_pg_001','Dup Buyer','9876500113',500.00,1)
      `)
    ).rejects.toThrow();

    // 8. Store Pickup with NULL Cashfree IDs succeeds alongside historical NULL rows
    await migDb.query(`
      INSERT INTO "custom_orders" (
        "id","customerName","phone","amount","quantity","deliveryType","deliveryCharges","paymentStatus"
      ) VALUES ('N3D-CO-PG-PICKUP','Pickup Buyer','9876500114',800.00,2,'STORE_PICKUP',0.00,'PENDING_QR')
    `);

    // 9. Verify migration_lock.toml exists and targets postgresql
    const lockPath = path.join(MIGRATIONS_DIR, 'migration_lock.toml');
    expect(fs.existsSync(lockPath)).toBe(true);
    expect(fs.readFileSync(lockPath, 'utf8')).toContain('provider = "postgresql"');

    await refDb.close();
    await migDb.close();
  }, 30000);
});
