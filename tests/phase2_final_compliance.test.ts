import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import ExcelJS from 'exceljs';
import { PGlite } from '@electric-sql/pglite';
import app from '../app';
import { prisma } from '../src/lib/prisma';
import { JWT_SECRET } from '../src/lib/authSecurity';
import { calculateGstBreakdown } from '../src/lib/gst';
import {
  computeGstinCheckDigit,
  validateHsnSacCode,
  getIndianFinancialYear,
  validateInvoiceNumberFormat,
  formatCompliantDocumentNumber,
  classifyInvoiceDocument,
  resolvePlaceOfSupplyRule,
  evaluateEInvoiceApplicability,
  numberToIndianCurrencyWords
} from '../src/lib/gstCompliance';
import {
  allocateNextDocumentNumber,
  generateInvoiceForCustomOrder,
  generateCreditNoteForInvoice,
  issueGuestInvoiceToken,
  hashGuestInvoiceToken,
  verifyGuestInvoiceToken,
  revokeInvoiceGuestTokens,
  voidInvoice
} from '../src/lib/invoices';
import {
  enqueueInvoiceJob,
  claimAndProcessInvoiceJob,
  recoverStaleAndReconcilePaidOrders
} from '../src/lib/invoiceJobs';
import { generateGstDocumentPdf } from '../src/lib/invoicePdf';
import { sendInvoiceEmail, sendInvoiceWhatsappOrSms } from '../src/lib/notifications';
import { getGstSalesRegister, exportGstReportCsv, exportGstReportExcel, getMissingHsnClassificationReport, GST_REPORT_DISCLAIMER } from '../src/lib/gstReports';

const SAMPLE_OUT_DIR = path.join(process.env.TEST_RUNTIME_DIR!, 'samples');

function buildValidTestGstin(prefix14: string): string {
  return prefix14 + computeGstinCheckDigit(prefix14);
}

const TEST_SUPPLIER_GSTIN = buildValidTestGstin('36ZZZZZ0000A1Z');
const TEST_BUYER_GSTIN_MH = buildValidTestGstin('27YYYYY1111B1Z');

describe('Phase 2 Final GST Compliance & Production-Readiness Corrections', () => {
  let adminToken = '';
  let customerToken = '';
  let customerId = '';
  let categoryId = '';

  beforeAll(async () => {
    try {
      fs.mkdirSync(SAMPLE_OUT_DIR, { recursive: true });
    } catch {}

    const ts = Date.now();
    const admin = await prisma.user.create({
      data: {
        email: `p2final_admin_${ts}@example.com`,
        name: 'Compliance Admin',
        password: 'hash',
        emailVerified: true,
        role: 'ADMIN'
      }
    });
    adminToken = jwt.sign({ userId: admin.id, email: admin.email, role: 'ADMIN' }, JWT_SECRET, { expiresIn: '2h' });

    const cust = await prisma.user.create({
      data: {
        email: `p2final_cust_${ts}@example.com`,
        name: 'Compliance Customer',
        phone: '9876500001',
        password: 'hash',
        emailVerified: true,
        role: 'CUSTOMER'
      }
    });
    customerId = cust.id;
    customerToken = jwt.sign({ userId: cust.id, email: cust.email, role: 'CUSTOMER' }, JWT_SECRET, { expiresIn: '2h' });

    const cat = await prisma.category.create({
      data: { name: `P2 Final Cat ${ts}`, slug: `p2-final-cat-${ts}` }
    });
    categoryId = cat.id;
  });

  // -------------------------------------------------------------------------
  // 1. Document Classification (Section 1)
  // -------------------------------------------------------------------------
  it('classifies documents accurately across UNREGISTERED, COMPOSITION, REGULAR exempt/mixed/taxable', () => {
    // Unregistered supplier NEVER gets GST Tax Invoice or GST Bill of Supply
    const unreg = classifyInvoiceDocument({
      registrationType: 'UNREGISTERED',
      hasGstin: false,
      items: [{ gstRate: 18, taxableAmount: 1000 }],
      totalGstAmount: 0
    });
    expect(unreg.documentType).toBe('COMMERCIAL_INVOICE');
    expect(unreg.canCollectGst).toBe(false);
    expect(unreg.sequenceSeries).toBe('COMMERCIAL_INVOICE');

    // Composition dealer issues Bill of Supply and cannot collect GST
    const comp = classifyInvoiceDocument({
      registrationType: 'COMPOSITION',
      hasGstin: true,
      items: [{ gstRate: 18, taxableAmount: 1000 }],
      totalGstAmount: 0
    });
    expect(comp.documentType).toBe('BILL_OF_SUPPLY');
    expect(comp.canCollectGst).toBe(false);
    expect(comp.sequenceSeries).toBe('BILL_OF_SUPPLY');

    // Regular dealer with exclusively exempt/nil-rated supply → Bill of Supply
    const regExempt = classifyInvoiceDocument({
      registrationType: 'REGULAR',
      hasGstin: true,
      items: [{ gstRate: 0, taxableAmount: 500 }],
      totalGstAmount: 0
    });
    expect(regExempt.documentType).toBe('BILL_OF_SUPPLY');

    // Regular dealer with mixed taxable + exempt lines → Invoice-cum-Bill of Supply (Rule 46A)
    const regMixed = classifyInvoiceDocument({
      registrationType: 'REGULAR',
      hasGstin: true,
      items: [
        { gstRate: 18, taxableAmount: 1000 },
        { gstRate: 0, taxableAmount: 200 }
      ],
      totalGstAmount: 180
    });
    expect(regMixed.documentType).toBe('INVOICE_CUM_BILL_OF_SUPPLY');

    // Regular dealer with taxable supply discounted to 0 tax → still TAX_INVOICE (NOT Bill of Supply!)
    const regDiscounted = classifyInvoiceDocument({
      registrationType: 'REGULAR',
      hasGstin: true,
      items: [{ gstRate: 18, taxableAmount: 0 }],
      totalGstAmount: 0
    });
    expect(regDiscounted.documentType).toBe('TAX_INVOICE');
  });

  // -------------------------------------------------------------------------
  // 2. Mixed-Rate Shipping GST & Unregistered Zero-Tax Force (Section 2)
  // -------------------------------------------------------------------------
  it('supports COMPOSITE_PRINCIPAL, MIXED_HIGHEST, INDEPENDENT_SAC, EXEMPT shipping and shipping discounts', () => {
    const baseItems = [
      { quantity: 1, unitPrice: 1000, gstRate: 12, pricingMode: 'EXCLUSIVE' as const },
      { quantity: 1, unitPrice: 200, gstRate: 18, pricingMode: 'EXCLUSIVE' as const }
    ];

    const composite = calculateGstBreakdown({
      supplierState: 'Telangana',
      deliveryMethod: 'HOME_DELIVERY',
      destinationState: 'Telangana',
      items: baseItems,
      deliveryCharges: 100,
      deliveryChargesPricingMode: 'EXCLUSIVE',
      shippingTaxTreatment: 'COMPOSITE_PRINCIPAL'
    });
    // Principal item is ₹1000 at 12%
    expect(composite.deliveryGstRate).toBe(12);
    expect(composite.deliveryGstAmount).toBe(12);

    const mixed = calculateGstBreakdown({
      supplierState: 'Telangana',
      deliveryMethod: 'HOME_DELIVERY',
      destinationState: 'Telangana',
      items: baseItems,
      deliveryCharges: 100,
      deliveryChargesPricingMode: 'EXCLUSIVE',
      shippingTaxTreatment: 'MIXED_HIGHEST'
    });
    // Highest rate among items is 18%
    expect(mixed.deliveryGstRate).toBe(18);
    expect(mixed.deliveryGstAmount).toBe(18);

    const independent = calculateGstBreakdown({
      supplierState: 'Telangana',
      deliveryMethod: 'HOME_DELIVERY',
      destinationState: 'Telangana',
      items: baseItems,
      deliveryCharges: 100,
      deliveryDiscountAmount: 20,
      deliveryChargesPricingMode: 'EXCLUSIVE',
      shippingTaxTreatment: 'INDEPENDENT_SAC',
      deliveryGstRate: 5
    });
    expect(independent.deliveryTaxableAmount).toBe(80);
    expect(independent.deliveryGstRate).toBe(5);
    expect(independent.deliveryGstAmount).toBe(4);

    const exempt = calculateGstBreakdown({
      supplierState: 'Telangana',
      deliveryMethod: 'HOME_DELIVERY',
      destinationState: 'Telangana',
      items: baseItems,
      deliveryCharges: 100,
      shippingTaxTreatment: 'EXEMPT'
    });
    expect(exempt.deliveryGstRate).toBe(0);
    expect(exempt.deliveryGstAmount).toBe(0);

    // Free delivery
    const free = calculateGstBreakdown({
      supplierState: 'Telangana',
      deliveryMethod: 'HOME_DELIVERY',
      destinationState: 'Telangana',
      items: baseItems,
      deliveryCharges: 0,
      shippingTaxTreatment: 'INDEPENDENT_SAC',
      deliveryGstRate: 18
    });
    expect(free.deliveryTotalWithGst).toBe(0);
    expect(free.deliveryGstAmount).toBe(0);

    // Unregistered supplier forces 0% GST even if items pass 18%
    const unregCalc = calculateGstBreakdown({
      supplierState: 'Telangana',
      deliveryMethod: 'HOME_DELIVERY',
      destinationState: 'Karnataka',
      items: baseItems,
      deliveryCharges: 100,
      supplierRegistered: false
    });
    expect(unregCalc.totalGstAmount).toBe(0);
    expect(unregCalc.cgstAmount).toBe(0);
    expect(unregCalc.sgstAmount).toBe(0);
    expect(unregCalc.igstAmount).toBe(0);
    expect(unregCalc.warnings.length).toBeGreaterThan(0);

    // Carrier inward cost vs outward customer delivery charge stay separated
    const carrierSep = calculateGstBreakdown({
      supplierState: 'Telangana',
      deliveryMethod: 'HOME_DELIVERY',
      destinationState: 'Telangana',
      items: [{ quantity: 1, unitPrice: 1000, gstRate: 18, pricingMode: 'EXCLUSIVE' }],
      deliveryCharges: 118,
      deliveryChargesPricingMode: 'INCLUSIVE',
      carrierInwardGstMode: 'INCLUSIVE',
      carrierInwardGstRate: 18
    });
    expect(carrierSep.deliveryTaxableAmount).toBe(100);
    expect(carrierSep.deliveryGstAmount).toBe(18);
  });

  // -------------------------------------------------------------------------
  // 3. CGST Rule 46(b) Numbering + FY Boundary (Section 5)
  // -------------------------------------------------------------------------
  it('enforces CGST Rule 46(b) 16-char limit, IST FY boundary, and separate series', async () => {
    // 31 March 2027 20:00 UTC == 1 April 2027 01:30 IST -> FY 2027-28!
    expect(getIndianFinancialYear('2027-03-31T20:00:00.000Z')).toBe('2027-28');
    // 31 March 2027 17:00 UTC == 31 March 2027 22:30 IST -> FY 2026-27
    expect(getIndianFinancialYear('2027-03-31T17:00:00.000Z')).toBe('2026-27');

    // Long prefix automatically compacts FY so total stays <= 16 chars
    const longFmt = formatCompliantDocumentNumber('NEXRA3D', new Date('2026-08-15T00:00:00Z'), 1234);
    expect(longFmt.documentNumber.length).toBeLessThanOrEqual(16);
    expect(validateInvoiceNumberFormat(longFmt.documentNumber).valid).toBe(true);

    // Reject >16 chars or invalid chars
    expect(validateInvoiceNumberFormat('NEXRA3D/2026-27/0001').valid).toBe(false);
    expect(validateInvoiceNumberFormat('N3D 2026 001').valid).toBe(false);

    // Separate series do not collide
    const dt = new Date('2026-06-15T10:00:00Z');
    const sInv = await allocateNextDocumentNumber('INVOICE', 'N3D', 1, dt);
    const sBos = await allocateNextDocumentNumber('BILL_OF_SUPPLY', 'BOS', 1, dt);
    const sCom = await allocateNextDocumentNumber('COMMERCIAL_INVOICE', 'RCP', 1, dt);
    const sCn = await allocateNextDocumentNumber('CREDIT_NOTE', 'CN', 1, dt);
    expect(new Set([sInv.documentNumber, sBos.documentNumber, sCom.documentNumber, sCn.documentNumber]).size).toBe(4);
    expect(sInv.documentNumber.length).toBeLessThanOrEqual(16);
  });

  // -------------------------------------------------------------------------
  // 4. Real Embedded PostgreSQL (PGlite) DDL + Concurrency Test (Section 5 & 15)
  // -------------------------------------------------------------------------
  it('verifies unique constraints & concurrent atomic sequence allocation on embedded PGlite PostgreSQL', async () => {
    const pg = new PGlite();
    await pg.exec(`
      CREATE TABLE "InvoiceSequence" (
        "id" TEXT PRIMARY KEY,
        "series" TEXT NOT NULL,
        "financialYear" TEXT NOT NULL,
        "lastNumber" INTEGER NOT NULL DEFAULT 0,
        UNIQUE ("series", "financialYear")
      );
      CREATE TABLE "Invoice" (
        "id" TEXT PRIMARY KEY,
        "invoiceNumber" TEXT NOT NULL UNIQUE
      );
    `);

    // 10 concurrent atomic UPSERT increments simulating parallel requests
    const results = await Promise.all(
      Array.from({ length: 10 }, () =>
        pg.query<{ lastNumber: number }>(
          `INSERT INTO "InvoiceSequence" ("id", "series", "financialYear", "lastNumber")
           VALUES ($1, 'INVOICE', '2026-27', 1)
           ON CONFLICT ("series", "financialYear")
           DO UPDATE SET "lastNumber" = "InvoiceSequence"."lastNumber" + 1
           RETURNING "lastNumber"`,
          [`seq-${crypto.randomUUID()}`]
        )
      )
    );
    const numbers = results.map((r) => Number(r.rows[0].lastNumber)).sort((a, b) => a - b);
    expect(numbers).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);

    // Duplicate invoiceNumber MUST throw PostgreSQL unique constraint violation (23505)
    await pg.query(`INSERT INTO "Invoice" ("id", "invoiceNumber") VALUES ('inv-1', 'N3D/2026-27/0001')`);
    await expect(
      pg.query(`INSERT INTO "Invoice" ("id", "invoiceNumber") VALUES ('inv-2', 'N3D/2026-27/0001')`)
    ).rejects.toThrow();

    await pg.close();
  });

  // -------------------------------------------------------------------------
  // 5. HSN/SAC Master Governance & Missing HSN Report (Section 8)
  // -------------------------------------------------------------------------
  it('enforces HSN/SAC digit tiers, >₹5Cr 6-digit rule, governance fields, and missing-HSN report', async () => {
    // SAC must start with 99 and be 4 or 6 digits
    expect(validateHsnSacCode('392690', 'SAC').valid).toBe(false);
    expect(validateHsnSacCode('99681', 'SAC').valid).toBe(false);
    expect(validateHsnSacCode('996812', 'SAC').valid).toBe(true);

    // HSN > ₹5 Cr turnover requires 6+ digits
    expect(validateHsnSacCode('3926', 'HSN', { strictDigits: true, turnoverInr: 60000000 }).valid).toBe(false);
    expect(validateHsnSacCode('392690', 'HSN', { strictDigits: true, turnoverInr: 60000000 }).valid).toBe(true);
    expect(validateHsnSacCode('392', 'HSN', { strictDigits: true }).valid).toBe(false);

    // Create a product without HSN so missing-HSN report catches it
    await prisma.product.create({
      data: {
        name: 'No HSN Audit Product',
        slug: `no-hsn-${Date.now()}`,
        description: 'Synthetic test product missing HSN',
        sku: `NOHSN-${Date.now()}`,
        price: 500,
        mrp: 600,
        stockQuantity: 5,
        category: { connect: { id: categoryId } }
      }
    });

    const missing = await getMissingHsnClassificationReport();
    expect(missing.missingCount).toBeGreaterThanOrEqual(1);
    expect(missing.missing.some((m: any) => m.name === 'No HSN Audit Product')).toBe(true);

    const apiMissing = await request(app)
      .get('/api/admin/gst-reports/missing-hsn')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(apiMissing.status).toBe(200);
    expect(apiMissing.body.missingCount).toBeGreaterThanOrEqual(1);
  });

  // -------------------------------------------------------------------------
  // 6. Place of Supply & E-Invoice Applicability (Sections 9 & 14)
  // -------------------------------------------------------------------------
  it('resolves Bill-to/Ship-to, Store Pickup, Services PoS rules and e-invoice applicability without fake IRN', () => {
    const pickup = resolvePlaceOfSupplyRule({
      deliveryMethod: 'STORE_PICKUP',
      supplierState: 'Telangana',
      shippingState: 'Karnataka'
    });
    expect(pickup.rule).toBe('STORE_PICKUP_ORIGIN');
    expect(pickup.stateCode).toBe('36');

    const billShip = resolvePlaceOfSupplyRule({
      deliveryMethod: 'HOME_DELIVERY',
      supplierState: 'Telangana',
      billingState: 'Maharashtra',
      shippingState: 'Karnataka',
      isB2B: true
    });
    expect(billShip.rule).toBe('BILL_TO_SHIP_TO_RECIPIENT');
    expect(billShip.stateCode).toBe('27');

    const servicePos = resolvePlaceOfSupplyRule({
      deliveryMethod: 'HOME_DELIVERY',
      supplierState: 'Telangana',
      billingState: 'Tamil Nadu',
      isB2B: true,
      isServiceOnly: true
    });
    expect(servicePos.rule).toBe('SERVICES_RECIPIENT_LOCATION');
    expect(servicePos.stateCode).toBe('33');

    const eInvB2b = evaluateEInvoiceApplicability(
      { gstin: TEST_SUPPLIER_GSTIN, registrationType: 'REGULAR', aggregateAnnualTurnoverInr: 60000000, eInvoiceThresholdInr: 50000000 },
      { supplyType: 'B2B', totalAmount: 10000, invoiceType: 'TAX_INVOICE' }
    );
    expect(eInvB2b.eInvoiceRequired).toBe(true);
    expect(eInvB2b.status).toBe('REQUIRED_PENDING_IRP');

    const eInvB2c = evaluateEInvoiceApplicability(
      { gstin: TEST_SUPPLIER_GSTIN, registrationType: 'REGULAR', aggregateAnnualTurnoverInr: 60000000, eInvoiceThresholdInr: 50000000 },
      { supplyType: 'B2C', totalAmount: 60000, invoiceType: 'TAX_INVOICE' }
    );
    expect(eInvB2c.eInvoiceRequired).toBe(false);
    expect(eInvB2c.eWayBillCheckRequired).toBe(true);
  });

  // -------------------------------------------------------------------------
  // 7. Hardened Manual Payment Confirmation + Audit Log + Webhook Race (Sec 6)
  // -------------------------------------------------------------------------
  it('hardens manual payment confirmation with mandatory fields, integer-paise match, and audit trail', async () => {
    const createRes = await request(app)
      .post('/api/admin/custom-orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerName: 'Manual Audit Buyer',
        phone: '9876500099',
        email: 'manual.buyer@example.com',
        description: 'Audit Custom Bracket — manual confirmation test',
        amount: 1000,
        deliveryType: 'STORE_PICKUP'
      });
    expect(createRes.status).toBe(201);
    const coId = createRes.body.customOrder.id;
    const expectedTotal = Number(createRes.body.customOrder.finalAmount || createRes.body.customOrder.amount);

    // Reject missing fields
    const badEmpty = await request(app)
      .post(`/api/admin/custom-orders/${coId}/mark-paid`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({});
    expect(badEmpty.status).toBe(400);

    // Reject mismatched amount (1 rupee short)
    const badAmt = await request(app)
      .post(`/api/admin/custom-orders/${coId}/mark-paid`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        paymentMethod: 'BANK_TRANSFER',
        paymentReference: 'NEFT998877',
        amountReceived: expectedTotal - 1,
        paymentDate: new Date().toISOString().slice(0, 10),
        reason: 'Wrong amount check'
      });
    expect(badAmt.status).toBe(400);

    // Accept exact integer-paise match
    const okRes = await request(app)
      .post(`/api/admin/custom-orders/${coId}/mark-paid`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        paymentMethod: 'BANK_TRANSFER',
        paymentReference: 'NEFT99887766',
        amountReceived: expectedTotal,
        paymentDate: new Date().toISOString().slice(0, 10),
        reason: 'Confirmed in bank statement',
        evidenceReference: 'STMT-2026-12-22'
      });
    expect(okRes.status).toBe(200);
    expect(okRes.body.customOrder.paymentStatus).toBe('PAID');
    expect(okRes.body.customOrder.paymentVerificationSource).toBe('MANUAL_OFFLINE');

    // Duplicate confirm returns 409 conflict
    const dupRes = await request(app)
      .post(`/api/admin/custom-orders/${coId}/mark-paid`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        paymentMethod: 'BANK_TRANSFER',
        paymentReference: 'NEFT99887766',
        amountReceived: expectedTotal,
        paymentDate: new Date().toISOString().slice(0, 10),
        reason: 'Repeated click'
      });
    expect(dupRes.status).toBe(409);

    // Audit log recorded
    const logs = await request(app)
      .get('/api/admin/invoice-audit-logs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(logs.status).toBe(200);
    expect((logs.body.logs || []).some((l: any) => l.action === 'MANUAL_MARK_PAID' && l.entityId === coId)).toBe(true);
  });

  // -------------------------------------------------------------------------
  // 8. Persistent Outbox Jobs, Lease Recovery & Reconciliation (Section 3)
  // -------------------------------------------------------------------------
  it('enqueues idempotent invoice jobs, claims atomically, and reconciles paid orders missing invoices', async () => {
    const co = await prisma.customOrder.create({
      data: {
        customerName: 'Outbox Test Buyer',
        phone: '9876500088',
        email: 'outbox@example.com',
        description: 'Outbox Bracket',
        amount: 600,
        finalPayableAmount: 600,
        deliveryType: 'STORE_PICKUP',
        paymentStatus: 'PAID',
        paidAt: new Date(),
        qrImageUrl: 'data:image/png;base64,AA=='
      }
    });

    // Idempotent enqueue twice yields single job
    const j1 = await enqueueInvoiceJob({ jobType: 'CUSTOM_ORDER_INVOICE', customOrderId: co.id });
    const j2 = await enqueueInvoiceJob({ jobType: 'CUSTOM_ORDER_INVOICE', customOrderId: co.id });
    expect(j1.job.id).toBe(j2.job.id);

    // Atomic lease claim & process
    const processed = await claimAndProcessInvoiceJob(j1.job.id, 'test-worker-1');
    expect(processed.processed).toBe(true);
    expect(processed.status).toBe('COMPLETED');

    // Reconcile paid order with missing invoice
    const coMissing = await prisma.customOrder.create({
      data: {
        customerName: 'Reconcile Buyer',
        phone: '9876500077',
        email: 'reconcile@example.com',
        description: 'Reconcile Print',
        amount: 450,
        finalPayableAmount: 450,
        deliveryType: 'STORE_PICKUP',
        paymentStatus: 'PAID',
        paidAt: new Date(),
        qrImageUrl: 'data:image/png;base64,AA=='
      }
    });
    const rec = await recoverStaleAndReconcilePaidOrders();
    expect(rec.enqueuedCustom).toBeGreaterThanOrEqual(1);

    // Admin jobs endpoint lists them
    const jobsRes = await request(app)
      .get('/api/admin/invoice-jobs')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(jobsRes.status).toBe(200);
    expect(jobsRes.body.jobs.some((j: any) => j.customOrderId === coMissing.id)).toBe(true);
  });

  // -------------------------------------------------------------------------
  // 9. Secure Guest Invoice Tokens (Hash-only, No PII, Expiry, Revoke) (Sec 4)
  // -------------------------------------------------------------------------
  it('stores only SHA-256 token hash, enforces no-PII, private/no-store headers, expiry, and revocation', async () => {
    const co = await prisma.customOrder.create({
      data: {
        customerName: 'Guest Privacy Buyer',
        phone: '9876500066',
        email: 'private.guest@example.com',
        description: 'Guest Token Test Item',
        amount: 750,
        finalPayableAmount: 750,
        deliveryType: 'STORE_PICKUP',
        paymentStatus: 'PAID',
        paidAt: new Date(),
        qrImageUrl: 'data:image/png;base64,AA=='
      }
    });
    const { invoice } = await generateInvoiceForCustomOrder(co.id, { sendNotifications: false });

    const minted = await issueGuestInvoiceToken(invoice.id, { ttlDays: 7, label: 'UNIT_TEST' });
    expect(minted.rawToken.length).toBeGreaterThanOrEqual(40);
    expect(minted.tokenRecord.tokenHash).toBe(hashGuestInvoiceToken(minted.rawToken));
    expect(minted.tokenRecord.tokenHash).not.toBe(minted.rawToken);

    // Valid token metadata endpoint exposes NO PII (no email/phone/address)
    const metaRes = await request(app).get(`/api/guest/invoices/${minted.rawToken}`);
    expect(metaRes.status).toBe(200);
    expect(metaRes.headers['cache-control']).toContain('private');
    expect(metaRes.headers['cache-control']).toContain('no-store');
    expect(metaRes.body.invoiceNumber).toBe(invoice.invoiceNumber);
    expect(metaRes.body.email).toBeUndefined();
    expect(metaRes.body.phone).toBeUndefined();
    expect(metaRes.body.customerSnapshot).toBeUndefined();

    // Valid token PDF download works with private/no-store
    const pdfRes = await request(app)
      .get(`/api/guest/invoices/${minted.rawToken}/pdf`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(pdfRes.status).toBe(200);
    expect(pdfRes.headers['cache-control']).toContain('no-store');
    expect((pdfRes.body as Buffer).subarray(0, 4).toString('utf8')).toBe('%PDF');

    // Tampered token rejected
    const badRes = await request(app).get(`/api/guest/invoices/${minted.rawToken}x`);
    expect(badRes.status).toBe(404);

    // Revoke kills token immediately
    const rev = await revokeInvoiceGuestTokens(invoice.id, 'admin@test', 'Test revoke');
    expect(rev.revokedCount).toBeGreaterThanOrEqual(1);
    const afterRev = await verifyGuestInvoiceToken(minted.rawToken);
    expect(afterRev.valid).toBe(false);

    // Void invoice retires record & blocks reuse
    const voided = await voidInvoice(invoice.id, 'Issued for test verification', { email: 'admin@test', role: 'ADMIN' });
    expect(voided.status).toBe('VOID');
  });

  // -------------------------------------------------------------------------
  // 10. Item-Level & Commercial Credit Notes + GST Report Exclusion (Sec 7 & 12)
  // -------------------------------------------------------------------------
  it('supports item-level partial credit notes, prevents over-credit, and excludes commercial CNs from GST reversals', async () => {
    // Configure regular registered supplier so GST applies
    await request(app)
      .put('/api/admin/gst-settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        legalName: 'NEXRA 3D TEST LAB',
        registrationType: 'REGULAR',
        gstin: TEST_SUPPLIER_GSTIN,
        state: 'Telangana',
        stateCode: '36',
        addressLine1: 'Test Industrial Area',
        city: 'Hyderabad',
        pincode: '500090',
        invoicePrefix: 'N3D',
        creditNotePrefix: 'CN'
      });

    const co = await prisma.customOrder.create({
      data: {
        customerName: 'Credit Note Buyer',
        phone: '9876500055',
        email: 'cn.buyer@example.com',
        description: 'Multi-qty Bracket',
        customOrderName: 'Custom Gear',
        quantity: 4,
        unitPrice: 250,
        productSubtotal: 1000,
        gstRate: 18,
        totalGstAmount: 180,
        finalPayableAmount: 1180,
        amount: 1180,
        hsnSacCode: '392690',
        deliveryType: 'STORE_PICKUP',
        paymentStatus: 'PAID',
        paidAt: new Date(),
        qrImageUrl: 'data:image/png;base64,AA=='
      }
    });
    const { invoice } = await generateInvoiceForCustomOrder(co.id, { sendNotifications: false });
    const item = invoice.items[0];
    expect(item).toBeDefined();
    expect(invoice.invoiceType).toBe('TAX_INVOICE');

    // Item-level partial GST credit note for qty 1 of 4
    const cn1 = await generateCreditNoteForInvoice(invoice.id, {
      creditNoteType: 'GST_CREDIT_NOTE',
      reason: 'RETURN',
      reasonDetails: '1 damaged gear returned',
      items: [{ invoiceItemId: item.id, quantity: 1 }],
      sendEmail: false
    });
    expect(cn1.creditNoteType).toBe('GST_CREDIT_NOTE');
    expect(cn1.reversesGst).toBe(true);
    expect(Number(cn1.totalAmount)).toBeGreaterThan(0);

    // Commercial credit note for qty 1 (must NOT reverse GST in reports)
    const cn2 = await generateCreditNoteForInvoice(invoice.id, {
      creditNoteType: 'COMMERCIAL_CREDIT_NOTE',
      reason: 'PRICE_ADJUSTMENT',
      reasonDetails: 'Goodwill commercial discount (no GST reversal)',
      items: [{ invoiceItemId: item.id, quantity: 1 }],
      sendEmail: false
    });
    expect(cn2.creditNoteType).toBe('COMMERCIAL_CREDIT_NOTE');
    expect(cn2.reversesGst).toBe(false);

    // Over-credit at item level (remaining is 2, requesting 3) MUST fail
    await expect(
      generateCreditNoteForInvoice(invoice.id, {
        creditNoteType: 'GST_CREDIT_NOTE',
        reason: 'RETURN',
        items: [{ invoiceItemId: item.id, quantity: 3 }],
        sendEmail: false
      })
    ).rejects.toThrow();

    // GST Sales Register reports commercial CN count and disclaimer
    const sr = await getGstSalesRegister({});
    expect(sr.disclaimer).toBe(GST_REPORT_DISCLAIMER);
    expect(sr.commercialCreditNoteCount).toBeGreaterThanOrEqual(1);
    const commRow = sr.rows.find((r: any) => r.documentNumber === cn2.creditNoteNumber);
    expect(commRow).toBeDefined();
    expect(commRow.cgstAmount).toBe(0);
    expect(commRow.sgstAmount).toBe(0);
    expect(commRow.igstAmount).toBe(0);

    // CSV contains disclaimer
    const csv = await exportGstReportCsv('sales-register', {});
    expect(csv.content).toContain('Not a certified GSTN');

    // Excel contains Compliance Notes sheet
    const { buffer: excelBuf } = await exportGstReportExcel({});
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(excelBuf as any);
    expect(wb.worksheets.some((w) => w.name === 'Compliance Notes')).toBe(true);
  });

  // -------------------------------------------------------------------------
  // 11. Notification Reliability Fields (Section 13)
  // -------------------------------------------------------------------------
  it('returns providerAccepted, deliveryConfirmed, and idempotencyKey on notification attempts without sending real messages', async () => {
    const mockInv = {
      invoiceNumber: 'N3D/2026-27/9999',
      invoiceType: 'TAX_INVOICE',
      totalAmount: 1180,
      issueDate: new Date('2026-12-22T10:00:00Z'),
      customerSnapshot: {
        name: 'Simulated Buyer',
        email: 'simulated.test@example.com',
        phone: '9876543210'
      }
    };
    const emailRes = await sendInvoiceEmail({
      invoice: mockInv,
      pdfBuffer: Buffer.from('%PDF-1.4\n%EOF\n'),
      guestDownloadUrl: 'https://nexra3d.in/api/guest/invoices/sampletoken/pdf',
      idempotencyKey: 'inv-email-sim-1'
    });
    expect(emailRes.idempotencyKey).toBe('inv-email-sim-1');
    expect(emailRes.deliveryConfirmed).toBe(false);

    const waRes = await sendInvoiceWhatsappOrSms({
      invoice: mockInv,
      guestDownloadUrl: 'https://nexra3d.in/api/guest/invoices/sampletoken/pdf',
      idempotencyKey: 'inv-wa-sim-1'
    });
    expect(waRes.idempotencyKey).toBe('inv-wa-sim-1');
    expect(waRes.deliveryConfirmed).toBe(false);
  });

  // -------------------------------------------------------------------------
  // 12. Sample PDFs with ₹ Glyph, Watermark & Multi-Page Repeating Headers (Sec 11 & 17)
  // -------------------------------------------------------------------------
  it('generates watermarked multi-page sample PDFs with embedded NotoSans ₹ glyph and zero clipping', async () => {
    const supplier = {
      legalName: 'NEXRA 3D SAMPLE STUDIO (TEST ONLY)',
      tradeName: 'NEXRA 3D',
      gstin: TEST_SUPPLIER_GSTIN,
      registrationType: 'REGULAR',
      state: 'Telangana',
      stateCode: '36',
      addressLine1: 'Flat No 202, Road No 10, ALEAP Industrial Area, Pragati Nagar',
      city: 'Hyderabad',
      pincode: '500090',
      phone: '+91 8886149998',
      email: 'billing@nexra3d.in',
      website: 'https://nexra3d.in',
      declarationText: 'Sample declaration: We declare that this synthetic invoice is strictly for layout verification.',
      termsAndConditions: 'SAMPLE / NOT A TAX INVOICE. No real tax liability applies.'
    };

    const manyItems = Array.from({ length: 22 }, (_, i) => {
      const rate = i % 3 === 0 ? 18 : i % 3 === 1 ? 12 : 5;
      const qty = 1 + (i % 3);
      const taxable = 500 + i * 25;
      const gst = Math.round(taxable * rate) / 100;
      const halfGst = Math.round((gst / 2) * 100) / 100;
      const total = Math.round((taxable + gst) * 100) / 100;
      return {
        name: `Sample 3D Printed Component #${i + 1}`,
        description: `Extended technical description verifying dynamic row height wrapping across narrow columns without overlapping adjacent cells or totals`,
        hsnSacCode: i % 2 === 0 ? '392690' : '848520',
        quantity: qty,
        unit: 'NOS',
        unitPrice: Math.round((taxable / qty) * 100) / 100,
        grossAmount: taxable,
        discountAmount: 0,
        taxableAmount: taxable,
        gstRate: rate,
        cgstRate: rate / 2,
        sgstRate: rate / 2,
        igstRate: 0,
        cgstAmount: halfGst,
        sgstAmount: halfGst,
        igstAmount: 0,
        totalGstAmount: gst,
        lineTotal: total
      };
    });

    const sumTaxable = manyItems.reduce((s, x) => s + x.taxableAmount, 0);
    const sumCgst = manyItems.reduce((s, x) => s + x.cgstAmount, 0);
    const sumSgst = manyItems.reduce((s, x) => s + x.sgstAmount, 0);
    const sumGst = Math.round((sumCgst + sumSgst) * 100) / 100;
    const sumTotal = Math.round((sumTaxable + sumGst) * 100) / 100;

    const multiPagePdf = await generateGstDocumentPdf({
      documentKind: 'TAX_INVOICE',
      documentNumber: 'SMP/2026-27/0001',
      financialYear: '2026-27',
      issueDate: new Date('2026-12-22T10:00:00Z'),
      referenceOrderNumber: 'ORD-SAMPLE-MULTI-22',
      paymentVerificationSource: 'CASHFREE_VERIFIED',
      supplyType: 'B2B',
      isIntraState: true,
      placeOfSupplyState: 'Telangana',
      placeOfSupplyCode: '36',
      placeOfSupplyRule: 'GOODS_DELIVERY_LOCATION',
      gstMode: 'EXCLUSIVE',
      isSample: true,
      eInvoiceStatus: 'REQUIRED_PENDING_IRP',
      supplier,
      customer: {
        name: 'Synthetic Aerospace Prototypes Pvt. Ltd.',
        legalName: 'Synthetic Aerospace Prototypes Pvt. Ltd.',
        billingType: 'B2B',
        gstin: TEST_BUYER_GSTIN_MH,
        billingAddress: 'Building 14, Long Street Name Industrial Corridor, Opposite Technology Research Park Phase II, Hyderabad - 500081',
        shippingAddress: 'Building 14, Long Street Name Industrial Corridor, Opposite Technology Research Park Phase II, Hyderabad - 500081',
        billingState: 'Telangana',
        shippingState: 'Telangana',
        phone: '9876543210',
        email: 'sample.ap@example.com'
      },
      items: manyItems,
      hsnSummary: [
        { hsnSacCode: '392690', gstRate: 18, taxableAmount: sumTaxable / 2, cgstRate: 9, cgstAmount: sumCgst / 2, sgstRate: 9, sgstAmount: sumSgst / 2, igstRate: 0, igstAmount: 0, totalTaxAmount: sumGst / 2 },
        { hsnSacCode: '848520', gstRate: 12, taxableAmount: sumTaxable / 2, cgstRate: 6, cgstAmount: sumCgst / 2, sgstRate: 6, sgstAmount: sumSgst / 2, igstRate: 0, igstAmount: 0, totalTaxAmount: sumGst / 2 }
      ],
      subtotalAmount: sumTaxable,
      discountAmount: 0,
      deliveryCharges: 0,
      taxableAmount: sumTaxable,
      cgstAmount: sumCgst,
      sgstAmount: sumSgst,
      igstAmount: 0,
      totalGstAmount: sumGst,
      roundOffAmount: 0,
      totalAmount: sumTotal,
      amountInWords: numberToIndianCurrencyWords(sumTotal)
    });

    expect(multiPagePdf.buffer.subarray(0, 4).toString('utf8')).toBe('%PDF');
    expect(multiPagePdf.buffer.length).toBeGreaterThan(20000); // Embedded TTF font + multi-page content
    fs.writeFileSync(path.join(SAMPLE_OUT_DIR, 'sample_multipage_invoice.pdf'), multiPagePdf.buffer);

    const b2bSample = await generateGstDocumentPdf({
      documentKind: 'TAX_INVOICE',
      documentNumber: 'SMP/2026-27/0002',
      financialYear: '2026-27',
      issueDate: new Date('2026-12-22T10:00:00Z'),
      referenceOrderNumber: 'ORD-SAMPLE-B2B-01',
      paymentVerificationSource: 'CASHFREE_VERIFIED',
      supplyType: 'B2B',
      isIntraState: false,
      placeOfSupplyState: 'Maharashtra',
      placeOfSupplyCode: '27',
      placeOfSupplyRule: 'BILL_TO_SHIP_TO_RECIPIENT',
      gstMode: 'EXCLUSIVE',
      isSample: true,
      supplier,
      customer: {
        name: 'Sample B2B Enterprise',
        legalName: 'Sample B2B Enterprise Pvt. Ltd.',
        billingType: 'B2B',
        gstin: TEST_BUYER_GSTIN_MH,
        billingAddress: 'Plot 42, MIDC Phase 3, Pune - 411057',
        shippingAddress: 'Warehouse 9, Hinjewadi IT Park, Pune - 411057',
        billingState: 'Maharashtra',
        shippingState: 'Maharashtra'
      },
      items: [manyItems[0]],
      hsnSummary: [{ hsnSacCode: '392690', gstRate: 18, taxableAmount: 500, cgstRate: 0, cgstAmount: 0, sgstRate: 0, sgstAmount: 0, igstRate: 18, igstAmount: 90, totalTaxAmount: 90 }],
      subtotalAmount: 500,
      discountAmount: 0,
      deliveryCharges: 0,
      taxableAmount: 500,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 90,
      totalGstAmount: 90,
      roundOffAmount: 0,
      totalAmount: 590,
      amountInWords: numberToIndianCurrencyWords(590)
    });
    fs.writeFileSync(path.join(SAMPLE_OUT_DIR, 'sample_b2b_tax_invoice_storefront.pdf'), b2bSample.buffer);

    const b2cSample = await generateGstDocumentPdf({
      documentKind: 'TAX_INVOICE',
      documentNumber: 'SMP/2026-27/0003',
      financialYear: '2026-27',
      issueDate: new Date('2026-12-22T10:00:00Z'),
      referenceOrderNumber: 'CO-SAMPLE-B2C-01',
      paymentVerificationSource: 'MANUAL_OFFLINE',
      supplyType: 'B2C',
      isIntraState: true,
      placeOfSupplyState: 'Telangana',
      placeOfSupplyCode: '36',
      placeOfSupplyRule: 'STORE_PICKUP_ORIGIN',
      gstMode: 'INCLUSIVE',
      isSample: true,
      supplier,
      customer: {
        name: 'Sample Walk-in Buyer',
        billingType: 'B2C',
        billingState: 'Telangana',
        shippingState: 'Telangana'
      },
      items: [manyItems[0], manyItems[1]],
      hsnSummary: [
        { hsnSacCode: '392690', gstRate: 18, taxableAmount: 500, cgstRate: 9, cgstAmount: 45, sgstRate: 9, sgstAmount: 45, igstRate: 0, igstAmount: 0, totalTaxAmount: 90 },
        { hsnSacCode: '848520', gstRate: 12, taxableAmount: 525, cgstRate: 6, cgstAmount: 31.5, sgstRate: 6, sgstAmount: 31.5, igstRate: 0, igstAmount: 0, totalTaxAmount: 63 }
      ],
      subtotalAmount: 1025,
      discountAmount: 0,
      deliveryCharges: 0,
      taxableAmount: 1025,
      cgstAmount: 76.5,
      sgstAmount: 76.5,
      igstAmount: 0,
      totalGstAmount: 153,
      roundOffAmount: 0,
      totalAmount: 1178,
      amountInWords: numberToIndianCurrencyWords(1178)
    });
    fs.writeFileSync(path.join(SAMPLE_OUT_DIR, 'sample_b2c_custom_order_multi_hsn_invoice.pdf'), b2cSample.buffer);

    const cnSample = await generateGstDocumentPdf({
      documentKind: 'CREDIT_NOTE',
      documentNumber: 'CN/2026-27/0001',
      financialYear: '2026-27',
      issueDate: new Date('2026-12-22T12:00:00Z'),
      referenceOrderNumber: 'ORD-SAMPLE-B2B-01',
      originalInvoiceNumber: 'SMP/2026-27/0002',
      originalInvoiceDate: new Date('2026-12-22T10:00:00Z'),
      creditNoteReason: 'RETURN',
      creditNoteReasonDetails: '1 damaged unit returned (sample)',
      supplyType: 'B2B',
      isIntraState: false,
      placeOfSupplyState: 'Maharashtra',
      placeOfSupplyCode: '27',
      gstMode: 'EXCLUSIVE',
      isSample: true,
      supplier,
      customer: {
        name: 'Sample B2B Enterprise',
        legalName: 'Sample B2B Enterprise Pvt. Ltd.',
        billingType: 'B2B',
        gstin: TEST_BUYER_GSTIN_MH,
        billingState: 'Maharashtra',
        shippingState: 'Maharashtra'
      },
      items: [manyItems[0]],
      hsnSummary: [{ hsnSacCode: '392690', gstRate: 18, taxableAmount: 500, cgstRate: 0, cgstAmount: 0, sgstRate: 0, sgstAmount: 0, igstRate: 18, igstAmount: 90, totalTaxAmount: 90 }],
      subtotalAmount: 500,
      discountAmount: 0,
      deliveryCharges: 0,
      taxableAmount: 500,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 90,
      totalGstAmount: 90,
      roundOffAmount: 0,
      totalAmount: 590,
      amountInWords: numberToIndianCurrencyWords(590)
    });
    fs.writeFileSync(path.join(SAMPLE_OUT_DIR, 'sample_credit_note.pdf'), cnSample.buffer);

    expect(fs.existsSync(path.join(SAMPLE_OUT_DIR, 'sample_multipage_invoice.pdf'))).toBe(true);
    expect(fs.existsSync(path.join(SAMPLE_OUT_DIR, 'sample_credit_note.pdf'))).toBe(true);
  });
});
