import { describe, it, expect } from 'vitest';
import fs from 'fs';
import path from 'path';
import { createInterface } from 'node:readline';
import { spawn } from 'child_process';
import { PGlite } from '@electric-sql/pglite';

const MIGRATIONS_DIR = path.resolve('prisma/migrations');
const PENDING_MIGRATIONS = [
  '20261218000000_custom_orders_gst_delhivery_notifications',
  '20261218010000_db_idempotency_unique_constraints',
  '20261222000000_phase2_gst_invoicing_hsn_credit_notes',
  '20261222010000_phase2_gst_compliance_hardening',
  '20261229000000_custom_payment_ledger'
];

const ALL_MIGRATIONS = fs
  .readdirSync(MIGRATIONS_DIR)
  .filter((f) => fs.statSync(path.join(MIGRATIONS_DIR, f)).isDirectory())
  .sort();

async function generateCanonicalPrismaSql(): Promise<string> {
  // Invoke Prisma's local schema engine directly, bypassing CLI dotenv
  // discovery. Diff only the datamodel, with no database URL or credentials.
  const engines = path.resolve('node_modules/@prisma/engines');
  const binary = fs.readdirSync(engines).find(name => name.startsWith('schema-engine-'));
  if (!binary) throw new Error('Missing local Prisma schema engine');
  const content = fs.readFileSync('prisma/schema.prisma', 'utf8');
  const request = { jsonrpc: '2.0', id: 1, method: 'diff', params: {
    from: { tag: 'empty' },
    to: { tag: 'schemaDatamodel', files: [{ path: 'schema.prisma', content }] },
    filters: { externalTables: [], externalEnums: [] },
    script: true, exitCode: false, shadowDatabaseUrl: null
  } };
  const engine = spawn(path.join(engines, binary), [], {
    cwd: process.env.TEST_RUNTIME_DIR!, timeout: 10000, windowsHide: true,
    env: { SystemRoot: process.env.SystemRoot }
  });
  const lines = createInterface({ input: engine.stdout });
  let sql = '';
  try {
    engine.stdin.write(JSON.stringify(request) + '\n');
    for await (const line of lines) {
      const message = JSON.parse(line);
      if (message.error) throw new Error(message.error.message);
      if (message.method === 'print') {
        sql += message.params.content;
        engine.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: message.id, result: {} }) + '\n');
      } else if (message.id === request.id && message.result && sql) {
        return sql;
      }
    }
    throw new Error('Offline schema diff ended without SQL');
  } finally {
    lines.close();
    engine.kill();
  }
}

async function buildPreMigrationBaseline(pg: PGlite, canonicalSql: string) {
  await pg.exec(canonicalSql);

  const tablesCreatedByMigrations = [
    'collection_receipts', 'collection_attempts',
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
  it('reproduces the missing quantity column error before pending migrations and fixes the complete schema after migration', async () => {
    const canonicalSql = await generateCanonicalPrismaSql();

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
        VALUES ('N3D-CO-FAIL-1','Fail Test','9876543212',500.00,2)
      `)
    ).rejects.toThrow(/quantity.*does not exist/i);

    // 2. Apply all pending migrations in order (non-destructive)
    for (const folder of PENDING_MIGRATIONS) {
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, folder, 'migration.sql'), 'utf8');
      await migDb.exec(sql);
    }

    // 3. Verify idempotency: re-running all pending migrations succeeds without error
    for (const folder of PENDING_MIGRATIONS) {
      const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, folder, 'migration.sql'), 'utf8');
      await migDb.exec(sql);
    }

    // 4. Verify historical records are 100% preserved
    const histRows = await migDb.query<any>(`
      SELECT "id","amount","quantity","unitPrice","razorpayOrderId","razorpayQrId","paymentStatus","cashfreeOrderId","idempotencyKey"
      FROM "custom_orders" ORDER BY "id"
    `);
    expect(histRows.rows).toHaveLength(2);
    expect(histRows.rows[0].razorpayOrderId).toBe('order_rzp_001');
    expect(histRows.rows[0].razorpayQrId).toBe('qr_rzp_001');
    expect(Number(histRows.rows[0].amount)).toBe(1500);
    expect(Number(histRows.rows[0].quantity)).toBe(1);
    expect(histRows.rows[0].unitPrice).toBeNull();
    expect(histRows.rows[0].cashfreeOrderId).toBeNull();
    expect(histRows.rows[1].razorpayOrderId).toBe('order_rzp_002');
    expect(Number(histRows.rows[1].quantity)).toBe(1);
    expect(histRows.rows[1].idempotencyKey).toBeNull();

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

    // Ledger constraints must work on migrated historical data without a backfill.
    expect((await migDb.query('SELECT * FROM collection_attempts')).rows).toHaveLength(0);
    expect((await migDb.query('SELECT * FROM collection_receipts')).rows).toHaveLength(0);
    const reserve = (id: string) => migDb.query(`
      INSERT INTO collection_attempts ("id","customOrderId","requestedPaise","kind","status","cashfreeOrderId","expiresAt")
      VALUES ($1,'N3D-CO-PG-PICKUP',10000,'ADVANCE','RESERVED',$2,now()+interval '1 hour')`, [id, 'synthetic-' + id]);
    await reserve('first');
    await expect(reserve('second')).rejects.toMatchObject({ code: '23505' });
    await migDb.exec("UPDATE collection_attempts SET status='EXPIRED' WHERE id='first'");
    await reserve('second');
    const receive = (attempt: string) => migDb.query(`
      INSERT INTO collection_receipts ("id","attemptId","verifiedPaise","paidAt","source","acknowledgement")
      VALUES ('test-pay',$1,10000,now(),'WEBHOOK','fixture')`, [attempt]);
    await expect(receive('missing')).rejects.toMatchObject({ code: '23503' });
    await receive('first');
    await expect(receive('second')).rejects.toMatchObject({ code: '23505' });

    // 9. Verify migration_lock.toml exists and targets postgresql
    const lockPath = path.join(MIGRATIONS_DIR, 'migration_lock.toml');
    expect(fs.existsSync(lockPath)).toBe(true);
    expect(fs.readFileSync(lockPath, 'utf8')).toContain('provider = "postgresql"');

    await refDb.close();
    await migDb.close();
  }, 30000);
});
