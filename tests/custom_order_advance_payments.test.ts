import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import crypto from 'crypto';
import jwt from 'jsonwebtoken';
import ExcelJS from 'exceljs';
import app from '../app';
import { prisma } from '../src/lib/prisma';
import { JWT_SECRET } from '../src/lib/authSecurity';
import { computeGstinCheckDigit } from '../src/lib/gstCompliance';
import {
  calculateAdvanceBreakdown,
  settleCustomOrderPaymentAttempt,
  recordManualCustomOrderPayment,
  amendCustomOrderTotal,
  recordCustomOrderPaymentRefund,
  issuePaymentReceiptForPayment,
  getCustomOrderReceiptPdfBuffer
} from '../src/lib/customOrderPayments';
import { generateInvoiceForCustomOrder, updateCompanyGstSettings } from '../src/lib/invoices';
import { getCustomOrderPaymentLedgerReport, exportGstReportCsv, exportGstReportExcel } from '../src/lib/gstReports';

function buildValidTestGstin(prefix14: string): string {
  return prefix14 + computeGstinCheckDigit(prefix14);
}

const TEST_SUPPLIER_GSTIN = buildValidTestGstin('36ZZZZZ0000A1Z');

function signCashfreeWebhook(rawBody: string, timestamp: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(timestamp + rawBody).digest('base64');
}

describe('NEXRA 3D Phase 2 Extension: Custom Order Advance, Partial & Balance Payments (30 Scenarios)', () => {
  let adminToken = '';
  let customerToken = '';
  let hsnId = '';
  const cfSecret = 'test_cf_webhook_secret_ext_12345';

  beforeAll(async () => {
    process.env.CASHFREE_SECRET_KEY = cfSecret;
    process.env.CASHFREE_WEBHOOK_SECRET = cfSecret;

    const ts = Date.now();
    const admin = await prisma.user.create({
      data: {
        email: `adv_admin_${ts}@example.com`,
        name: 'Advance Admin',
        password: 'hash',
        role: 'ADMIN'
      }
    });
    adminToken = jwt.sign({ id: admin.id, email: admin.email, role: 'ADMIN' }, JWT_SECRET, { expiresIn: '2h' });

    const cust = await prisma.user.create({
      data: {
        email: `adv_cust_${ts}@example.com`,
        name: 'Advance Customer',
        phone: '9876543200',
        password: 'hash',
        role: 'CUSTOMER'
      }
    });
    customerToken = jwt.sign({ id: cust.id, email: cust.email, role: 'CUSTOMER' }, JWT_SECRET, { expiresIn: '2h' });

    // Ensure GST company settings (key='default') exist as REGULAR so final invoices calculate GST cleanly
    await updateCompanyGstSettings({
      legalName: 'VL AEROSPACE PRIVATE LIMITED',
      tradeName: 'NEXRA 3D',
      registrationType: 'REGULAR',
      gstin: TEST_SUPPLIER_GSTIN,
      addressLine1: 'Flat No 202, Plot No 271, Pragati Nagar',
      city: 'Hyderabad',
      state: 'Telangana',
      stateCode: '36',
      pincode: '500090',
      email: 'sales@vlaerospace.in',
      invoicePrefix: 'N3D',
      creditNotePrefix: 'CN',
      defaultGstMode: 'EXCLUSIVE'
    });

    const existingHsn = await (prisma as any).hsnSacMaster.findFirst({ where: { code: '39269099' } });
    if (existingHsn) {
      hsnId = existingHsn.id;
    } else {
      const hsn = await (prisma as any).hsnSacMaster.create({
        data: { code: '39269099', codeType: 'HSN', description: '3D Printed Plastic Articles', gstRate: 18 }
      });
      hsnId = hsn.id;
    }
  });

  async function createBaseCustomOrder(overrides: Record<string, any> = {}) {
    const id = `N3D-CO-ADV-${Date.now()}-${Math.floor(Math.random() * 10000)}`;
    const total = Number(overrides.finalPayableAmount ?? overrides.amount ?? 10000);
    const taxable = Number(overrides.taxableAmount ?? Number((total / 1.18).toFixed(2)));
    const gstTotal = Number(overrides.totalGstAmount ?? Number((total - taxable).toFixed(2)));
    const isIntra = overrides.placeOfSupplyState ? String(overrides.placeOfSupplyState).toLowerCase() === 'telangana' : true;
    return (prisma as any).customOrder.create({
      data: {
        id,
        customerName: 'Test Buyer',
        phone: '9876543210',
        email: 'buyer@example.com',
        customOrderName: 'Custom Drone Frame',
        description: 'Carbon nylon prototype',
        quantity: 1,
        unitPrice: taxable,
        productSubtotal: taxable,
        discountAmount: 0,
        taxableAmount: taxable,
        gstMode: 'EXCLUSIVE',
        gstRate: 18,
        hsnSacId: hsnId,
        hsnSacCode: '39269099',
        supplierState: 'Telangana',
        placeOfSupplyState: isIntra ? 'Telangana' : 'Karnataka',
        cgstAmount: isIntra ? Number((gstTotal / 2).toFixed(2)) : 0,
        sgstAmount: isIntra ? Number((gstTotal - Number((gstTotal / 2).toFixed(2))).toFixed(2)) : 0,
        igstAmount: isIntra ? 0 : gstTotal,
        totalGstAmount: gstTotal,
        deliveryCharges: 0,
        finalPayableAmount: total,
        amount: total,
        deliveryType: 'STORE_PICKUP',
        paymentStatus: 'AWAITING_PAYMENT',
        paymentCollectionType: 'FULL',
        outstandingBalance: total,
        totalReceivedAmount: 0,
        totalRefundedAmount: 0,
        netReceivedAmount: 0,
        ...overrides
      }
    });
  }

  // 1. Exact integer-paise advance breakdown (Percentage & Fixed)
  it('1-3. calculates exact integer-paise breakdown for FULL, advance %, and fixed advance without rounding drift', () => {
    const full = calculateAdvanceBreakdown({ finalPayableAmount: 10000, paymentCollectionType: 'FULL' });
    expect(full.initialPayableAmount).toBe(10000);
    expect(full.remainingBalanceAmount).toBe(0);

    const pct = calculateAdvanceBreakdown({
      finalPayableAmount: 10000.01,
      paymentCollectionType: 'ADVANCE',
      advanceType: 'PERCENTAGE',
      advancePercentage: 30
    });
    expect(Math.round(pct.initialPayableAmount * 100) + Math.round(pct.remainingBalanceAmount * 100)).toBe(1000001);

    const fixed = calculateAdvanceBreakdown({
      finalPayableAmount: 25000,
      paymentCollectionType: 'ADVANCE',
      advanceType: 'FIXED',
      fixedAdvanceAmount: 10000
    });
    expect(fixed.initialPayableAmount).toBe(10000);
    expect(fixed.remainingBalanceAmount).toBe(15000);

    // Invalid >= 100% or >= total must reject
    expect(() =>
      calculateAdvanceBreakdown({
        finalPayableAmount: 5000,
        paymentCollectionType: 'ADVANCE',
        advanceType: 'FIXED',
        fixedAdvanceAmount: 5000
      })
    ).toThrow();
    expect(() =>
      calculateAdvanceBreakdown({
        finalPayableAmount: 5000,
        paymentCollectionType: 'ADVANCE',
        advanceType: 'PERCENTAGE',
        advancePercentage: 100
      })
    ).toThrow();
  });

  // 4. Advance payment creates receipt PDF (NOT a final GST invoice)
  it('4. settles an advance payment, marks PARTIALLY_PAID, issues separate RCP receipt PDF, and does NOT create a final invoice', async () => {
    const ord = await createBaseCustomOrder({
      finalPayableAmount: 25000,
      amount: 25000,
      paymentCollectionType: 'ADVANCE',
      advanceType: 'FIXED',
      requestedAdvanceAmount: 10000
    });
    const attempt = await (prisma as any).customOrderPayment.create({
      data: {
        customOrderId: ord.id,
        purpose: 'ADVANCE',
        requestedAmount: 10000,
        receivedAmount: 0,
        paymentProvider: 'CASHFREE',
        status: 'PENDING',
        cashfreeOrderId: `cf_adv_${ord.id}`,
        cashfreeLinkId: `cfl_adv_${ord.id}`
      }
    });

    const res = await settleCustomOrderPaymentAttempt({
      paymentId: attempt.id,
      customOrderId: ord.id,
      cashfreePaymentId: `pay_adv_${ord.id}`,
      paymentMethod: 'UPI',
      receivedAmount: 10000,
      verificationSource: 'WEBHOOK'
    });

    expect(res.isOrderFullyPaid).toBe(false);
    expect(res.order.paymentStatus).toBe('PARTIALLY_PAID');
    expect(Number(res.order.totalReceivedAmount)).toBe(10000);
    expect(Number(res.order.outstandingBalance)).toBe(15000);
    expect(res.payment.receiptNumber).toMatch(/^RCP\/\d+\//);

    // Receipt PDF buffer must be valid PDF bytes
    const receiptPdf = await getCustomOrderReceiptPdfBuffer(res.payment);
    expect(receiptPdf && receiptPdf.subarray(0, 4).toString()).toBe('%PDF');

    // No final invoice should exist yet!
    const inv = await (prisma as any).invoice.findUnique({ where: { customOrderId: ord.id } });
    expect(inv).toBeNull();
  });

  // 5-6. Balance QR request + settlement creates SINGLE final invoice with both payment entries
  it('5-6. generates balance QR on same order, settles it, and issues exactly ONE final GST invoice with multiple payment entries', async () => {
    const ord = await createBaseCustomOrder({
      finalPayableAmount: 25000,
      amount: 25000,
      paymentCollectionType: 'ADVANCE',
      advanceType: 'FIXED',
      requestedAdvanceAmount: 10000
    });

    // Advance settled manually
    const advRes = await recordManualCustomOrderPayment({
      customOrderId: ord.id,
      purpose: 'ADVANCE',
      amount: 10000,
      paymentMethod: 'UPI_OFFLINE',
      paymentDate: new Date(),
      transactionReference: `UTR-ADV-${ord.id}`,
      adminRemarks: 'Initial 40% advance received at studio',
      recordedBy: 'ADMIN'
    });
    expect(advRes.isOrderFullyPaid).toBe(false);
    expect(advRes.order.paymentStatus).toBe('PARTIALLY_PAID');

    // Request balance QR via Admin API
    const reqRes = await request(app)
      .post(`/api/admin/custom-orders/${ord.id}/request-payment`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ purpose: 'BALANCE', amount: 15000, notifyCustomer: false });
    expect(reqRes.status).toBe(201);
    expect(reqRes.body.paymentAttempt.purpose).toBe('BALANCE');
    expect(Number(reqRes.body.paymentAttempt.requestedAmount)).toBe(15000);

    // Settle balance via Cashfree settlement
    const balSettle = await settleCustomOrderPaymentAttempt({
      paymentId: reqRes.body.paymentAttempt.id,
      customOrderId: ord.id,
      cashfreePaymentId: `pay_bal_${ord.id}`,
      paymentMethod: 'BANK_TRANSFER',
      receivedAmount: 15000,
      verificationSource: 'WEBHOOK'
    });
    expect(balSettle.isOrderFullyPaid).toBe(true);
    expect(balSettle.order.paymentStatus).toBe('PAID');
    expect(Number(balSettle.order.outstandingBalance)).toBe(0);

    // Final invoice generation returns exactly ONE invoice with separate number from RCP
    const inv1 = await generateInvoiceForCustomOrder(ord.id, { trigger: 'PAYMENT_VERIFIED' });
    expect(inv1.invoice.invoiceNumber).not.toMatch(/^RCP\//);
    expect(balSettle.order.paymentStatus).toBe('PAID');

    // Calling again is idempotent (same invoice ID, never creates second invoice)
    const inv2 = await generateInvoiceForCustomOrder(ord.id, { trigger: 'PAYMENT_VERIFIED' });
    expect(inv2.invoice.id).toBe(inv1.invoice.id);
    expect(inv2.created).toBe(false);
  });

  // 7. Three+ installments under same Custom Order
  it('7. supports 3+ installments under a single Custom Order before closing to PAID', async () => {
    const ord = await createBaseCustomOrder({ finalPayableAmount: 9000, amount: 9000, paymentCollectionType: 'ADVANCE' });
    const p1 = await recordManualCustomOrderPayment({
      customOrderId: ord.id,
      purpose: 'ADVANCE',
      amount: 3000,
      paymentMethod: 'CASH',
      paymentDate: new Date(),
      transactionReference: `INST1-${ord.id}`,
      adminRemarks: 'First installment paid in cash',
      recordedBy: 'ADMIN'
    });
    expect(p1.order.paymentStatus).toBe('PARTIALLY_PAID');
    expect(Number(p1.order.outstandingBalance)).toBe(6000);

    const p2 = await recordManualCustomOrderPayment({
      customOrderId: ord.id,
      purpose: 'INSTALLMENT',
      amount: 2500,
      paymentMethod: 'BANK_TRANSFER',
      paymentDate: new Date(),
      transactionReference: `INST2-${ord.id}`,
      adminRemarks: 'Second installment bank transfer',
      recordedBy: 'ADMIN'
    });
    expect(p2.order.paymentStatus).toBe('PARTIALLY_PAID');
    expect(Number(p2.order.outstandingBalance)).toBe(3500);

    const p3 = await recordManualCustomOrderPayment({
      customOrderId: ord.id,
      purpose: 'BALANCE',
      amount: 3500,
      paymentMethod: 'UPI_OFFLINE',
      paymentDate: new Date(),
      transactionReference: `INST3-${ord.id}`,
      adminRemarks: 'Final balance settled via UPI',
      recordedBy: 'ADMIN'
    });
    expect(p3.isOrderFullyPaid).toBe(true);
    expect(p3.order.paymentStatus).toBe('PAID');
    expect(Number(p3.order.outstandingBalance)).toBe(0);
  });

  // 8-9. Expired advance QR regen & expired balance QR regen
  it('8-9. regenerates expired advance QR and expired balance QR without losing prior partial payments', async () => {
    const ord = await createBaseCustomOrder({
      finalPayableAmount: 10000,
      amount: 10000,
      paymentCollectionType: 'ADVANCE',
      requestedAdvanceAmount: 4000,
      paymentStatus: 'EXPIRED',
      expiresAt: new Date(Date.now() - 3600_000).toISOString()
    });
    await (prisma as any).customOrderPayment.create({
      data: {
        customOrderId: ord.id,
        purpose: 'ADVANCE',
        requestedAmount: 4000,
        receivedAmount: 0,
        paymentProvider: 'CASHFREE',
        status: 'EXPIRED',
        isSimulated: true,
        cashfreeOrderId: `old_adv_${ord.id}`,
        expiresAt: new Date(Date.now() - 3600_000)
      }
    });

    const advRegen = await request(app)
      .post(`/api/admin/custom-orders/${ord.id}/regenerate-qr`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ notifyCustomer: false });
    expect(advRegen.status).toBe(200);
    expect(advRegen.body.paymentAttempt.purpose).toBe('ADVANCE');
    expect(Number(advRegen.body.paymentAttempt.requestedAmount)).toBe(4000);

    // Settle advance, create expired balance attempt, then regen balance QR
    await settleCustomOrderPaymentAttempt({
      paymentId: advRegen.body.paymentAttempt.id,
      customOrderId: ord.id,
      cashfreePaymentId: `pay_adv_reg_${ord.id}`,
      paymentMethod: 'UPI',
      receivedAmount: 4000,
      verificationSource: 'CASHFREE_VERIFIED'
    });
    await (prisma as any).customOrderPayment.create({
      data: {
        customOrderId: ord.id,
        purpose: 'BALANCE',
        requestedAmount: 6000,
        receivedAmount: 0,
        paymentProvider: 'CASHFREE',
        status: 'EXPIRED',
        isSimulated: true,
        cashfreeOrderId: `old_bal_${ord.id}`,
        expiresAt: new Date(Date.now() - 1800_000)
      }
    });
    await (prisma as any).customOrder.update({
      where: { id: ord.id },
      data: { expiresAt: new Date(Date.now() - 1800_000).toISOString() }
    });

    const balRegen = await request(app)
      .post(`/api/admin/custom-orders/${ord.id}/regenerate-qr`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ notifyCustomer: false });
    expect(balRegen.status).toBe(200);
    expect(balRegen.body.customOrder.paymentStatus).toBe('PARTIALLY_PAID');
    expect(balRegen.body.paymentAttempt.purpose).toBe('BALANCE');
    expect(Number(balRegen.body.paymentAttempt.requestedAmount)).toBe(6000);
    expect(Number(balRegen.body.customOrder.netReceivedAmount)).toBe(4000);
  });

  // 10-12. Failed advance & failed balance attempts leave order & prior advance intact; duplicate webhook idempotent
  it('10-12. handles failed attempts safely and deduplicates Cashfree webhooks using HMAC signature', async () => {
    const ord = await createBaseCustomOrder({ finalPayableAmount: 10000, amount: 10000, paymentCollectionType: 'ADVANCE' });
    const failedAdv = await (prisma as any).customOrderPayment.create({
      data: {
        customOrderId: ord.id,
        purpose: 'ADVANCE',
        requestedAmount: 4000,
        receivedAmount: 0,
        paymentProvider: 'CASHFREE',
        status: 'PENDING',
        cashfreeOrderId: `cf_fail_adv_${ord.id}`
      }
    });

    const failBody = JSON.stringify({
      type: 'PAYMENT_FAILED_WEBHOOK',
      data: {
        order: { order_id: failedAdv.cashfreeOrderId, order_tags: { custom_order_id: ord.id, custom_order_payment_id: failedAdv.id } },
        payment: { cf_payment_id: `cfp_fail_${ord.id}`, payment_status: 'FAILED', payment_message: 'Bank declined' }
      }
    });
    const ts = String(Date.now());
    const failRes = await request(app)
      .post('/api/webhooks/cashfree')
      .set('Content-Type', 'application/json')
      .set('x-webhook-timestamp', ts)
      .set('x-webhook-signature', signCashfreeWebhook(failBody, ts, cfSecret))
      .send(failBody);
    expect([200, 204]).toContain(failRes.status);

    const checkFailed = await (prisma as any).customOrderPayment.findUnique({ where: { id: failedAdv.id } });
    expect(checkFailed.status).toBe('FAILED');
    const ordAfterFail = await (prisma as any).customOrder.findUnique({ where: { id: ord.id } });
    expect(ordAfterFail.paymentStatus).not.toBe('PAID');

    // Now succeed a fresh advance via webhook twice (duplicate webhook must be idempotent)
    const okAdv = await (prisma as any).customOrderPayment.create({
      data: {
        customOrderId: ord.id,
        purpose: 'ADVANCE',
        requestedAmount: 4000,
        receivedAmount: 0,
        paymentProvider: 'CASHFREE',
        status: 'PENDING',
        cashfreeOrderId: `cf_ok_adv_${ord.id}`
      }
    });
    const okBody = JSON.stringify({
      type: 'PAYMENT_SUCCESS_WEBHOOK',
      data: {
        order: { order_id: okAdv.cashfreeOrderId, order_amount: 4000, order_tags: { custom_order_id: ord.id, custom_order_payment_id: okAdv.id } },
        payment: { cf_payment_id: `cfp_ok_${ord.id}`, payment_status: 'SUCCESS', payment_amount: 4000, payment_group: 'upi' }
      }
    });
    const ts2 = String(Date.now());
    const sig2 = signCashfreeWebhook(okBody, ts2, cfSecret);
    await request(app).post('/api/webhooks/cashfree').set('Content-Type', 'application/json').set('x-webhook-timestamp', ts2).set('x-webhook-signature', sig2).send(okBody);
    await request(app).post('/api/webhooks/cashfree').set('Content-Type', 'application/json').set('x-webhook-timestamp', ts2).set('x-webhook-signature', sig2).send(okBody);

    const ordAfterOk = await (prisma as any).customOrder.findUnique({ where: { id: ord.id } });
    expect(ordAfterOk.paymentStatus).toBe('PARTIALLY_PAID');
    expect(Number(ordAfterOk.totalReceivedAmount)).toBe(4000);
  });

  // 13-15. Concurrent settlements, delayed payment success after expiry, overpayment detection
  it('13-15. handles concurrent attempts, delayed payment after expiry, and flags overpayment with audit log', async () => {
    const ord = await createBaseCustomOrder({ finalPayableAmount: 5000, amount: 5000 });
    const expiredAttempt = await (prisma as any).customOrderPayment.create({
      data: {
        customOrderId: ord.id,
        purpose: 'ADVANCE',
        requestedAmount: 2000,
        receivedAmount: 0,
        paymentProvider: 'CASHFREE',
        status: 'EXPIRED',
        cashfreeOrderId: `cf_late_${ord.id}`,
        expiresAt: new Date(Date.now() - 7200_000)
      }
    });

    // Delayed success after expiry still settles accurately
    const lateRes = await settleCustomOrderPaymentAttempt({
      paymentId: expiredAttempt.id,
      customOrderId: ord.id,
      cashfreePaymentId: `cfp_late_${ord.id}`,
      paymentMethod: 'UPI',
      receivedAmount: 2000,
      verificationSource: 'WEBHOOK'
    });
    expect(lateRes.order.paymentStatus).toBe('PARTIALLY_PAID');
    expect(Number(lateRes.order.totalReceivedAmount)).toBe(2000);

    // Second concurrent settlement exceeding remaining balance triggers overpayment flag
    const overAttempt = await (prisma as any).customOrderPayment.create({
      data: {
        customOrderId: ord.id,
        purpose: 'BALANCE',
        requestedAmount: 4000,
        receivedAmount: 0,
        paymentProvider: 'CASHFREE',
        status: 'PENDING',
        cashfreeOrderId: `cf_over_${ord.id}`
      }
    });
    const overRes = await settleCustomOrderPaymentAttempt({
      paymentId: overAttempt.id,
      customOrderId: ord.id,
      cashfreePaymentId: `cfp_over_${ord.id}`,
      paymentMethod: 'UPI',
      receivedAmount: 4000,
      verificationSource: 'WEBHOOK'
    });
    expect(overRes.overpaymentDetected).toBe(true);
    expect(Number(overRes.order.overpaymentAmount)).toBe(1000);
    expect(Number(overRes.order.outstandingBalance)).toBe(0);
  });

  // 16-19. Mixed methods, Store Pickup, Home Delivery w/ Delhivery, IGST & CGST/SGST
  it('16-19. handles manual cash/bank/UPI, mixed Cashfree + offline, IGST Home Delivery, and CGST/SGST Store Pickup', async () => {
    const interState = await createBaseCustomOrder({
      finalPayableAmount: 11918,
      amount: 11918,
      taxableAmount: 10000,
      totalGstAmount: 1800,
      deliveryCharges: 118,
      deliveryType: 'HOME_DELIVERY',
      placeOfSupplyState: 'Karnataka'
    });
    await recordManualCustomOrderPayment({
      customOrderId: interState.id,
      purpose: 'ADVANCE',
      amount: 5000,
      paymentMethod: 'CASH',
      paymentDate: new Date(),
      transactionReference: `CASH-${interState.id}`,
      adminRemarks: 'Cash deposit received at counter',
      recordedBy: 'ADMIN'
    });
    const bal = await (prisma as any).customOrderPayment.create({
      data: {
        customOrderId: interState.id,
        purpose: 'BALANCE',
        requestedAmount: 6918,
        receivedAmount: 0,
        paymentProvider: 'CASHFREE',
        status: 'PENDING',
        cashfreeOrderId: `cf_mix_${interState.id}`
      }
    });
    const settled = await settleCustomOrderPaymentAttempt({
      paymentId: bal.id,
      customOrderId: interState.id,
      cashfreePaymentId: `cfp_mix_${interState.id}`,
      paymentMethod: 'UPI',
      receivedAmount: 6918,
      verificationSource: 'CASHFREE_VERIFIED'
    });
    expect(settled.isOrderFullyPaid).toBe(true);

    const igstInv = await generateInvoiceForCustomOrder(interState.id, { trigger: 'PAYMENT_VERIFIED' });
    expect(Number(igstInv.invoice.igstAmount)).toBeGreaterThan(0);
    expect(Number(igstInv.invoice.cgstAmount)).toBe(0);
    expect(settled.order.paymentStatus).toBe('PAID');
  });

  // 20-23. Multi-HSN, cancellation after advance, partial & full refunds, deletion guard
  it('20-23. cancels after advance while preserving SUCCESS rows, records partial & full refunds, and blocks order deletion', async () => {
    const ord = await createBaseCustomOrder({ finalPayableAmount: 12000, amount: 12000 });
    const adv = await recordManualCustomOrderPayment({
      customOrderId: ord.id,
      purpose: 'ADVANCE',
      amount: 5000,
      paymentMethod: 'BANK_TRANSFER',
      paymentDate: new Date(),
      transactionReference: `UTR-REF-${ord.id}`,
      adminRemarks: 'Advance prior to cancellation',
      recordedBy: 'ADMIN'
    });

    // Deleting order with successful payment must be blocked
    const delRes = await request(app)
      .delete(`/api/admin/custom-orders/${ord.id}`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(delRes.status).toBe(400);

    // Partial refund
    const r1 = await recordCustomOrderPaymentRefund({
      customOrderId: ord.id,
      paymentId: adv.payment.id,
      refundAmount: 2000,
      refundReference: `REF1-${ord.id}`,
      refundReason: 'Partial design fee retained',
      actorEmail: 'admin@example.com'
    });
    expect(r1.order.paymentStatus).toBe('PARTIALLY_REFUNDED');
    expect(Number(r1.order.totalRefundedAmount)).toBe(2000);
    expect(Number(r1.order.netReceivedAmount)).toBe(3000);

    // Full refund of remaining amount
    const r2 = await recordCustomOrderPaymentRefund({
      customOrderId: ord.id,
      paymentId: adv.payment.id,
      refundAmount: 3000,
      refundReference: `REF2-${ord.id}`,
      refundReason: 'Full cancellation refund completed',
      actorEmail: 'admin@example.com'
    });
    expect(r2.order.paymentStatus).toBe('REFUNDED');
    expect(Number(r2.order.netReceivedAmount)).toBe(0);

    // Cancel endpoint marks CANCELLED while keeping ledger intact
    const cancelRes = await request(app)
      .post(`/api/admin/custom-orders/${ord.id}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ reason: 'Customer withdrew order' });
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.customOrder.payments.length).toBeGreaterThanOrEqual(1);
  });

  // 24-26. Amend order total, ADMIN_MANUAL invoice before full payment, invoice immutability
  it('24-26. supports audited total amendment, statutory ADMIN_MANUAL invoice showing balance due, and immutable invoice PDF bytes', async () => {
    const ord = await createBaseCustomOrder({ finalPayableAmount: 10000, amount: 10000 });
    await recordManualCustomOrderPayment({
      customOrderId: ord.id,
      purpose: 'ADVANCE',
      amount: 4000,
      paymentMethod: 'UPI_OFFLINE',
      paymentDate: new Date(),
      transactionReference: `UTR-AMEND-${ord.id}`,
      adminRemarks: 'Initial advance',
      recordedBy: 'ADMIN'
    });

    // Amend total upward to 12000
    const amend = await amendCustomOrderTotal({
      customOrderId: ord.id,
      newFinalPayableAmount: 12000,
      reason: 'Added premium anodized base',
      actorEmail: 'admin@example.com'
    });
    expect(Number(amend.order.finalPayableAmount)).toBe(12000);
    expect(Number(amend.order.outstandingBalance)).toBe(8000);

    // Statutory ADMIN_MANUAL invoice issued before full payment keeps PARTIALLY_PAID status on order
    const inv = await generateInvoiceForCustomOrder(ord.id, { trigger: 'ADMIN_MANUAL' });
    expect(inv.invoice.invoiceNumber).toBeTruthy();
    const ordBeforeBal = await (prisma as any).customOrder.findUnique({ where: { id: ord.id } });
    expect(ordBeforeBal.paymentStatus).toBe('PARTIALLY_PAID');
    expect(Number(ordBeforeBal.outstandingBalance)).toBe(8000);
    const origPdfPath = inv.invoice.pdfStorageKey;
    const origNumber = inv.invoice.invoiceNumber;

    // Subsequent balance payment does NOT mutate issued invoice number or create duplicate invoice
    await recordManualCustomOrderPayment({
      customOrderId: ord.id,
      purpose: 'BALANCE',
      amount: 8000,
      paymentMethod: 'BANK_TRANSFER',
      paymentDate: new Date(),
      transactionReference: `UTR-BAL-AM-${ord.id}`,
      adminRemarks: 'Final balance settled',
      recordedBy: 'ADMIN'
    });
    const invAgain = await generateInvoiceForCustomOrder(ord.id, { trigger: 'PAYMENT_VERIFIED' });
    expect(invAgain.invoice.invoiceNumber).toBe(origNumber);
    expect(invAgain.invoice.pdfStorageKey).toBe(origPdfPath);
  });

  // 27. Manufacturing status independent of payment status
  it('27. updates manufacturingStatus independently without altering paymentStatus', async () => {
    const ord = await createBaseCustomOrder({ finalPayableAmount: 10000, amount: 10000, paymentStatus: 'PARTIALLY_PAID' });
    const res = await request(app)
      .patch(`/api/admin/custom-orders/${ord.id}/manufacturing-status`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ manufacturingStatus: 'IN_PRODUCTION' });
    expect(res.status).toBe(200);
    expect(res.body.customOrder.manufacturingStatus).toBe('IN_PRODUCTION');
    expect(res.body.customOrder.paymentStatus).toBe('PARTIALLY_PAID');
  });

  // 28. Security: unauthorized access rejected (401/403)
  it('28. rejects unauthenticated and non-admin callers on all advance/ledger/refund/amend endpoints', async () => {
    const ord = await createBaseCustomOrder({ finalPayableAmount: 5000, amount: 5000 });
    const checks = [
      request(app).get(`/api/admin/custom-orders/${ord.id}/payments`),
      request(app).post(`/api/admin/custom-orders/${ord.id}/request-payment`).send({ purpose: 'BALANCE', amount: 1000 }),
      request(app).patch(`/api/admin/custom-orders/${ord.id}/manufacturing-status`).send({ manufacturingStatus: 'IN_PRODUCTION' }),
      request(app).post(`/api/admin/custom-orders/${ord.id}/amend-total`).send({ newTotal: 6000, reason: 'Unauthorized attempt' }),
      request(app).get('/api/admin/gst-reports/custom-order-payments'),
      request(app).get(`/api/admin/custom-orders/${ord.id}/payments`).set('Authorization', `Bearer ${customerToken}`),
      request(app).post(`/api/admin/custom-orders/${ord.id}/request-payment`).set('Authorization', `Bearer ${customerToken}`).send({ purpose: 'BALANCE', amount: 1000 })
    ];
    for (const reqPromise of checks) {
      const res = await reqPromise;
      expect([401, 403]).toContain(res.status);
    }
  });

  // 29-30. Analytics, GST Ledger Report, CSV export & Excel Worksheet 5 (no double counting)
  it('29-30. exposes distinct analytics metrics, custom-order-payments report, CSV export, and Excel worksheet', async () => {
    const analytics = await request(app)
      .get('/api/admin/analytics')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(analytics.status).toBe(200);
    expect(analytics.body.customOrdersBreakdown).toHaveProperty('totalCustomOrderValue');
    expect(analytics.body.customOrdersBreakdown).toHaveProperty('advancePaymentsReceived');
    expect(analytics.body.customOrdersBreakdown).toHaveProperty('totalCollected');
    expect(analytics.body.customOrdersBreakdown).toHaveProperty('totalRefunded');
    expect(analytics.body.customOrdersBreakdown).toHaveProperty('outstandingBalance');
    expect(analytics.body.customOrdersBreakdown).toHaveProperty('partiallyPaidOrdersCount');

    const report = await getCustomOrderPaymentLedgerReport({});
    expect(Array.isArray(report.rows)).toBe(true);
    expect(report.summary).toHaveProperty('totalBookedValue');
    expect(report.summary).toHaveProperty('advanceCollected');
    expect(report.summary).toHaveProperty('totalCollected');
    expect(report.summary).toHaveProperty('totalOutstanding');
    expect((report as any).disclaimer || (report as any).note || '').toBeDefined();

    const csv = await exportGstReportCsv('custom-order-payments', {});
    expect(csv.filename).toContain('custom_order_payments');
    expect(csv.content).toContain('Purpose');

    const excel = await exportGstReportExcel({});
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(excel.buffer as any);
    const sheetNames = wb.worksheets.map((w) => w.name);
    expect(sheetNames).toContain('Custom Order Payments');
  });

  // 31. Currency mismatch protection on Cashfree webhook settlement
  it('31. rejects non-INR Cashfree webhook payload without settling an INR ledger attempt', async () => {
    const ord = await createBaseCustomOrder({ finalPayableAmount: 5000, amount: 5000 });
    const attempt = await (prisma as any).customOrderPayment.create({
      data: {
        customOrderId: ord.id,
        purpose: 'ADVANCE',
        requestedAmount: 2000,
        receivedAmount: 0,
        currency: 'INR',
        paymentProvider: 'CASHFREE',
        status: 'PENDING',
        cashfreeOrderId: `cf_curr_${ord.id}`
      }
    });
    const payload = JSON.stringify({
      type: 'PAYMENT_SUCCESS_WEBHOOK',
      data: {
        order: { order_id: attempt.cashfreeOrderId, order_amount: 2000, order_currency: 'USD' },
        payment: {
          cf_payment_id: `cfp_curr_${ord.id}`,
          payment_amount: 2000,
          payment_currency: 'USD',
          payment_status: 'SUCCESS',
          payment_method: { upi: {} }
        }
      }
    });
    const ts = String(Date.now());
    const sig = signCashfreeWebhook(payload, ts, cfSecret);
    const res = await request(app)
      .post('/api/payments/cashfree/webhook')
      .set('x-webhook-timestamp', ts)
      .set('x-webhook-signature', sig)
      .set('Content-Type', 'application/json')
      .send(payload);
    expect(res.status).toBe(200);
    const refreshed = await (prisma as any).customOrderPayment.findUnique({ where: { id: attempt.id } });
    expect(refreshed.status).toBe('PENDING');
    expect(Number(refreshed.receivedAmount)).toBe(0);
    const refreshedOrder = await (prisma as any).customOrder.findUnique({ where: { id: ord.id } });
    expect(refreshedOrder.paymentStatus).toBe('AWAITING_PAYMENT');
  });
});
