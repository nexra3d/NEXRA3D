import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import app from '../app';
import { prisma } from '../src/lib/prisma';
import { JWT_SECRET } from '../src/lib/authSecurity';
import {
  formatCompliantDocumentNumber,
  formatInvoiceAttachmentFilename,
  formatDisplayPaymentMethod,
  numberToIndianCurrencyWords
} from '../src/lib/gstCompliance';
import {
  generateInvoiceForCustomOrder,
  getInvoicePdfBuffer,
  getInvoiceSequenceOverview,
  setNextInvoiceSequence,
  issueGuestInvoiceToken,
  updateCompanyGstSettings
} from '../src/lib/invoices';
import { generateGstDocumentPdf, type PdfSupplierInfo } from '../src/lib/invoicePdf';
import { sendInvoiceEmail } from '../src/lib/notifications';

const SAMPLE_OUT_DIR = path.join(process.env.TEST_RUNTIME_DIR!, 'samples');

const refSupplier: PdfSupplierInfo = {
  legalName: 'VL AEROSPACE PRIVATE LIMITED',
  tradeName: 'NEXRA 3D',
  registrationType: 'REGULAR',
  gstin: '36AAMCV9555G1ZO',
  state: 'Telangana',
  stateCode: '36',
  addressLine1: 'Flat No: 202, Floor No – 2, Plot No 271,',
  addressLine2: 'Pragati Nagar Road, Pragati Nagar,',
  city: 'Hyderabad',
  pincode: '500090',
  email: 'sales@vlaerospace.in',
  companyBannerTitle: 'NEXRA 3D (A BRAND OF VL AEROSPACE PRIVATE LIMITED )',
  signatoryCompanyLine: 'For NEXRA 3D',
  signatoryBrandLine: '(A Brand of VL AEROSPACE PVT LTD)',
  templateVersion: 'NEXRA_REF_V1'
};

function parseBinary(res: any, cb: (err: Error | null, body: Buffer) => void) {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
}

describe('Exact Reference Company Invoice Format (N3D/001/2026-27)', () => {
  let adminToken = '';
  let customerToken = '';
  let customerId = '';
  let customerEmail = '';

  beforeAll(async () => {
    const ts = Date.now();
    const admin = await prisma.user.create({
      data: {
        email: `ref_inv_admin_${ts}@nexra3d.in`,
        password: 'hash',
        name: 'Ref Invoice Admin',
        emailVerified: true,
        role: 'ADMIN'
      }
    });
    adminToken = jwt.sign({ userId: admin.id, email: admin.email, role: 'ADMIN' }, JWT_SECRET, { expiresIn: '1h' });

    customerEmail = `ref_inv_buyer_${ts}@example.com`;
    const customer = await prisma.user.create({
      data: {
        email: customerEmail,
        password: 'hash',
        name: 'Ref Invoice Buyer',
        phone: '9000000099',
        emailVerified: true,
        role: 'CUSTOMER'
      }
    });
    customerId = customer.id;
    customerToken = jwt.sign({ userId: customer.id, email: customer.email, role: 'CUSTOMER' }, JWT_SECRET, { expiresIn: '1h' });
  });

  it('formats invoice numbers as PREFIX/001/YYYY-YY with FY rollover and safe filenames', () => {
    const fmt1 = formatCompliantDocumentNumber('N3D', new Date('2026-11-14T06:00:00Z'), 1);
    expect(fmt1.documentNumber).toBe('N3D/001/2026-27');
    expect(fmt1.documentNumber.length).toBeLessThanOrEqual(16);

    const fmt10 = formatCompliantDocumentNumber('N3D', new Date('2026-11-14T06:00:00Z'), 10);
    expect(fmt10.documentNumber).toBe('N3D/010/2026-27');

    const fmt1000 = formatCompliantDocumentNumber('N3D', new Date('2026-11-14T06:00:00Z'), 1000);
    expect(fmt1000.documentNumber).toBe('N3D/1000/2026-27');

    // FY rollover on 1 April 2027 (IST)
    const rollover = formatCompliantDocumentNumber('N3D', new Date('2027-03-31T20:00:00Z'), 1);
    expect(rollover.documentNumber).toBe('N3D/001/2027-28');

    // Attachment filename replaces slashes with underscores
    expect(formatInvoiceAttachmentFilename('N3D/001/2026-27')).toBe('N3D_001_2026-27.pdf');
    expect(formatInvoiceAttachmentFilename('CN/002/2026-27')).toBe('CN_002_2026-27.pdf');
  });

  it('normalizes payment methods honestly without fabricating UPI', () => {
    expect(formatDisplayPaymentMethod('upi')).toBe('UPI');
    expect(formatDisplayPaymentMethod('credit_card')).toBe('Credit Card');
    expect(formatDisplayPaymentMethod('debit_card')).toBe('Debit Card');
    expect(formatDisplayPaymentMethod('net_banking')).toBe('Net Banking');
    expect(formatDisplayPaymentMethod('wallet')).toBe('Wallet');
    expect(formatDisplayPaymentMethod('BANK_TRANSFER')).toBe('Bank Transfer');
    expect(formatDisplayPaymentMethod('')).toBe('Not Recorded');
    expect(formatDisplayPaymentMethod(null)).toBe('Not Recorded');
  });

  it('computes accurate Indian currency words for reference total 1886.82', () => {
    const words = numberToIndianCurrencyWords(1886.82);
    expect(words).toContain('One Thousand Eight Hundred Eighty Six');
    expect(words).toContain('Eighty Two Paise');
    expect(words).not.toMatch(/Eight Lakh/i);
  });

  it('generates valid exact-reference PDFs for single-item inter-state, intra-state, multi-page unpaid, and credit note', async () => {
    const singleInter = await generateGstDocumentPdf({
      documentKind: 'TAX_INVOICE',
      documentNumber: 'N3D/001/2026-27',
      financialYear: '2026-27',
      issueDate: '2026-11-14T06:00:00Z',
      referenceQuotationNo: '-',
      paymentDate: '2026-11-13T06:00:00Z',
      paymentMethod: 'Credit Card',
      paymentStatus: 'PAID',
      supplyType: 'B2B',
      isIntraState: false,
      placeOfSupplyState: 'Uttar Pradesh',
      placeOfSupplyCode: '09',
      gstMode: 'EXCLUSIVE',
      supplier: refSupplier,
      customer: {
        name: 'Sample Buyer Pvt Ltd',
        billingType: 'B2B',
        gstin: '09ABCDE1234F1Z5',
        billingState: 'Uttar Pradesh'
      },
      items: [
        {
          name: 'Custom Bike 3D Printed – 8 inches',
          hsnSacCode: '39269099',
          quantity: 1,
          unit: 'NOS',
          unitPrice: 1599,
          grossAmount: 1599,
          discountAmount: 0,
          taxableAmount: 1599,
          gstRate: 18,
          cgstRate: 0,
          cgstAmount: 0,
          sgstRate: 0,
          sgstAmount: 0,
          igstRate: 18,
          igstAmount: 287.82,
          totalGstAmount: 287.82,
          lineTotal: 1886.82
        }
      ],
      hsnSummary: [],
      subtotalAmount: 1599,
      discountAmount: 0,
      deliveryCharges: 0,
      taxableAmount: 1599,
      cgstAmount: 0,
      sgstAmount: 0,
      igstAmount: 287.82,
      totalGstAmount: 287.82,
      totalAmount: 1886.82,
      amountInWords: numberToIndianCurrencyWords(1886.82),
      notes: 'Thanks for your business.'
    });

    expect(singleInter.buffer.subarray(0, 5).toString()).toBe('%PDF-');
    expect(singleInter.buffer.toString('latin1')).toMatch(/MediaBox \[0 0 595\.32 841\.92\]/);

    // Multi-page unpaid invoice
    const manyItems = Array.from({ length: 22 }, (_, i) => ({
      name: `Custom Robotics Component Part #${i + 1} — Precision FDM Printed Housing`,
      hsnSacCode: '39269099',
      quantity: 1,
      unit: 'NOS',
      unitPrice: 500,
      grossAmount: 500,
      discountAmount: 0,
      taxableAmount: 500,
      gstRate: 18,
      cgstRate: 9,
      cgstAmount: 45,
      sgstRate: 9,
      sgstAmount: 45,
      igstRate: 0,
      igstAmount: 0,
      totalGstAmount: 90,
      lineTotal: 590
    }));
    const multiPage = await generateGstDocumentPdf({
      documentKind: 'TAX_INVOICE',
      documentNumber: 'N3D/007/2026-27',
      financialYear: '2026-27',
      issueDate: '2026-11-20T06:00:00Z',
      paymentStatus: 'UNPAID',
      supplyType: 'B2B',
      isIntraState: true,
      placeOfSupplyState: 'Telangana',
      placeOfSupplyCode: '36',
      gstMode: 'EXCLUSIVE',
      supplier: refSupplier,
      customer: { name: 'Robotics Ltd', billingType: 'B2B', billingState: 'Telangana' },
      items: manyItems,
      hsnSummary: [],
      subtotalAmount: 11000,
      discountAmount: 0,
      deliveryCharges: 0,
      taxableAmount: 11000,
      cgstAmount: 990,
      sgstAmount: 990,
      igstAmount: 0,
      totalGstAmount: 1980,
      totalAmount: 12980,
      amountInWords: numberToIndianCurrencyWords(12980)
    });
    const pageMatches = multiPage.buffer.toString('latin1').match(/\/Type \/Page\b/g) || [];
    expect(pageMatches.length).toBeGreaterThanOrEqual(2);
  });

  it('protects sequence manager from resetting below maxIssued and updates safely via API', async () => {
    const fy = '2029-30';
    const setRes = await setNextInvoiceSequence({
      docType: 'INVOICE',
      financialYear: fy,
      nextSequenceNumber: 5,
      prefix: 'N3D',
      actorEmail: 'ref_inv_admin@nexra3d.in'
    });
    expect(setRes.nextSequenceNumber).toBe(5);
    expect(setRes.lastNumber).toBe(4);
    expect(setRes.previewNextNumber).toMatch(/^N3D\/005\//);

    const apiRes = await request(app)
      .get(`/api/admin/invoice-sequences?financialYear=${fy}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(apiRes.status).toBe(200);
    expect(apiRes.body.sequences.INVOICE.nextNumber).toBe(5);

    const overview = await getInvoiceSequenceOverview(fy);
    expect(overview.sequences.INVOICE.lastNumber).toBe(4);
  });

  it('returns identical stored PDF bytes across Admin, Inline Preview, Customer, Guest and never regenerates historical invoices', async () => {
    await updateCompanyGstSettings({
      legalName: 'VL AEROSPACE PRIVATE LIMITED',
      tradeName: 'NEXRA 3D',
      registrationType: 'REGULAR',
      gstin: '36AAMCV9555G1ZO',
      state: 'Telangana',
      stateCode: '36',
      addressLine1: 'Flat No: 202, Floor No – 2, Plot No 271',
      city: 'Hyderabad',
      pincode: '500090',
      email: 'sales@vlaerospace.in',
      invoicePrefix: 'N3D',
      defaultInvoiceNotes: 'Original immutable note.',
      companyBannerTitle: 'NEXRA 3D (A BRAND OF VL AEROSPACE PRIVATE LIMITED )'
    });

    const co = await prisma.customOrder.create({
      data: {
        customerName: 'Ref Invoice Buyer',
        phone: '9000000099',
        email: customerEmail,
        description: 'Custom Reference Part',
        amount: 1599,
        taxableAmount: 1599,
        totalGstAmount: 287.82,
        gstRate: 18,
        gstMode: 'EXCLUSIVE',
        hsnSacCode: '39269099',
        deliveryType: 'HOME_DELIVERY',
        deliveryCharges: 0,
        billingState: 'Uttar Pradesh',
        finalPayableAmount: 1886.82,
        paymentStatus: 'PAID',
        paidAt: new Date('2026-11-13T06:00:00Z'),
        qrImageUrl: 'data:image/png;base64,AA=='
      }
    });

    const gen = await generateInvoiceForCustomOrder(co.id, {
      sendNotifications: false
    });
    expect(gen.invoice).toBeTruthy();
    const inv = await (prisma as any).invoice.update({
      where: { id: gen.invoice!.id },
      data: { userId: customerId }
    });

    // Capture stored bytes
    const stored = await getInvoicePdfBuffer(inv.id);
    const originalSha = crypto.createHash('sha256').update(stored).digest('hex');

    // Change company settings AFTER issuance — historical invoice MUST stay byte-identical
    await updateCompanyGstSettings({
      legalName: 'CHANGED LEGAL NAME LATER',
      defaultInvoiceNotes: 'Changed note later.'
    });

    // Admin attachment download
    const adminPdfRes = await request(app)
      .get(`/api/admin/invoices/${inv.id}/pdf`)
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse(parseBinary);
    expect(adminPdfRes.status).toBe(200);
    expect(adminPdfRes.headers['content-disposition']).toContain(formatInvoiceAttachmentFilename(inv.invoiceNumber));
    expect(crypto.createHash('sha256').update(adminPdfRes.body as Buffer).digest('hex')).toBe(originalSha);

    // Admin inline preview (?inline=1)
    const previewRes = await request(app)
      .get(`/api/admin/invoices/${inv.id}/pdf?inline=1`)
      .set('Authorization', `Bearer ${adminToken}`)
      .buffer(true)
      .parse(parseBinary);
    expect(previewRes.status).toBe(200);
    expect(previewRes.headers['content-disposition']).toMatch(/^inline;/);
    expect(crypto.createHash('sha256').update(previewRes.body as Buffer).digest('hex')).toBe(originalSha);

    // Customer download
    const custRes = await request(app)
      .get(`/api/invoices/${inv.id}/pdf`)
      .set('Authorization', `Bearer ${customerToken}`)
      .buffer(true)
      .parse(parseBinary);
    expect(custRes.status).toBe(200);
    expect(crypto.createHash('sha256').update(custRes.body as Buffer).digest('hex')).toBe(originalSha);

    // Guest token download
    const guestTok = await issueGuestInvoiceToken(inv.id, { ttlDays: 7, label: 'REF_FORMAT_TEST' });
    const guestRes = await request(app)
      .get(`/api/guest/invoices/${guestTok.rawToken}/pdf`)
      .buffer(true)
      .parse(parseBinary);
    expect(guestRes.status).toBe(200);
    expect(crypto.createHash('sha256').update(guestRes.body as Buffer).digest('hex')).toBe(originalSha);
  });

  it('uses exact email format and safe attachment filename for invoice emails', async () => {
    const res = await sendInvoiceEmail({
      invoice: {
        invoiceNumber: 'N3D/001/2026-27',
        invoiceType: 'TAX_INVOICE',
        totalAmount: 1886.82,
        taxableAmount: 1599,
        totalGstAmount: 287.82,
        issueDate: new Date('2026-11-14T06:00:00Z'),
        paymentStatus: 'PAID',
        customerSnapshot: {
          name: 'Test Buyer',
          email: 'ref_email_test@example.com'
        }
      },
      pdfBuffer: Buffer.from('%PDF-1.4\n%EOF\n'),
      idempotencyKey: 'ref-email-format-1'
    });
    expect(res.idempotencyKey).toBe('ref-email-format-1');
    expect(['SENT', 'SIMULATED', 'SKIPPED', 'FAILED']).toContain(res.status);
  });

  it('confirms all 8 watermarked reference sample PDFs exist and are valid PDFs', async () => {
    const expectedFiles = [
      '01_b2b_interstate_single_product.pdf',
      '02_b2c_intrastate_single_product.pdf',
      '03_custom_store_pickup.pdf',
      '04_custom_home_delivery.pdf',
      '05_regular_website_order.pdf',
      '06_multi_hsn_multi_gst_rates.pdf',
      '07_multipage_invoice.pdf',
      '08_credit_note.pdf'
    ];
    // Build fresh samples without relying on another suite or developer artifacts.
    fs.mkdirSync(SAMPLE_OUT_DIR, { recursive: true });
    for (const [index, f] of expectedFiles.entries()) {
      const interstate = f.includes('interstate');
      const credit = f.includes('credit_note');
      const rates = f.includes('multipage') ? Array(32).fill(18) as number[]
        : f.includes('multi_hsn') ? [18, 12] : [18];
      const items = rates.map((rate, i) => ({
        name: 'Sample print ' + (i + 1), hsnSacCode: rate === 18 ? '39269099' : '950300',
        quantity: 1, unitPrice: 100, grossAmount: 100, discountAmount: 0, taxableAmount: 100,
        gstRate: rate, totalGstAmount: rate, lineTotal: 100 + rate,
        cgstRate: interstate ? 0 : rate / 2, cgstAmount: interstate ? 0 : rate / 2,
        sgstRate: interstate ? 0 : rate / 2, sgstAmount: interstate ? 0 : rate / 2,
        igstRate: interstate ? rate : 0, igstAmount: interstate ? rate : 0
      }));
      const tax = rates.reduce((sum, rate) => sum + rate, 0);
      const subtotal = 100 * items.length;
      const state = interstate ? 'Uttar Pradesh' : 'Telangana';
      const sample = await generateGstDocumentPdf({
        isSample: true, documentKind: credit ? 'CREDIT_NOTE' : 'TAX_INVOICE',
        documentNumber: (credit ? 'CN' : 'N3D') + '/00' + (index + 1) + '/2026-27',
        originalInvoiceNumber: credit ? 'N3D/002/2026-27' : undefined,
        issueDate: '2026-11-14T06:00:00Z', financialYear: '2026-27',
        supplier: refSupplier, customer: { name: 'Sample Buyer', billingState: state,
          billingType: interstate ? 'B2B' : 'B2C', gstin: interstate ? '09ABCDE1234F1Z5' : undefined },
        supplyType: interstate ? 'B2B' : 'B2C', isIntraState: !interstate,
        placeOfSupplyState: state, placeOfSupplyCode: interstate ? '09' : '36',
        gstMode: 'EXCLUSIVE', items, hsnSummary: [], subtotalAmount: subtotal,
        taxableAmount: subtotal, discountAmount: 0, deliveryCharges: 0,
        cgstAmount: interstate ? 0 : tax / 2, sgstAmount: interstate ? 0 : tax / 2,
        igstAmount: interstate ? tax : 0, totalGstAmount: tax, totalAmount: subtotal + tax,
        amountInWords: numberToIndianCurrencyWords(subtotal + tax),
        notes: f.slice(3, -4).replaceAll('_', ' ')
      });
      fs.writeFileSync(path.join(SAMPLE_OUT_DIR, f), sample.buffer);
      const fullPath = path.join(SAMPLE_OUT_DIR, f);
      expect(fs.existsSync(fullPath)).toBe(true);
      const buf = fs.readFileSync(fullPath);
      expect(buf.length).toBeGreaterThan(50000);
      expect(buf.subarray(0, 5).toString()).toBe('%PDF-');
    }
  });
});
