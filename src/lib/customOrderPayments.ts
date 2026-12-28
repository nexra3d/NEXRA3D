/**
 * NEXRA 3D — Custom Order Advance, Partial & Balance Payment Ledger Service
 *
 * Single source of truth for:
 * - Exact integer-paise advance/balance breakdown (never recalculates GST per installment)
 * - Persistent `CustomOrderPayment` ledger management under a single `CustomOrder` ID
 * - Safe Cashfree settlement (idempotent webhooks, delayed success after expiry, overpayment tracking)
 * - Manual offline payment recording (`CASH`, `UPI_OFFLINE`, `BANK_TRANSFER`, `CHEQUE`, `CARD_POS`, `OTHER`)
 * - Audited post-advance order total amendments
 * - Refund & cancellation tracking (never deletes verified payment records)
 * - Separate Advance / Balance Payment Acknowledgement PDF generation (`RCP/XXX/2026-27`)
 */

import crypto from 'crypto';
import prisma from './prisma.js';
import { rupeesToPaise, paiseToRupees, formatIndianStateDisplay } from './gst.js';
import { formatDisplayPaymentMethod, getStateFromGstin } from './gstCompliance.js';
import { deactivateCashfreeCustomOrder } from './cashfree.js';
import { storePrivateInvoicePdf, loadPrivateInvoicePdf } from './invoiceStorage.js';
import { generatePaymentReceiptPdf } from './paymentReceiptPdf.js';
import { allocateNextDocumentNumber, getCompanyGstSettings } from './invoices.js';

export type PaymentCollectionType = 'FULL' | 'ADVANCE';
export type AdvanceType = 'PERCENTAGE' | 'FIXED';
export type CustomOrderPaymentPurpose = 'FULL' | 'ADVANCE' | 'BALANCE' | 'INSTALLMENT';
export type CustomOrderPaymentAttemptStatus =
  | 'CREATED'
  | 'PENDING'
  | 'SUCCESS'
  | 'FAILED'
  | 'EXPIRED'
  | 'CANCELLED';
export type CustomOrderStatus =
  | 'AWAITING_PAYMENT'
  | 'PARTIALLY_PAID'
  | 'PAID'
  | 'PARTIALLY_REFUNDED'
  | 'REFUNDED'
  | 'CANCELLED'
  | 'EXPIRED';
export type ManufacturingStatus =
  | 'NOT_STARTED'
  | 'DESIGN_APPROVED'
  | 'IN_PRODUCTION'
  | 'QUALITY_CHECK'
  | 'READY_FOR_DISPATCH'
  | 'DISPATCHED'
  | 'READY_FOR_PICKUP'
  | 'COMPLETED'
  | 'ON_HOLD'
  | 'CANCELLED';

export const ALLOWED_MANUAL_METHODS = [
  'CASH',
  'BANK_TRANSFER',
  'UPI_OFFLINE',
  'CHEQUE',
  'CARD_POS',
  'OTHER'
] as const;

export const ALLOWED_MANUFACTURING_STATUSES: ManufacturingStatus[] = [
  'NOT_STARTED',
  'DESIGN_APPROVED',
  'IN_PRODUCTION',
  'QUALITY_CHECK',
  'READY_FOR_DISPATCH',
  'DISPATCHED',
  'READY_FOR_PICKUP',
  'COMPLETED',
  'ON_HOLD',
  'CANCELLED'
];

export interface AdvanceBreakdownInput {
  finalPayableAmount: number;
  paymentCollectionType?: string | null;
  advanceType?: string | null;
  advancePercentage?: number | string | null;
  fixedAdvanceAmount?: number | string | null;
}

export interface AdvanceBreakdownResult {
  paymentCollectionType: PaymentCollectionType;
  advanceType: AdvanceType | null;
  advancePercentage: number | null;
  finalPayableAmount: number;
  initialPayableAmount: number;
  requestedAdvanceAmount: number | null;
  remainingBalanceAmount: number;
  paise: {
    finalPayable: number;
    initialPayable: number;
    remainingBalance: number;
  };
}

/**
 * Computes exact integer-paise advance vs balance breakdown against the final GST-inclusive payable total.
 * Never recalculates GST per installment.
 */
export function calculateAdvanceBreakdown(input: AdvanceBreakdownInput): AdvanceBreakdownResult {
  const finalPaise = rupeesToPaise(input.finalPayableAmount);
  if (finalPaise <= 0) {
    throw new Error('Final payable order amount must be greater than ₹0.');
  }

  const colType: PaymentCollectionType =
    String(input.paymentCollectionType || 'FULL').trim().toUpperCase() === 'ADVANCE' ? 'ADVANCE' : 'FULL';

  if (colType === 'FULL') {
    return {
      paymentCollectionType: 'FULL',
      advanceType: null,
      advancePercentage: null,
      finalPayableAmount: paiseToRupees(finalPaise),
      initialPayableAmount: paiseToRupees(finalPaise),
      requestedAdvanceAmount: null,
      remainingBalanceAmount: 0,
      paise: {
        finalPayable: finalPaise,
        initialPayable: finalPaise,
        remainingBalance: 0
      }
    };
  }

  const rawAdvType = String(input.advanceType || '').trim().toUpperCase();
  const hasFixed = input.fixedAdvanceAmount !== undefined && input.fixedAdvanceAmount !== null && String(input.fixedAdvanceAmount).trim() !== '';
  const hasPct = input.advancePercentage !== undefined && input.advancePercentage !== null && String(input.advancePercentage).trim() !== '';

  const advType: AdvanceType =
    rawAdvType === 'FIXED' || (!rawAdvType && hasFixed && !hasPct) ? 'FIXED' : 'PERCENTAGE';

  let advPaise = 0;
  let resolvedPct: number | null = null;

  if (advType === 'PERCENTAGE') {
    const pctNum = Number(input.advancePercentage);
    if (!Number.isFinite(pctNum) || pctNum <= 0 || pctNum >= 100) {
      throw new Error('Advance percentage must be greater than 0% and less than 100%.');
    }
    resolvedPct = Math.round(pctNum * 100) / 100;
    advPaise = Math.round((finalPaise * resolvedPct) / 100);
    if (advPaise <= 0 || advPaise >= finalPaise) {
      throw new Error('Computed advance amount must be strictly between ₹0 and the full order total.');
    }
  } else {
    const fixedNum = Number(input.fixedAdvanceAmount);
    if (!Number.isFinite(fixedNum) || fixedNum <= 0) {
      throw new Error('Fixed advance amount must be greater than ₹0.');
    }
    advPaise = rupeesToPaise(fixedNum);
    if (advPaise <= 0 || advPaise >= finalPaise) {
      throw new Error('Fixed advance amount must be less than the full order total. Use Full Payment for 100%.');
    }
    resolvedPct = Math.round((advPaise / finalPaise) * 10000) / 100;
  }

  const remainingPaise = finalPaise - advPaise;
  return {
    paymentCollectionType: 'ADVANCE',
    advanceType: advType,
    advancePercentage: resolvedPct,
    finalPayableAmount: paiseToRupees(finalPaise),
    initialPayableAmount: paiseToRupees(advPaise),
    requestedAdvanceAmount: paiseToRupees(advPaise),
    remainingBalanceAmount: paiseToRupees(remainingPaise),
    paise: {
      finalPayable: finalPaise,
      initialPayable: advPaise,
      remainingBalance: remainingPaise
    }
  };
}

/**
 * Safe audit trail writer using existing `InvoiceAuditLog`.
 */
export async function logCustomOrderPaymentAudit(params: {
  entityType?: string;
  entityId: string;
  action: string;
  actorId?: string | null;
  actorEmail?: string | null;
  actorRole?: string | null;
  details?: Record<string, any>;
}) {
  try {
    await (prisma as any).invoiceAuditLog.create({
      data: {
        entityType: params.entityType || 'CUSTOM_ORDER_PAYMENT',
        entityId: params.entityId,
        action: params.action,
        actorId: params.actorId || null,
        actorEmail: params.actorEmail || null,
        actorRole: params.actorRole || 'SYSTEM',
        detailsJson: params.details || null
      }
    });
  } catch (err) {
    console.warn('[CustomOrderPayment Audit] Failed to write audit log:', (err as any)?.message || err);
  }
}

/**
 * Generates a unique short attempt reference for Cashfree order_id / link_id per payment attempt.
 */
export function buildCashfreeAttemptRef(customOrderId: string, purpose: string, attemptNumber: number): string {
  const shortOrder = String(customOrderId || 'co').replace(/[^a-zA-Z0-9]/g, '').slice(-10) || 'co';
  const pCode =
    purpose === 'ADVANCE'
      ? 'ADV'
      : purpose === 'BALANCE'
      ? 'BAL'
      : purpose === 'INSTALLMENT'
      ? 'INS'
      : 'FUL';
  const rand = crypto.randomBytes(2).toString('hex');
  return `${shortOrder}_${pCode}_${attemptNumber}_${rand}`.slice(0, 38);
}

/**
 * Recomputes and syncs parent `CustomOrder` financial aggregates strictly from verified `SUCCESS` ledger entries.
 * Never cancels a partially paid order when an individual QR attempt expires.
 */
export async function recomputeAndSyncCustomOrderAggregates(
  customOrderId: string,
  options: { preserveCancelled?: boolean; preferredActiveAttempt?: any } = {}
) {
  const order = await (prisma as any).customOrder.findUnique({ where: { id: customOrderId } });
  if (!order) return null;

  const payments: any[] = await (prisma as any).customOrderPayment.findMany({
    where: { customOrderId },
    orderBy: [{ createdAt: 'asc' }]
  });

  const totalOrderPaise = rupeesToPaise(order.finalPayableAmount ?? order.amount ?? 0);
  const successfulPayments = payments.filter((p) => p.status === 'SUCCESS');

  let totalReceivedPaise = 0;
  let totalRefundedPaise = 0;
  let latestVerifiedAt: Date | null = null;
  let lastVerifiedSource: string | null = null;

  for (const p of successfulPayments) {
    const recP = rupeesToPaise(p.receivedAmount ?? 0);
    const refP = rupeesToPaise(p.refundAmount ?? 0);
    totalReceivedPaise += recP;
    totalRefundedPaise += refP;
    const vDate = p.verifiedAt ? new Date(p.verifiedAt) : p.updatedAt ? new Date(p.updatedAt) : null;
    if (vDate && (!latestVerifiedAt || vDate.getTime() > latestVerifiedAt.getTime())) {
      latestVerifiedAt = vDate;
      lastVerifiedSource = p.verificationSource || 'CASHFREE_VERIFIED';
    }
  }

  const netReceivedPaise = Math.max(0, totalReceivedPaise - totalRefundedPaise);
  const outstandingPaise = Math.max(0, totalOrderPaise - netReceivedPaise);
  const overpaymentPaise = Math.max(0, netReceivedPaise - totalOrderPaise);

  let derivedStatus: string = order.paymentStatus || 'AWAITING_PAYMENT';
  const hasSuccessfulPayment = totalReceivedPaise > 0;

  if (options.preserveCancelled !== false && order.paymentStatus === 'CANCELLED' && netReceivedPaise === 0) {
    derivedStatus = totalRefundedPaise > 0 ? 'REFUNDED' : 'CANCELLED';
  } else if (hasSuccessfulPayment && netReceivedPaise === 0 && totalRefundedPaise > 0) {
    derivedStatus = 'REFUNDED';
  } else if (totalRefundedPaise > 0 && netReceivedPaise > 0 && netReceivedPaise < totalOrderPaise) {
    derivedStatus = 'PARTIALLY_REFUNDED';
  } else if (netReceivedPaise >= totalOrderPaise && totalOrderPaise > 0) {
    derivedStatus = 'PAID';
  } else if (netReceivedPaise > 0 && netReceivedPaise < totalOrderPaise) {
    derivedStatus = 'PARTIALLY_PAID';
  } else {
    // Zero net received — check if any active payment attempt exists
    const activeAttempt = payments.find(
      (p) => (p.status === 'CREATED' || p.status === 'PENDING') && (!p.expiresAt || new Date(p.expiresAt).getTime() > Date.now())
    );
    if (activeAttempt) {
      derivedStatus = 'AWAITING_PAYMENT';
    } else if (order.paymentStatus === 'CANCELLED') {
      derivedStatus = 'CANCELLED';
    } else if (order.paymentStatus === 'EXPIRED' || payments.some((p) => p.status === 'EXPIRED')) {
      derivedStatus = 'EXPIRED';
    } else {
      derivedStatus = 'AWAITING_PAYMENT';
    }
  }

  const fullyPaidAt =
    derivedStatus === 'PAID'
      ? order.fullyPaidAt || latestVerifiedAt || new Date()
      : null;

  const updateData: any = {
    totalReceivedAmount: paiseToRupees(totalReceivedPaise),
    totalRefundedAmount: paiseToRupees(totalRefundedPaise),
    netReceivedAmount: paiseToRupees(netReceivedPaise),
    outstandingBalance: paiseToRupees(outstandingPaise),
    overpaymentAmount: paiseToRupees(overpaymentPaise),
    paymentStatus: derivedStatus,
    fullyPaidAt,
    updatedAt: new Date()
  };

  if (derivedStatus === 'PAID' && !order.paidAt) {
    updateData.paidAt = latestVerifiedAt || new Date();
  }
  if (lastVerifiedSource && (derivedStatus === 'PAID' || derivedStatus === 'PARTIALLY_PAID')) {
    updateData.paymentVerificationSource = lastVerifiedSource;
  }

  // Keep top-level QR/link pointers synced to the latest active attempt (if any)
  const latestActive =
    options.preferredActiveAttempt ||
    [...payments]
      .reverse()
      .find((p) => (p.status === 'CREATED' || p.status === 'PENDING') && p.paymentLink);
  if (latestActive && derivedStatus !== 'PAID') {
    updateData.expiresAt = latestActive.expiresAt || order.expiresAt;
    updateData.paymentLink = latestActive.paymentLink;
    updateData.qrImageUrl = latestActive.qrImageUrl;
  }

  const updatedOrder = await (prisma as any).customOrder.update({
    where: { id: customOrderId },
    data: updateData
  });

  return { order: updatedOrder, payments };
}

/**
 * Generates and stores a separate Payment Acknowledgement PDF (`RCP/XXX/2026-27`).
 * NEVER touches or consumes the final GST Tax Invoice sequence.
 */
export async function issuePaymentReceiptForPayment(paymentId: string): Promise<{
  payment: any;
  receiptBuffer: Buffer;
  alreadyIssued: boolean;
}> {
  const payment = await (prisma as any).customOrderPayment.findUnique({ where: { id: paymentId } });
  if (!payment) {
    throw new Error(`Custom order payment '${paymentId}' not found.`);
  }

  if (payment.receiptNumber && (payment.receiptPdfBase64 || payment.receiptStoragePath)) {
    const existingBuf = await getCustomOrderReceiptPdfBuffer(payment);
    if (existingBuf) {
      return { payment, receiptBuffer: existingBuf, alreadyIssued: true };
    }
  }

  const order = await (prisma as any).customOrder.findUnique({
    where: { id: payment.customOrderId },
    include: { invoice: true }
  });
  if (!order) {
    throw new Error(`Parent custom order '${payment.customOrderId}' not found.`);
  }

  const settings = await getCompanyGstSettings();
  const issueDate = payment.verifiedAt ? new Date(payment.verifiedAt) : new Date();

  const alloc = payment.receiptNumber
    ? {
        documentNumber: payment.receiptNumber,
        sequenceNumber: payment.receiptSequenceNumber || 1,
        financialYear: payment.receiptFinancialYear || '2026-27'
      }
    : await allocateNextDocumentNumber('PAYMENT_RECEIPT', 'RCP', 1, issueDate);

  const supplierState = formatIndianStateDisplay(settings.state || order.supplierState || 'Telangana');
  const posState = formatIndianStateDisplay(order.placeOfSupplyState || order.deliveryState || supplierState);
  const isIntraState = supplierState.toLowerCase() === posState.toLowerCase();

  const customerAddr = [
    order.billingAddressLine1 || order.deliveryAddressLine1,
    order.billingAddressLine2 || order.deliveryAddressLine2,
    [order.billingCity || order.deliveryCity, order.billingState || order.deliveryState, order.billingPincode || order.deliveryPincode]
      .filter(Boolean)
      .join(', ')
  ]
    .filter(Boolean)
    .join(', ');

  const allSuccess = await (prisma as any).customOrderPayment.findMany({
    where: { customOrderId: order.id, status: 'SUCCESS' }
  });
  const totalReceivedPaise = allSuccess.reduce((sum: number, p: any) => sum + rupeesToPaise(p.receivedAmount || 0), 0);
  const totalRefundedPaise = allSuccess.reduce((sum: number, p: any) => sum + rupeesToPaise(p.refundAmount || 0), 0);
  const netReceivedPaise = Math.max(0, totalReceivedPaise - totalRefundedPaise);
  const totalOrderPaise = rupeesToPaise(order.finalPayableAmount ?? order.amount ?? 0);
  const outstandingPaise = Math.max(0, totalOrderPaise - netReceivedPaise);

  const purposeRaw = String(payment.purpose || 'FULL').toUpperCase();
  const purposeNormalized = (
    purposeRaw === 'ADVANCE' || purposeRaw === 'BALANCE' || purposeRaw === 'INSTALLMENT' ? purposeRaw : 'FULL'
  ) as 'ADVANCE' | 'BALANCE' | 'INSTALLMENT' | 'FULL';

  const { buffer, sha256 } = await generatePaymentReceiptPdf({
    receiptNumber: alloc.documentNumber,
    receiptDate: issueDate,
    purpose: purposeNormalized,
    customOrderId: order.id,
    orderTitle: order.customOrderName || order.description || 'Custom 3D Printed Order',
    orderDescription: order.description || null,
    hsnSacCode: order.hsnSacCode || null,
    gstRate: Number(order.gstRate || 0),
    taxableAmount: order.taxableAmount != null ? Number(order.taxableAmount) : null,
    totalGstAmount: order.totalGstAmount != null ? Number(order.totalGstAmount) : null,
    isIntraState,
    placeOfSupplyState: posState,
    finalInvoiceNumber: order.invoice?.invoiceNumber || null,
    supplier: {
      legalName: settings.legalName || 'VL AEROSPACE PRIVATE LIMITED',
      tradeName: settings.tradeName || 'NEXRA 3D',
      gstin: settings.gstin || null,
      addressLine1: settings.addressLine1 || 'Flat No: 202, Floor No – 2, Plot No 271',
      addressLine2: settings.addressLine2 || 'Pragati Nagar Road, Pragati Nagar',
      city: settings.city || 'Hyderabad',
      state: supplierState,
      pincode: settings.pincode || '500090',
      email: settings.email || 'sales@vlaerospace.in',
      phone: settings.phone || null,
      website: settings.website || 'https://nexra3d.in'
    },
    customer: {
      name: order.customerName || 'Customer',
      legalName: order.customerLegalName || null,
      billingType: order.customerBillingType || (order.customerGstin ? 'B2B' : 'B2C'),
      gstin: order.customerGstin || null,
      phone: order.phone || null,
      email: order.email || null,
      address: customerAddr || (getStateFromGstin(order.customerGstin) || null)
    },
    payment: {
      amountReceived: Number(payment.receivedAmount || payment.requestedAmount || 0),
      paymentMethod: formatDisplayPaymentMethod(payment.paymentMethod || payment.paymentProvider || 'Verified Payment'),
      paymentProvider: String(payment.paymentProvider || 'CASHFREE'),
      transactionReference: payment.transactionReference || payment.cashfreePaymentId || payment.cashfreeOrderId || null,
      verifiedAt: payment.verifiedAt || issueDate,
      verificationSource: payment.verificationSource || 'VERIFIED',
      adminRemarks: payment.adminRemarks || null
    },
    totals: {
      totalOrderAmount: paiseToRupees(totalOrderPaise),
      totalReceivedToDate: paiseToRupees(netReceivedPaise),
      outstandingBalance: paiseToRupees(outstandingPaise)
    }
  });

  const stored = await storePrivateInvoicePdf({
    subdir: 'receipts',
    documentNumber: alloc.documentNumber,
    buffer,
    sha256
  });

  const updatedPayment = await (prisma as any).customOrderPayment.update({
    where: { id: payment.id },
    data: {
      receiptNumber: alloc.documentNumber,
      receiptSequenceNumber: alloc.sequenceNumber,
      receiptFinancialYear: alloc.financialYear,
      receiptIssuedAt: issueDate,
      receiptPdfBase64: stored.storeDbBase64 ? buffer.toString('base64') : null,
      receiptPdfSha256: stored.sha256,
      receiptStoragePath: stored.storagePath,
      receiptStorageBucket: stored.bucket,
      receiptStorageProvider: stored.provider
    }
  });

  await logCustomOrderPaymentAudit({
    entityId: payment.id,
    action: 'PAYMENT_RECEIPT_ISSUED',
    details: {
      customOrderId: order.id,
      receiptNumber: alloc.documentNumber,
      purpose: purposeNormalized,
      amountReceived: Number(payment.receivedAmount || 0)
    }
  });

  return { payment: updatedPayment, receiptBuffer: buffer, alreadyIssued: false };
}

export async function getCustomOrderReceiptPdfBuffer(payment: any): Promise<Buffer | null> {
  if (!payment) return null;
  try {
    return await loadPrivateInvoicePdf({
      pdfStorageProvider: payment.receiptStorageProvider,
      pdfStorageBucket: payment.receiptStorageBucket,
      pdfStoragePath: payment.receiptStoragePath,
      pdfBase64: payment.receiptPdfBase64
    });
  } catch {
    if (payment.receiptPdfBase64) {
      return Buffer.from(payment.receiptPdfBase64, 'base64');
    }
    return null;
  }
}

export interface SettlePaymentInput {
  paymentId: string;
  customOrderId: string;
  receivedAmount?: number | null;
  cashfreePaymentId?: string | null;
  paymentMethod?: string | null;
  verificationSource?: string;
  transactionReference?: string | null;
  verifiedAt?: Date | null;
  webhookEventKey?: string | null;
  rawPayloadJson?: any;
}

/**
 * Idempotently settles a `CustomOrderPayment` attempt (handles duplicate webhooks,
 * delayed payment success after QR expiry, concurrent attempts, and overpayment).
 * Returns whether the parent order is now fully paid (triggering final invoice issuance).
 */
export async function settleCustomOrderPaymentAttempt(input: SettlePaymentInput): Promise<{
  settled: boolean;
  alreadyProcessed: boolean;
  overpaymentDetected: boolean;
  overpaymentAmount: number;
  isOrderFullyPaid: boolean;
  payment: any;
  order: any;
}> {
  const existingPayment = await (prisma as any).customOrderPayment.findUnique({
    where: { id: input.paymentId }
  });
  if (!existingPayment) {
    throw new Error(`Payment attempt '${input.paymentId}' not found.`);
  }

  // Idempotent return if this attempt is already marked SUCCESS
  if (existingPayment.status === 'SUCCESS') {
    const agg = await recomputeAndSyncCustomOrderAggregates(existingPayment.customOrderId);
    return {
      settled: false,
      alreadyProcessed: true,
      overpaymentDetected: Number(agg?.order?.overpaymentAmount || 0) > 0,
      overpaymentAmount: Number(agg?.order?.overpaymentAmount || 0),
      isOrderFullyPaid: agg?.order?.paymentStatus === 'PAID',
      payment: existingPayment,
      order: agg?.order
    };
  }

  const verifiedAt = input.verifiedAt ? new Date(input.verifiedAt) : new Date();
  const receivedRupees =
    input.receivedAmount != null && Number(input.receivedAmount) > 0
      ? Number(Number(input.receivedAmount).toFixed(2))
      : Number(existingPayment.requestedAmount || 0);

  const wasExpired = existingPayment.status === 'EXPIRED';

  const updateData: any = {
    status: 'SUCCESS',
    receivedAmount: receivedRupees,
    paymentMethod: input.paymentMethod || existingPayment.paymentMethod || 'CASHFREE',
    verificationSource: input.verificationSource || 'CASHFREE_VERIFIED',
    transactionReference:
      input.transactionReference || input.cashfreePaymentId || existingPayment.transactionReference || existingPayment.cashfreeOrderId || null,
    verifiedAt,
    webhookEventKey: input.webhookEventKey || existingPayment.webhookEventKey || null,
    rawPayloadJson: input.rawPayloadJson || existingPayment.rawPayloadJson || null,
    updatedAt: new Date()
  };

  if (input.cashfreePaymentId && !existingPayment.cashfreePaymentId) {
    updateData.cashfreePaymentId = String(input.cashfreePaymentId);
  }
  if (wasExpired) {
    updateData.adminRemarks = [
      existingPayment.adminRemarks,
      'Delayed payment verified after QR expiry.'
    ]
      .filter(Boolean)
      .join(' | ');
  }

  // Atomic guarded update — prevents double-settling under concurrent webhooks/verifications
  const guardResult = await (prisma as any).customOrderPayment.updateMany({
    where: {
      id: existingPayment.id,
      status: { not: 'SUCCESS' }
    },
    data: updateData
  });

  if (guardResult && typeof guardResult.count === 'number' && guardResult.count === 0) {
    const freshPayment = await (prisma as any).customOrderPayment.findUnique({ where: { id: existingPayment.id } });
    const agg = await recomputeAndSyncCustomOrderAggregates(existingPayment.customOrderId);
    return {
      settled: false,
      alreadyProcessed: true,
      overpaymentDetected: Number(agg?.order?.overpaymentAmount || 0) > 0,
      overpaymentAmount: Number(agg?.order?.overpaymentAmount || 0),
      isOrderFullyPaid: agg?.order?.paymentStatus === 'PAID',
      payment: freshPayment,
      order: agg?.order
    };
  }

  const updatedPayment = await (prisma as any).customOrderPayment.findUnique({ where: { id: existingPayment.id } });
  const agg = await recomputeAndSyncCustomOrderAggregates(existingPayment.customOrderId);
  const overpaymentAmount = Number(agg?.order?.overpaymentAmount || 0);
  const overpaymentDetected = overpaymentAmount > 0.005;
  const isOrderFullyPaid = agg?.order?.paymentStatus === 'PAID';

  // If the order is now fully paid, deactivate any other still-active Cashfree links to prevent overcollection
  if (isOrderFullyPaid && Array.isArray(agg?.payments)) {
    const competingAttempts = agg.payments.filter(
      (p: any) => p.id !== existingPayment.id && (p.status === 'CREATED' || p.status === 'PENDING')
    );
    for (const comp of competingAttempts) {
      try {
        await deactivateCashfreeCustomOrder(comp.cashfreeLinkId, comp.cashfreeOrderId);
      } catch {
        // non-blocking deactivation
      }
      await (prisma as any).customOrderPayment
        .update({
          where: { id: comp.id },
          data: {
            status: 'CANCELLED',
            adminRemarks: [comp.adminRemarks, 'Auto-cancelled after order reached full payment.'].filter(Boolean).join(' | '),
            updatedAt: new Date()
          }
        })
        .catch(() => {});
    }
  }

  // Generate separate Payment Acknowledgement PDF (never consumes final invoice sequence)
  let finalPaymentObj = updatedPayment;
  try {
    const rec = await issuePaymentReceiptForPayment(updatedPayment.id);
    finalPaymentObj = rec.payment;
  } catch (recErr) {
    console.warn('[CustomOrderPayment] Receipt PDF generation deferred:', (recErr as any)?.message || recErr);
  }

  await logCustomOrderPaymentAudit({
    entityId: existingPayment.id,
    action: wasExpired ? 'DELAYED_PAYMENT_SETTLED' : 'PAYMENT_SETTLED',
    details: {
      customOrderId: existingPayment.customOrderId,
      purpose: existingPayment.purpose,
      receivedAmount: receivedRupees,
      paymentMethod: updateData.paymentMethod,
      verificationSource: updateData.verificationSource,
      overpaymentDetected,
      overpaymentAmount,
      isOrderFullyPaid
    }
  });

  if (overpaymentDetected) {
    await logCustomOrderPaymentAudit({
      entityId: existingPayment.customOrderId,
      entityType: 'CUSTOM_ORDER',
      action: 'OVERPAYMENT_DETECTED',
      details: {
        paymentId: existingPayment.id,
        overpaymentAmount,
        totalReceived: Number(agg?.order?.totalReceivedAmount || 0),
        totalOrderAmount: Number(agg?.order?.finalPayableAmount ?? agg?.order?.amount ?? 0)
      }
    });
  }

  return {
    settled: true,
    alreadyProcessed: false,
    overpaymentDetected,
    overpaymentAmount,
    isOrderFullyPaid,
    payment: finalPaymentObj,
    order: agg?.order
  };
}

/**
 * Records an audited manual/offline payment (Cash, Bank Transfer, Direct UPI, Cheque, Card POS, Other).
 * Supports Advance, Installment/Partial, Balance, and Full purposes.
 */
export async function recordManualCustomOrderPayment(input: {
  customOrderId: string;
  purpose: CustomOrderPaymentPurpose;
  amount: number;
  paymentMethod: string;
  paymentDate?: Date | string | null;
  transactionReference?: string | null;
  adminRemarks: string;
  evidenceReference?: string | null;
  recordedBy?: string | null;
  actorId?: string | null;
  actorEmail?: string | null;
  allowOverpayment?: boolean;
}) {
  const order = await (prisma as any).customOrder.findUnique({ where: { id: input.customOrderId } });
  if (!order) throw new Error('Custom order not found.');
  if (order.paymentStatus === 'CANCELLED') {
    throw new Error('Cannot record payment against a cancelled custom order.');
  }

  const method = String(input.paymentMethod || 'OTHER').trim().toUpperCase();
  if (!ALLOWED_MANUAL_METHODS.includes(method as any)) {
    throw new Error(`Unsupported manual payment method '${method}'.`);
  }

  const amountPaise = rupeesToPaise(input.amount);
  if (amountPaise <= 0) {
    throw new Error('Payment amount must be greater than ₹0.');
  }

  const currentAgg = await recomputeAndSyncCustomOrderAggregates(order.id);
  const outstandingPaise = rupeesToPaise(currentAgg?.order?.outstandingBalance ?? order.finalPayableAmount ?? order.amount ?? 0);

  if (outstandingPaise <= 0 && !input.allowOverpayment) {
    throw new Error('This custom order already has ₹0.00 outstanding balance.');
  }

  if (amountPaise > outstandingPaise && !input.allowOverpayment) {
    throw new Error(
      `Entered amount (₹${paiseToRupees(amountPaise).toFixed(2)}) exceeds outstanding balance (₹${paiseToRupees(outstandingPaise).toFixed(2)}). Enable overpayment confirmation if intentional.`
    );
  }

  const ref = String(input.transactionReference || '').trim();
  if (['BANK_TRANSFER', 'UPI_OFFLINE', 'CHEQUE', 'CARD_POS'].includes(method) && !ref) {
    throw new Error(`Transaction / reference number is required for ${method.replace('_', ' ')}.`);
  }

  const remarks = String(input.adminRemarks || '').trim();
  if (remarks.length < 3) {
    throw new Error('Please provide brief admin remarks / reason for manual payment confirmation.');
  }

  const paymentDate = input.paymentDate ? new Date(input.paymentDate) : new Date();
  if (isNaN(paymentDate.getTime())) {
    throw new Error('Invalid payment date.');
  }

  if (input.purpose === 'FULL' && amountPaise !== outstandingPaise && !input.allowOverpayment) {
    throw new Error(
      `Full payment amount (₹${paiseToRupees(amountPaise).toFixed(2)}) must match outstanding balance (₹${paiseToRupees(outstandingPaise).toFixed(2)}). Choose ADVANCE, INSTALLMENT, or BALANCE for partial payments.`
    );
  }

  const resolvedPurpose: CustomOrderPaymentPurpose = input.purpose;

  const created = await (prisma as any).customOrderPayment.create({
    data: {
      customOrderId: order.id,
      purpose: resolvedPurpose,
      requestedAmount: paiseToRupees(amountPaise),
      receivedAmount: paiseToRupees(amountPaise),
      currency: 'INR',
      paymentMethod: method,
      paymentProvider: 'MANUAL',
      status: 'SUCCESS',
      verifiedAt: paymentDate,
      verificationSource: 'MANUAL_OFFLINE',
      transactionReference: ref || null,
      adminRemarks: remarks,
      recordedBy: input.recordedBy || input.actorEmail || 'ADMIN',
      evidenceReference: input.evidenceReference || null,
      idempotencyKey: `manual_${order.id}_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`
    }
  });

  // Update legacy manual fields on parent order for backwards compatibility
  await (prisma as any).customOrder.update({
    where: { id: order.id },
    data: {
      manualPaymentMethod: method,
      manualPaymentReference: ref || null,
      manualPaymentAmount: paiseToRupees(amountPaise),
      manualPaymentDate: paymentDate,
      manualPaymentReason: remarks,
      manualPaymentEvidence: input.evidenceReference || null,
      manualConfirmedBy: input.recordedBy || input.actorEmail || 'ADMIN',
      manualConfirmedAt: new Date()
    }
  });

  const postAgg = await recomputeAndSyncCustomOrderAggregates(order.id);
  const isOrderFullyPaid = postAgg?.order?.paymentStatus === 'PAID';

  // Deactivate obsolete active Cashfree links if fully paid or if remaining balance decreased
  if (Array.isArray(postAgg?.payments)) {
    const activeLinks = postAgg.payments.filter(
      (p: any) => p.id !== created.id && (p.status === 'CREATED' || p.status === 'PENDING')
    );
    for (const lnk of activeLinks) {
      const linkAmtPaise = rupeesToPaise(lnk.requestedAmount || 0);
      const newOutPaise = rupeesToPaise(postAgg.order?.outstandingBalance || 0);
      if (isOrderFullyPaid || linkAmtPaise > newOutPaise) {
        try {
          await deactivateCashfreeCustomOrder(lnk.cashfreeLinkId, lnk.cashfreeOrderId);
        } catch {
          // non-blocking
        }
        await (prisma as any).customOrderPayment
          .update({
            where: { id: lnk.id },
            data: {
              status: 'CANCELLED',
              adminRemarks: [lnk.adminRemarks, 'Deactivated after manual payment reduced remaining balance.'].filter(Boolean).join(' | ')
            }
          })
          .catch(() => {});
      }
    }
  }

  let receiptPayment = created;
  try {
    const rec = await issuePaymentReceiptForPayment(created.id);
    receiptPayment = rec.payment;
  } catch (err) {
    console.warn('[ManualPayment] Receipt generation warning:', (err as any)?.message || err);
  }

  await logCustomOrderPaymentAudit({
    entityId: created.id,
    action: 'MANUAL_PAYMENT_RECORDED',
    actorId: input.actorId,
    actorEmail: input.actorEmail,
    actorRole: 'ADMIN',
    details: {
      customOrderId: order.id,
      purpose: resolvedPurpose,
      amount: paiseToRupees(amountPaise),
      paymentMethod: method,
      transactionReference: ref || null,
      remarks,
      isOrderFullyPaid
    }
  });

  return {
    payment: receiptPayment,
    order: postAgg?.order,
    isOrderFullyPaid,
    overpaymentDetected: Number(postAgg?.order?.overpaymentAmount || 0) > 0.005
  };
}

/**
 * Audited post-advance price amendment. Never silently overwrites total;
 * records full amendment history, recalculates outstandingBalance, and deactivates obsolete Cashfree links.
 */
export async function amendCustomOrderTotal(input: {
  customOrderId: string;
  newFinalPayableAmount: number;
  reason: string;
  actorId?: string | null;
  actorEmail?: string | null;
}) {
  const order = await (prisma as any).customOrder.findUnique({
    where: { id: input.customOrderId },
    include: { invoice: true }
  });
  if (!order) throw new Error('Custom order not found.');
  if (order.invoice) {
    throw new Error(
      `Cannot amend order total because final invoice ${order.invoice.invoiceNumber} has already been issued. Use a Credit Note or amendment invoice instead.`
    );
  }

  const newTotalPaise = rupeesToPaise(input.newFinalPayableAmount);
  if (newTotalPaise <= 0) {
    throw new Error('Amended total must be greater than ₹0.');
  }
  const cleanReason = String(input.reason || '').trim();
  if (cleanReason.length < 5) {
    throw new Error('Please provide a clear amendment reason (at least 5 characters).');
  }

  const oldTotalPaise = rupeesToPaise(order.finalPayableAmount ?? order.amount ?? 0);
  const existingHistory = Array.isArray(order.amendmentHistoryJson) ? order.amendmentHistoryJson : [];
  const entry = {
    amendedAt: new Date().toISOString(),
    previousTotal: paiseToRupees(oldTotalPaise),
    newTotal: paiseToRupees(newTotalPaise),
    reason: cleanReason,
    amendedBy: input.actorEmail || input.actorId || 'ADMIN'
  };

  // Deactivate any pending Cashfree links since total changed
  const activePayments = await (prisma as any).customOrderPayment.findMany({
    where: { customOrderId: order.id, status: { in: ['CREATED', 'PENDING'] } }
  });
  for (const ap of activePayments) {
    try {
      await deactivateCashfreeCustomOrder(ap.cashfreeLinkId, ap.cashfreeOrderId);
    } catch {
      // non-blocking
    }
    await (prisma as any).customOrderPayment.update({
      where: { id: ap.id },
      data: {
        status: 'CANCELLED',
        adminRemarks: [ap.adminRemarks, `Deactivated due to order amendment: ${cleanReason}`].filter(Boolean).join(' | ')
      }
    });
  }

  await (prisma as any).customOrder.update({
    where: { id: order.id },
    data: {
      finalPayableAmount: paiseToRupees(newTotalPaise),
      amount: paiseToRupees(newTotalPaise),
      amendedAt: new Date(),
      amendmentReason: cleanReason,
      amendmentHistoryJson: [...existingHistory, entry]
    }
  });

  const agg = await recomputeAndSyncCustomOrderAggregates(order.id);
  await logCustomOrderPaymentAudit({
    entityType: 'CUSTOM_ORDER',
    entityId: order.id,
    action: 'ORDER_TOTAL_AMENDED',
    actorId: input.actorId,
    actorEmail: input.actorEmail,
    actorRole: 'ADMIN',
    details: entry
  });

  return agg;
}

/**
 * Records an audited refund against a specific verified payment entry.
 * Preserves the original successful payment row permanently.
 */
export async function recordCustomOrderPaymentRefund(input: {
  customOrderId: string;
  paymentId: string;
  refundAmount: number;
  refundReference: string;
  refundReason: string;
  actorId?: string | null;
  actorEmail?: string | null;
}) {
  const payment = await (prisma as any).customOrderPayment.findUnique({ where: { id: input.paymentId } });
  if (!payment || payment.customOrderId !== input.customOrderId) {
    throw new Error('Payment record not found for this custom order.');
  }
  if (payment.status !== 'SUCCESS') {
    throw new Error('Only verified SUCCESS payments can be refunded.');
  }

  const receivedPaise = rupeesToPaise(payment.receivedAmount || 0);
  const alreadyRefundedPaise = rupeesToPaise(payment.refundAmount || 0);
  const refundablePaise = Math.max(0, receivedPaise - alreadyRefundedPaise);
  const reqRefundPaise = rupeesToPaise(input.refundAmount);

  if (reqRefundPaise <= 0 || reqRefundPaise > refundablePaise) {
    throw new Error(
      `Refund amount must be between ₹0.01 and ₹${paiseToRupees(refundablePaise).toFixed(2)}.`
    );
  }
  const reason = String(input.refundReason || '').trim();
  const ref = String(input.refundReference || '').trim();
  if (!ref || reason.length < 4) {
    throw new Error('Refund reference and reason are required.');
  }

  const newRefundTotalPaise = alreadyRefundedPaise + reqRefundPaise;
  const refundStatus = newRefundTotalPaise >= receivedPaise ? 'FULL_REFUND' : 'PARTIAL_REFUND';

  const updatedPayment = await (prisma as any).customOrderPayment.update({
    where: { id: payment.id },
    data: {
      refundAmount: paiseToRupees(newRefundTotalPaise),
      refundStatus,
      refundReference: ref,
      refundReason: reason,
      refundedAt: new Date(),
      adminRemarks: [payment.adminRemarks, `Refund ₹${paiseToRupees(reqRefundPaise).toFixed(2)} (${ref}): ${reason}`]
        .filter(Boolean)
        .join(' | ')
    }
  });

  const agg = await recomputeAndSyncCustomOrderAggregates(input.customOrderId);

  await logCustomOrderPaymentAudit({
    entityId: payment.id,
    action: 'PAYMENT_REFUND_RECORDED',
    actorId: input.actorId,
    actorEmail: input.actorEmail,
    actorRole: 'ADMIN',
    details: {
      customOrderId: input.customOrderId,
      refundAmount: paiseToRupees(reqRefundPaise),
      totalRefundedOnPayment: paiseToRupees(newRefundTotalPaise),
      refundStatus,
      refundReference: ref,
      refundReason: reason
    }
  });

  return { payment: updatedPayment, order: agg?.order };
}

/**
 * Returns a clean normalized payment summary object for admin and customer UIs.
 */
export function buildCustomOrderPaymentSummary(order: any, payments: any[] = []) {
  const totalOrderPaise = rupeesToPaise(order?.finalPayableAmount ?? order?.amount ?? 0);
  const safePayments = Array.isArray(payments) ? payments : [];

  const successPayments = safePayments.filter((p) => p.status === 'SUCCESS');
  const totalReceivedPaise =
    safePayments.length > 0
      ? successPayments.reduce((s, p) => s + rupeesToPaise(p.receivedAmount || 0), 0)
      : order?.paymentStatus === 'PAID'
      ? rupeesToPaise(order?.totalReceivedAmount || order?.finalPayableAmount || order?.amount || 0)
      : rupeesToPaise(order?.totalReceivedAmount || 0);
  const totalRefundedPaise =
    safePayments.length > 0
      ? successPayments.reduce((s, p) => s + rupeesToPaise(p.refundAmount || 0), 0)
      : rupeesToPaise(order?.totalRefundedAmount || 0);
  const netReceivedPaise = Math.max(0, totalReceivedPaise - totalRefundedPaise);
  const outstandingPaise = Math.max(0, totalOrderPaise - netReceivedPaise);
  const overpaymentPaise = Math.max(0, netReceivedPaise - totalOrderPaise);

  const advanceReceivedPaise = successPayments
    .filter((p) => String(p.purpose || '').toUpperCase() === 'ADVANCE')
    .reduce((s, p) => s + Math.max(0, rupeesToPaise(p.receivedAmount || 0) - rupeesToPaise(p.refundAmount || 0)), 0);

  const now = Date.now();
  const activePaymentAttempt =
    [...safePayments]
      .reverse()
      .find(
        (p) =>
          (p.status === 'CREATED' || p.status === 'PENDING') &&
          (!p.expiresAt || new Date(p.expiresAt).getTime() > now)
      ) || null;

  return {
    paymentCollectionType: (order?.paymentCollectionType || 'FULL') as PaymentCollectionType,
    advanceType: order?.advanceType || null,
    advancePercentage: order?.advancePercentage != null ? Number(order.advancePercentage) : null,
    totalOrderAmount: paiseToRupees(totalOrderPaise),
    requestedAdvanceAmount: order?.requestedAdvanceAmount != null ? Number(order.requestedAdvanceAmount) : null,
    advanceReceivedAmount: paiseToRupees(advanceReceivedPaise),
    totalReceivedAmount: paiseToRupees(totalReceivedPaise),
    totalRefundedAmount: paiseToRupees(totalRefundedPaise),
    netReceivedAmount: paiseToRupees(netReceivedPaise),
    outstandingBalance: paiseToRupees(outstandingPaise),
    overpaymentAmount: paiseToRupees(overpaymentPaise),
    fullyPaidAt: order?.fullyPaidAt || null,
    manufacturingStatus: order?.manufacturingStatus || 'NOT_STARTED',
    hasActivePaymentLink: Boolean(activePaymentAttempt?.paymentLink),
    activePaymentAttempt: activePaymentAttempt
      ? {
          id: activePaymentAttempt.id,
          purpose: activePaymentAttempt.purpose,
          requestedAmount: Number(activePaymentAttempt.requestedAmount || 0),
          status: activePaymentAttempt.status,
          paymentLink: activePaymentAttempt.paymentLink,
          qrImageUrl: activePaymentAttempt.qrImageUrl,
          expiresAt: activePaymentAttempt.expiresAt,
          isSimulated: Boolean(activePaymentAttempt.isSimulated)
        }
      : null,
    paymentCount: successPayments.length,
    attemptCount: safePayments.length
  };
}
