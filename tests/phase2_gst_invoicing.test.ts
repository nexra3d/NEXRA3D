import { describe, it, expect, beforeAll, vi } from 'vitest';
import request from 'supertest';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import ExcelJS from 'exceljs';
import app from '../app';
import { prisma } from '../src/lib/prisma';
import { JWT_SECRET } from '../src/lib/authSecurity';
import {
  computeGstinCheckDigit,
  validateGstin,
  validateHsnSacCode,
  getIndianFinancialYear,
  numberToIndianCurrencyWords,
  csvEscapeCell
} from '../src/lib/gstCompliance';
import {
  allocateNextDocumentNumber,
  generateInvoiceForOrder,
  generateInvoiceForCustomOrder,
  generateCreditNoteForInvoice
} from '../src/lib/invoices';

function buildValidTestGstin(prefix14: string): string {
  return prefix14 + computeGstinCheckDigit(prefix14);
}

const SAMPLE_OUT_DIR = path.join(process.env.TEST_RUNTIME_DIR!, 'samples');

// Clearly synthetic checksum-valid test GSTINs (NOT real business GSTINs)
const TEST_SUPPLIER_GSTIN = buildValidTestGstin('36AAACT0000A1Z');
const TEST_B2B_CUSTOMER_GSTIN_KA = buildValidTestGstin('29BBBBB1111B1Z');
const TEST_B2B_CUSTOMER_GSTIN_TS = buildValidTestGstin('36CCCCC2222C1Z');

describe('Phase 2: GST Invoicing, HSN/SAC, Credit Notes & Reports', () => {
  let adminToken = '';
  let customerAToken = '';
  let customerAId = '';
  let customerBToken = '';
  let customerBId = '';
  let categoryId = '';
  let hsnGoodsId = '';
  let hsnLampId = '';
  let sacDeliveryId = '';
  let product1Id = '';
  let product2Id = '';
  let b2bOrderId = '';
  let b2bInvoiceId = '';
  let b2cCustomOrderId = '';
  let b2cInvoiceId = '';
  let creditNoteId = '';

  beforeAll(async () => {
    try {
      fs.mkdirSync(SAMPLE_OUT_DIR, { recursive: true });
    } catch {}

    const ts = Date.now();
    // Create Admin user
    const adminUser = await prisma.user.create({
      data: {
        email: `p2admin_${ts}@example.com`,
        name: 'Phase2 Admin',
        password: 'hash',
        emailVerified: true,
        role: 'ADMIN'
      }
    });
    adminToken = jwt.sign({ userId: adminUser.id, email: adminUser.email, role: 'ADMIN' }, JWT_SECRET, { expiresIn: '2h' });

    // Create Customer A & Customer B
    const custA = await prisma.user.create({
      data: {
        email: `p2custA_${ts}@example.com`,
        name: 'Customer A (B2B Buyer)',
        phone: '9876543210',
        password: 'hash',
        emailVerified: true,
        role: 'CUSTOMER'
      }
    });
    customerAId = custA.id;
    customerAToken = jwt.sign({ userId: custA.id, email: custA.email, role: 'CUSTOMER' }, JWT_SECRET, { expiresIn: '2h' });

    const custB = await prisma.user.create({
      data: {
        email: `p2custB_${ts}@example.com`,
        name: 'Customer B (Unrelated)',
        phone: '9876543211',
        password: 'hash',
        emailVerified: true,
        role: 'CUSTOMER'
      }
    });
    customerBId = custB.id;
    customerBToken = jwt.sign({ userId: custB.id, email: custB.email, role: 'CUSTOMER' }, JWT_SECRET, { expiresIn: '2h' });

    const cat = await prisma.category.create({
      data: { name: `Phase2 Cat ${ts}`, slug: `p2-cat-${ts}` }
    });
    categoryId = cat.id;
  });

  // -------------------------------------------------------------------------
  // 1. GSTIN Validation & Compliance Utilities
  // -------------------------------------------------------------------------
  it('validates Indian GSTIN format, state code, and Mod-36 checksum accurately', async () => {
    const valid = validateGstin(TEST_B2B_CUSTOMER_GSTIN_KA);
    expect(valid.valid).toBe(true);
    expect(valid.stateCode).toBe('29');
    expect(valid.stateName).toBe('Karnataka');
    expect(valid.pan).toBe('BBBBB1111B');

    // Tampered checksum character
    const badCheck = TEST_B2B_CUSTOMER_GSTIN_KA.slice(0, 14) + (TEST_B2B_CUSTOMER_GSTIN_KA[14] === '0' ? '1' : '0');
    expect(validateGstin(badCheck).valid).toBe(false);
    expect(validateGstin('INVALID123').valid).toBe(false);

    // Public validation endpoint
    const apiOk = await request(app).post('/api/gst/validate-gstin').send({ gstin: TEST_B2B_CUSTOMER_GSTIN_TS });
    expect(apiOk.status).toBe(200);
    expect(apiOk.body.stateName).toBe('Telangana');

    const apiBad = await request(app).post('/api/gst/validate-gstin').send({ gstin: badCheck });
    expect(apiBad.status).toBe(400);
    expect(apiBad.body.valid).toBe(false);
  });

  it('computes Indian financial year (IST Apr-Mar), amount-in-words, and escapes CSV formula injection', () => {
    expect(getIndianFinancialYear(new Date('2026-03-31T12:00:00Z'))).toBe('2025-26');
    expect(getIndianFinancialYear(new Date('2026-04-01T12:00:00Z'))).toBe('2026-27');
    expect(numberToIndianCurrencyWords(1250.5)).toBe('Rupees One Thousand Two Hundred Fifty and Fifty Paise Only');
    expect(csvEscapeCell('=SUM(A1:A2)')).toBe("'=SUM(A1:A2)");
    expect(csvEscapeCell('+cmd|calc')).toBe("'+cmd|calc");
    expect(csvEscapeCell('Hello, "World"')).toBe('"Hello, ""World"""');
    expect(validateHsnSacCode('3926', 'HSN').valid).toBe(true);
    expect(validateHsnSacCode('996812', 'SAC').valid).toBe(true);
    expect(validateHsnSacCode('1234', 'SAC').valid).toBe(false);
    expect(validateHsnSacCode('AB12', 'HSN').valid).toBe(false);
  });

  // -------------------------------------------------------------------------
  // 2. Company GST Settings (zero fabricated defaults)
  // -------------------------------------------------------------------------
  it('returns blank/unfabricated company GSTIN defaults and persists validated admin settings', async () => {
    const getInitial = await request(app)
      .get('/api/admin/gst-settings')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(getInitial.status).toBe(200);
    expect(getInitial.body.settings.gstin).toBeNull();
    expect(getInitial.body.settings.defaultDeliverySacCode).toBeNull();

    // Reject invalid company GSTIN
    const badSave = await request(app)
      .put('/api/admin/gst-settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ gstin: '36INVALID0000A1Z' });
    expect(badSave.status).toBe(400);

    // Save clearly synthetic test settings (used for test invoices & sample PDFs)
    const saveRes = await request(app)
      .put('/api/admin/gst-settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        legalName: 'NEXRA 3D (Sample Test Config)',
        tradeName: 'NEXRA 3D',
        gstin: TEST_SUPPLIER_GSTIN,
        state: 'Telangana',
        addressLine1: 'Flat No - 202, Road No 10, ALEAP Industrial Area, Pragati Nagar',
        city: 'Hyderabad',
        pincode: '500090',
        email: 'billing@nexra3d.in',
        phone: '+91 8886149998',
        invoicePrefix: 'N3D',
        creditNotePrefix: 'CN',
        invoiceIssuanceTiming: 'ON_PAYMENT',
        defaultDeliverySacCode: '996812',
        defaultGstMode: 'EXCLUSIVE',
        authorizedSignatoryName: 'Authorized Signatory',
        signatoryDesignation: 'NEXRA 3D',
        declarationText: 'TEST SAMPLE ONLY — Replace with actual GSTIN/PAN/HSN before production filing.',
        termsAndConditions: '1. Goods once customized cannot be returned. 2. Subject to Hyderabad jurisdiction.'
      });
    expect(saveRes.status).toBe(200);
    expect(saveRes.body.settings.gstin).toBe(TEST_SUPPLIER_GSTIN);
    expect(saveRes.body.settings.stateCode).toBe('36');
  });

  // -------------------------------------------------------------------------
  // 3. HSN/SAC Master CRUD + Duplicate Protection
  // -------------------------------------------------------------------------
  it('supports HSN/SAC master CRUD, rejects invalid and duplicate codes', async () => {
    const r1 = await request(app)
      .post('/api/admin/hsn-sac')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: '392690', codeType: 'HSN', description: '3D Printed Plastic Articles (Test Entry)', gstRate: 18, defaultUnit: 'NOS' });
    expect(r1.status).toBe(201);
    hsnGoodsId = r1.body.item.id;

    const dup = await request(app)
      .post('/api/admin/hsn-sac')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: '392690', codeType: 'HSN', description: 'Duplicate', gstRate: 18 });
    expect(dup.status).toBe(409);

    const r2 = await request(app)
      .post('/api/admin/hsn-sac')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: '940521', codeType: 'HSN', description: 'LED Luminaires / Lamps (Test Entry)', gstRate: 12, defaultUnit: 'NOS' });
    expect(r2.status).toBe(201);
    hsnLampId = r2.body.item.id;

    const r3 = await request(app)
      .post('/api/admin/hsn-sac')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ code: '996812', codeType: 'SAC', description: 'Courier Services (Test Entry)', gstRate: 18, defaultUnit: 'SER' });
    expect(r3.status).toBe(201);
    sacDeliveryId = r3.body.item.id;
    expect(sacDeliveryId).toBeTruthy();

    const listRes = await request(app).get('/api/admin/hsn-sac').set('Authorization', `Bearer ${adminToken}`);
    expect(listRes.status).toBe(200);
    expect(listRes.body.items.length).toBeGreaterThanOrEqual(3);
  });

  // -------------------------------------------------------------------------
  // 4. Product-level HSN/SAC & GST Mode Assignment
  // -------------------------------------------------------------------------
  it('assigns HSN/SAC master codes and GST rates to products', async () => {
    const p1 = await request(app)
      .post('/api/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Industrial Prototype Enclosure (Test)',
        sku: `P2-ENC-${Date.now()}`,
        price: 1000,
        mrp: 1200,
        categoryId,
        stockQuantity: 20,
        hsnSacId: hsnGoodsId,
        gstMode: 'EXCLUSIVE'
      });
    expect(p1.status).toBe(201);
    expect(p1.body.hsnSacCode).toBe('392690');
    expect(p1.body.taxPercentage).toBe(18);
    product1Id = p1.body.id;

    const p2 = await request(app)
      .post('/api/products')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        name: 'Parametric LED Desk Lamp (Test)',
        sku: `P2-LMP-${Date.now()}`,
        price: 1500,
        mrp: 1800,
        categoryId,
        stockQuantity: 15,
        hsnSacId: hsnLampId,
        gstMode: 'EXCLUSIVE'
      });
    expect(p2.status).toBe(201);
    expect(p2.body.hsnSacCode).toBe('940521');
    expect(p2.body.taxPercentage).toBe(12);
    product2Id = p2.body.id;
  });

  // -------------------------------------------------------------------------
  // 5. Atomic Sequential Numbering under Concurrency
  // -------------------------------------------------------------------------
  it('allocates strictly unique sequential document numbers concurrently', async () => {
    const fy = getIndianFinancialYear(new Date());
    const results = await Promise.all(
      Array.from({ length: 6 }, () => allocateNextDocumentNumber('INVOICE', 'TST', 1, new Date()))
    );
    const nums = results.map((r) => r.documentNumber);
    expect(new Set(nums).size).toBe(6);
    expect(nums.every((n) => new RegExp(`^TST/\\d{3,}/${fy}$`).test(n))).toBe(true);
  });

  // -------------------------------------------------------------------------
  // 6. Storefront B2B Multi-HSN Order → Auto Invoice → PDF + Notifications
  // -------------------------------------------------------------------------
  it('generates a multi-HSN inter-state B2B Tax Invoice PDF and enforces ownership security', async () => {
    // Create a paid B2B inter-state order (Telangana -> Karnataka = IGST)
    const ord = await prisma.order.create({
      data: {
        orderNumber: `N3D-P2-${Date.now()}`,
        userId: customerAId,
        status: 'CONFIRMED',
        paymentStatus: 'PAID',
        paymentMethod: 'CASHFREE',
        razorpayOrderId: `cf_p2_ord_${Date.now()}`,
        razorpayPaymentId: `cf_p2_pay_${Date.now()}`,
        subtotal: 2500,
        discountAmount: 0,
        shippingFee: 100,
        taxAmount: 372,
        totalAmount: 2972,
        deliveryMethod: 'HOME_DELIVERY',
        gstMode: 'EXCLUSIVE',
        supplierState: 'Telangana',
        placeOfSupplyState: 'Karnataka',
        taxableAmount: 2600,
        cgstAmount: 0,
        sgstAmount: 0,
        igstAmount: 372,
        deliveryGstAmount: 12,
        customerBillingType: 'B2B',
        customerLegalName: 'Acme Robotics Pvt Ltd (Test)',
        customerGstin: TEST_B2B_CUSTOMER_GSTIN_KA,
        billingState: 'Karnataka',
        billingPincode: '560001',
        shippingAddress: {
          fullName: 'Aarav Mehta',
          company: 'Acme Robotics Pvt Ltd (Test)',
          email: `p2custA_billing@example.com`,
          phone: '9876543210',
          addressLine1: '100 MG Road, Indiranagar',
          city: 'Bengaluru',
          state: 'Karnataka',
          postalCode: '560001'
        },
        items: {
          create: [
            {
              productId: product1Id,
              productTitle: 'Industrial Prototype Enclosure (Test)',
              price: 1000,
              quantity: 1,
              total: 1000,
              subtotal: 1000,
              hsnSacCode: '392690',
              gstRate: 18,
              taxableAmount: 1000,
              gstAmount: 180,
              cgstAmount: 0,
              sgstAmount: 0,
              igstAmount: 180
            },
            {
              productId: product2Id,
              productTitle: 'Parametric LED Desk Lamp (Test)',
              price: 1500,
              quantity: 1,
              total: 1500,
              subtotal: 1500,
              hsnSacCode: '940521',
              gstRate: 12,
              taxableAmount: 1500,
              gstAmount: 180,
              cgstAmount: 0,
              sgstAmount: 0,
              igstAmount: 180
            }
          ]
        }
      }
    });
    b2bOrderId = ord.id;

    // Concurrent calls must be idempotent (only 1 invoice created!)
    const [res1, res2] = await Promise.all([
      generateInvoiceForOrder(b2bOrderId, { trigger: 'PAYMENT_VERIFIED', sendNotifications: false }),
      generateInvoiceForOrder(b2bOrderId, { trigger: 'PAYMENT_VERIFIED', sendNotifications: false })
    ]);
    const createdInv = res1.invoice || res2.invoice;
    expect(createdInv).toBeTruthy();
    expect(res1.invoice?.id).toBe(res2.invoice?.id);
    b2bInvoiceId = createdInv.id;

    expect(createdInv.supplyType).toBe('B2B');
    expect(createdInv.invoiceType).toBe('TAX_INVOICE');
    expect(createdInv.isIntraState).toBe(false);
    expect(Number(createdInv.igstAmount)).toBe(372); // 180 + 180 + 12 composite-supply delivery GST (dominant 12%)
    expect(Number(createdInv.cgstAmount)).toBe(0);
    expect(createdInv.items.length).toBe(3); // 2 products + delivery SAC line
    expect(createdInv.hsnSummary.length).toBe(3); // 392690@18%, 940521@12%, 996812@12%

    // Verify customer A can download their invoice PDF
    const dlOwner = await request(app)
      .get(`/api/invoices/${b2bInvoiceId}/pdf`)
      .set('Authorization', `Bearer ${customerAToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(dlOwner.status).toBe(200);
    expect(dlOwner.headers['content-type']).toContain('application/pdf');
    expect(dlOwner.headers['cache-control']).toContain('private');
    expect(dlOwner.headers['x-content-type-options']).toBe('nosniff');
    const pdfBuf: Buffer = dlOwner.body;
    expect(pdfBuf.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    expect(pdfBuf.length).toBeGreaterThan(2500);
    const sha = crypto.createHash('sha256').update(pdfBuf).digest('hex');
    expect(dlOwner.headers['x-document-sha256']).toBe(sha);

    // Write sample B2B multi-HSN PDF artifact
    fs.writeFileSync(path.join(SAMPLE_OUT_DIR, 'sample_b2b_tax_invoice_storefront.pdf'), pdfBuf);

    // Verify Customer B gets 403 (IDOR blocked) & unauthenticated gets 401
    const dlOther = await request(app)
      .get(`/api/invoices/${b2bInvoiceId}/pdf`)
      .set('Authorization', `Bearer ${customerBToken}`);
    expect(dlOther.status).toBe(403);

    const dlUnauth = await request(app).get(`/api/invoices/${b2bInvoiceId}/pdf`);
    expect(dlUnauth.status).toBe(401);
  });

  // -------------------------------------------------------------------------
  // 7. Statutory Issuance Timing (ON_DISPATCH / MANUAL_ADMIN)
  // -------------------------------------------------------------------------
  it('respects statutory invoice issuance timing settings', async () => {
    await request(app)
      .put('/api/admin/gst-settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ invoiceIssuanceTiming: 'ON_DISPATCH' });

    const dispOrder = await prisma.order.create({
      data: {
        orderNumber: `N3D-DSP-${Date.now()}`,
        userId: customerAId,
        status: 'CONFIRMED',
        paymentStatus: 'PAID',
        paymentMethod: 'CASHFREE',
        subtotal: 500,
        shippingFee: 0,
        taxAmount: 90,
        totalAmount: 590,
        deliveryMethod: 'STORE_PICKUP',
        gstMode: 'EXCLUSIVE',
        supplierState: 'Telangana',
        placeOfSupplyState: 'Telangana',
        taxableAmount: 500,
        cgstAmount: 45,
        sgstAmount: 45,
        igstAmount: 0,
        shippingAddress: { fullName: 'Dispatch Timing Test', state: 'Telangana' },
        items: {
          create: [{ productId: product1Id, productTitle: 'Test Part', price: 500, quantity: 1, total: 500, subtotal: 500, hsnSacCode: '392690', gstRate: 18 }]
        }
      }
    });

    const onPayAttempt = await generateInvoiceForOrder(dispOrder.id, { trigger: 'PAYMENT_VERIFIED', sendNotifications: false });
    expect(onPayAttempt.invoice).toBeNull();
    expect(onPayAttempt.skippedReason).toContain('ON_DISPATCH');

    const onDispatchAttempt = await generateInvoiceForOrder(dispOrder.id, { trigger: 'ORDER_DISPATCHED', sendNotifications: false });
    expect(onDispatchAttempt.created).toBe(true);
    expect(onDispatchAttempt.invoice?.isIntraState).toBe(true);

    // Restore ON_PAYMENT
    await request(app)
      .put('/api/admin/gst-settings')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ invoiceIssuanceTiming: 'ON_PAYMENT' });
  });

  // -------------------------------------------------------------------------
  // 8. Custom Order (Multi-HSN + Intra-State B2C) → Invoice PDF
  // -------------------------------------------------------------------------
  it('generates an intra-state multi-HSN B2C invoice for a paid custom order', async () => {
    const coId = `N3D-CO-P2-${Date.now()}`;
    await (prisma as any).customOrder.create({
      data: {
        id: coId,
        customerName: 'Priya Sharma (Test)',
        phone: '9876543219',
        email: 'priya.test@example.com',
        customOrderName: 'Multi-Part Custom 3D Order',
        description: 'Custom miniature + LED stand',
        amount: 2472,
        finalPayableAmount: 2472,
        deliveryType: 'STORE_PICKUP',
        paymentStatus: 'PAID',
        paidAt: new Date().toISOString(),
        cashfreeOrderId: `cf_co_${Date.now()}`,
        cashfreePaymentId: `cf_copay_${Date.now()}`,
        gstMode: 'EXCLUSIVE',
        gstRate: 18,
        hsnSacCode: '392690',
        supplierState: 'Telangana',
        placeOfSupplyState: 'Telangana',
        customerBillingType: 'B2C',
        itemsJson: [
          { name: 'Custom 3D Miniature Figurine', hsnSacCode: '392690', quantity: 2, unitPrice: 600, gstRate: 18, pricingMode: 'EXCLUSIVE' },
          { name: 'Custom LED Lithophane Base', hsnSacCode: '940521', quantity: 1, unitPrice: 1000, gstRate: 12, pricingMode: 'EXCLUSIVE' }
        ]
      }
    });
    b2cCustomOrderId = coId;

    const invRes = await generateInvoiceForCustomOrder(b2cCustomOrderId, { trigger: 'PAYMENT_VERIFIED', sendNotifications: false });
    expect(invRes.created).toBe(true);
    expect(invRes.invoice.sourceType).toBe('CUSTOM_ORDER');
    expect(invRes.invoice.supplyType).toBe('B2C');
    expect(invRes.invoice.isIntraState).toBe(true);
    expect(invRes.invoice.hsnSummary.length).toBe(2);
    // 1200 * 18% = 216; 1000 * 12% = 120; Total GST = 336 => CGST 168 + SGST 168
    expect(Number(invRes.invoice.cgstAmount)).toBe(168);
    expect(Number(invRes.invoice.sgstAmount)).toBe(168);
    b2cInvoiceId = invRes.invoice.id;

    // Save sample PDF artifact
    const pdfBuf = Buffer.from(invRes.invoice.pdfBase64, 'base64');
    expect(pdfBuf.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    fs.writeFileSync(path.join(SAMPLE_OUT_DIR, 'sample_b2c_custom_order_multi_hsn_invoice.pdf'), pdfBuf);
  });

  // -------------------------------------------------------------------------
  // 9. WhatsApp / SMS Template Notification Payload Verification (Mocked)
  // -------------------------------------------------------------------------
  it('dispatches WhatsApp/SMS invoice notification with mocked Meta Cloud provider', async () => {
    const prevToken = process.env.WHATSAPP_CLOUD_ACCESS_TOKEN;
    const prevPhoneId = process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID;
    const prevTemplate = process.env.WHATSAPP_CLOUD_INVOICE_TEMPLATE_NAME;
    process.env.WHATSAPP_CLOUD_ACCESS_TOKEN = 'test_wa_token';
    process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID = '123456789';
    process.env.WHATSAPP_CLOUD_INVOICE_TEMPLATE_NAME = 'nexra_invoice_issued';

    const fetchSpy = vi.spyOn(global, 'fetch').mockResolvedValueOnce({
      ok: true,
      json: async () => ({ messages: [{ id: 'wamid.TEST_INV_001' }] })
    } as any);

    try {
      const res = await request(app)
        .post(`/api/admin/invoices/${b2cInvoiceId}/resend-whatsapp`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({});
      expect(res.status).toBe(200);
      expect(res.body.result.status).toBe('SENT');
      expect(res.body.result.messageId).toBe('wamid.TEST_INV_001');
      expect(fetchSpy).toHaveBeenCalledTimes(1);
    } finally {
      fetchSpy.mockRestore();
      if (prevToken === undefined) delete process.env.WHATSAPP_CLOUD_ACCESS_TOKEN;
      else process.env.WHATSAPP_CLOUD_ACCESS_TOKEN = prevToken;
      if (prevPhoneId === undefined) delete process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID;
      else process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID = prevPhoneId;
      if (prevTemplate === undefined) delete process.env.WHATSAPP_CLOUD_INVOICE_TEMPLATE_NAME;
      else process.env.WHATSAPP_CLOUD_INVOICE_TEMPLATE_NAME = prevTemplate;
    }
  });

  // -------------------------------------------------------------------------
  // 10. Credit Notes (Partial, Over-Credit Guard, Full Completion)
  // -------------------------------------------------------------------------
  it('issues partial and completing credit notes, guards against over-crediting, and generates PDF', async () => {
    // Partial credit note of ₹500 on b2bInvoice (total ₹2978)
    const cn1Res = await request(app)
      .post(`/api/admin/invoices/${b2bInvoiceId}/credit-notes`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        reason: 'PRICE_ADJUSTMENT',
        reasonDetails: 'Partial discount / damaged accessory adjustment (Test)',
        refundAmount: 500,
        refundReference: 'CF_REF_TEST_001',
        sendEmail: false
      });
    expect(cn1Res.status).toBe(201);
    expect(Number(cn1Res.body.creditNote.totalAmount)).toBe(500);
    creditNoteId = cn1Res.body.creditNote.id;

    // Over-credit must be rejected (remaining is ₹2478)
    const overRes = await request(app)
      .post(`/api/admin/invoices/${b2bInvoiceId}/credit-notes`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'REFUND', refundAmount: 2500, sendEmail: false });
    expect(overRes.status).toBe(400);
    expect(overRes.body.error).toMatch(/exceeds remaining/i);

    // Download sample Credit Note PDF (Owner allowed, Customer B blocked)
    const cnPdfRes = await request(app)
      .get(`/api/credit-notes/${creditNoteId}/pdf`)
      .set('Authorization', `Bearer ${customerAToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(cnPdfRes.status).toBe(200);
    const cnBuf: Buffer = cnPdfRes.body;
    expect(cnBuf.subarray(0, 5).toString('utf8')).toBe('%PDF-');
    fs.writeFileSync(path.join(SAMPLE_OUT_DIR, 'sample_credit_note.pdf'), cnBuf);

    const cnBlocked = await request(app)
      .get(`/api/credit-notes/${creditNoteId}/pdf`)
      .set('Authorization', `Bearer ${customerBToken}`);
    expect(cnBlocked.status).toBe(403);

    // Complete remaining credit via helper to verify CREDITED status transition
    const invCheck = await (prisma as any).invoice.findUnique({ where: { id: b2bInvoiceId } });
    expect(invCheck.status).toBe('PARTIALLY_REFUNDED');
    await generateCreditNoteForInvoice(b2bInvoiceId, {
      reason: 'REFUND',
      reasonDetails: 'Balance reversal test',
      sendEmail: false
    });
    const invFinal = await (prisma as any).invoice.findUnique({ where: { id: b2bInvoiceId } });
    expect(invFinal.status).toBe('CREDITED');
  });

  // -------------------------------------------------------------------------
  // 11. GST Sales Register, HSN/SAC Summary, B2B/B2C Split, CSV & Excel Export
  // -------------------------------------------------------------------------
  it('produces accurate GST Sales Register, HSN Summary, B2B/B2C split, CSV and 4-sheet Excel exports', async () => {
    const reg = await request(app)
      .get('/api/admin/gst-reports/sales-register')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(reg.status).toBe(200);
    expect(reg.body.invoiceCount).toBeGreaterThanOrEqual(3);
    expect(reg.body.creditNoteCount).toBeGreaterThanOrEqual(2);
    expect(reg.body.totals.netTotalAmount).toBeLessThan(reg.body.totals.grossTotalAmount);

    const hsn = await request(app)
      .get('/api/admin/gst-reports/hsn-summary')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(hsn.status).toBe(200);
    expect(hsn.body.rows.some((r: any) => r.hsnSacCode === '392690')).toBe(true);
    expect(hsn.body.rows.some((r: any) => r.hsnSacCode === '940521')).toBe(true);

    const split = await request(app)
      .get('/api/admin/gst-reports/b2b-b2c')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(split.status).toBe(200);
    expect(split.body.b2b.count).toBeGreaterThanOrEqual(1);
    expect(split.body.b2c.count).toBeGreaterThanOrEqual(2);

    // CSV Export
    const csvRes = await request(app)
      .get('/api/admin/gst-reports/export/csv?type=sales-register')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.headers['content-type']).toContain('text/csv');
    expect(csvRes.text).toContain('Document Type');
    fs.writeFileSync(path.join(SAMPLE_OUT_DIR, 'sample_gst_sales_register.csv'), csvRes.text, 'utf8');

    // Excel (.xlsx) Export
    const xlsxRes = await request(app)
      .get('/api/admin/gst-reports/export/excel')
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => cb(null, Buffer.concat(chunks)));
      });
    expect(xlsxRes.status).toBe(200);
    const xlsxBuf: Buffer = xlsxRes.body;
    expect(xlsxBuf.subarray(0, 2).toString('utf8')).toBe('PK'); // valid zip/xlsx container
    fs.writeFileSync(path.join(SAMPLE_OUT_DIR, 'sample_gst_reports.xlsx'), xlsxBuf);

    // Parse back with ExcelJS to confirm all 5 sheets exist (including Compliance Notes disclaimer sheet)
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(xlsxBuf as any);
    const sheetNames = wb.worksheets.map((ws) => ws.name);
    expect(sheetNames).toEqual(['Sales Register', 'HSN-SAC Summary', 'B2B Invoices', 'B2C Invoices', 'Compliance Notes']);
  });
});
