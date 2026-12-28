/**
 * Phase 2 GST Reports & Excel/CSV Export Service (NEXRA 3D)
 *
 * - Separates statutory GST invoice reporting from payment collection analytics
 * - Distinguishes TAX_INVOICE, BILL_OF_SUPPLY, COMMERCIAL_INVOICE, INVOICE_CUM_BILL_OF_SUPPLY,
 *   GST_CREDIT_NOTE, and COMMERCIAL_CREDIT_NOTE (commercial credit notes do NOT reverse GST totals)
 * - Includes UQC/Unit, quantity, FY filter, consistent filters across UI/CSV/Excel
 * - Missing / unapproved / expired HSN-SAC classification report for catalog hygiene
 * - Explicit compliance disclaimer: internal accounting summary only (not certified GSTN return JSON)
 */

import ExcelJS from 'exceljs';
import { prisma } from './prisma.js';
import { paiseToRupees, rupeesToPaise } from './gst.js';
import { csvEscapeCell } from './gstCompliance.js';

export const GST_REPORT_DISCLAIMER =
  'Internal accounting summary generated from issued documents (separate from payment analytics). Not a certified GSTN GSTR-1/GSTR-3B return schema and never auto-filed. Verify with your Chartered Accountant before statutory filing.';

export interface GstReportFilters {
  fromDate?: string;
  toDate?: string;
  financialYear?: string;
  supplyType?: 'ALL' | 'B2B' | 'B2C';
  sourceType?: 'ALL' | 'ORDER' | 'CUSTOM_ORDER';
  documentType?: string;
  includeCreditNotes?: boolean;
  includeVoid?: boolean;
}

function inDateRange(val: any, fromDate?: string, toDate?: string): boolean {
  if (!fromDate && !toDate) return true;
  const ts = new Date(val).getTime();
  if (isNaN(ts)) return false;
  if (fromDate) {
    const start = new Date(`${fromDate.slice(0, 10)}T00:00:00.000+05:30`).getTime();
    if (!isNaN(start) && ts < start) return false;
  }
  if (toDate) {
    const end = new Date(`${toDate.slice(0, 10)}T23:59:59.999+05:30`).getTime();
    if (!isNaN(end) && ts > end) return false;
  }
  return true;
}

async function fetchFilteredInvoicesAndCreditNotes(filters: GstReportFilters = {}) {
  const allInvoices =
    (await (prisma as any).invoice.findMany({
      include: { items: true, creditNotes: true },
      orderBy: { issueDate: 'asc' }
    })) || [];

  const invoices = allInvoices.filter((inv: any) => {
    if (!filters.includeVoid && inv.status === 'VOID') return false;
    if (filters.financialYear && inv.financialYear !== filters.financialYear) return false;
    if (filters.supplyType && filters.supplyType !== 'ALL' && inv.supplyType !== filters.supplyType) return false;
    if (filters.sourceType && filters.sourceType !== 'ALL' && inv.sourceType !== filters.sourceType) return false;
    if (filters.documentType && filters.documentType !== 'ALL' && inv.invoiceType !== filters.documentType) return false;
    if (!inDateRange(inv.issueDate, filters.fromDate, filters.toDate)) return false;
    return true;
  });

  const allCreditNotes =
    filters.includeCreditNotes !== false
      ? (await (prisma as any).creditNote.findMany({
          include: { invoice: true },
          orderBy: { issueDate: 'asc' }
        })) || []
      : [];

  const creditNotes = allCreditNotes.filter((cn: any) => {
    if (filters.financialYear && cn.financialYear !== filters.financialYear) return false;
    if (filters.supplyType && filters.supplyType !== 'ALL' && cn.invoice?.supplyType && cn.invoice.supplyType !== filters.supplyType) return false;
    if (filters.sourceType && filters.sourceType !== 'ALL' && cn.invoice?.sourceType && cn.invoice.sourceType !== filters.sourceType) return false;
    const cnType = cn.creditNoteType || (cn.reversesGst === false ? 'COMMERCIAL_CREDIT_NOTE' : 'GST_CREDIT_NOTE');
    if (filters.documentType && filters.documentType !== 'ALL' && filters.documentType !== cnType && filters.documentType !== 'CREDIT_NOTE') {
      return false;
    }
    if (!inDateRange(cn.issueDate, filters.fromDate, filters.toDate)) return false;
    return true;
  });

  return { invoices, creditNotes };
}

export async function getGstSalesRegister(filters: GstReportFilters = {}) {
  const { invoices, creditNotes } = await fetchFilteredInvoicesAndCreditNotes(filters);

  const rows: any[] = [];
  let grossTaxablePaise = 0;
  let grossCgstPaise = 0;
  let grossSgstPaise = 0;
  let grossIgstPaise = 0;
  let grossTotalPaise = 0;

  for (const inv of invoices) {
    const cust = inv.customerSnapshot || {};
    const taxable = Number(inv.taxableAmount || 0);
    const cgst = Number(inv.cgstAmount || 0);
    const sgst = Number(inv.sgstAmount || 0);
    const igst = Number(inv.igstAmount || 0);
    const totalGst = Number(inv.totalGstAmount || 0);
    const total = Number(inv.totalAmount || 0);

    const docType = inv.invoiceType || 'TAX_INVOICE';
    grossTaxablePaise += rupeesToPaise(taxable);
    grossCgstPaise += rupeesToPaise(cgst);
    grossSgstPaise += rupeesToPaise(sgst);
    grossIgstPaise += rupeesToPaise(igst);
    grossTotalPaise += rupeesToPaise(total);

    rows.push({
      documentType: docType,
      documentNumber: inv.invoiceNumber,
      issueDate: new Date(inv.issueDate).toISOString(),
      financialYear: inv.financialYear,
      sourceType: inv.sourceType,
      paymentVerificationSource: inv.paymentVerificationSource || 'CASHFREE_VERIFIED',
      referenceId: inv.orderId || inv.customOrderId || '',
      originalInvoiceNumber: '',
      supplyType: inv.supplyType,
      customerName: cust.legalName || cust.name || 'Customer',
      customerGstin: cust.gstin || '',
      placeOfSupply: inv.placeOfSupplyState,
      placeOfSupplyCode: inv.placeOfSupplyCode || '',
      status: inv.status,
      reversesGst: false,
      taxableAmount: taxable,
      cgstAmount: cgst,
      sgstAmount: sgst,
      igstAmount: igst,
      totalGstAmount: totalGst,
      totalAmount: total
    });
  }

  let gstCnTaxablePaise = 0;
  let gstCnCgstPaise = 0;
  let gstCnSgstPaise = 0;
  let gstCnIgstPaise = 0;
  let gstCnTotalPaise = 0;
  let commercialCnTotalPaise = 0;
  let commercialCreditNoteCount = 0;

  for (const cn of creditNotes) {
    const cust = cn.customerSnapshot || {};
    const reversesGst = cn.reversesGst !== false && cn.creditNoteType !== 'COMMERCIAL_CREDIT_NOTE';
    const docType = reversesGst ? 'GST_CREDIT_NOTE' : 'COMMERCIAL_CREDIT_NOTE';
    const taxable = Number(cn.taxableAmount || 0);
    const cgst = reversesGst ? Number(cn.cgstAmount || 0) : 0;
    const sgst = reversesGst ? Number(cn.sgstAmount || 0) : 0;
    const igst = reversesGst ? Number(cn.igstAmount || 0) : 0;
    const totalGst = reversesGst ? Number(cn.totalGstAmount || 0) : 0;
    const total = Number(cn.totalAmount || 0);

    if (reversesGst) {
      gstCnTaxablePaise += rupeesToPaise(taxable);
      gstCnCgstPaise += rupeesToPaise(cgst);
      gstCnSgstPaise += rupeesToPaise(sgst);
      gstCnIgstPaise += rupeesToPaise(igst);
      gstCnTotalPaise += rupeesToPaise(total);
    } else {
      commercialCnTotalPaise += rupeesToPaise(total);
      commercialCreditNoteCount += 1;
    }

    rows.push({
      documentType: docType,
      documentNumber: cn.creditNoteNumber,
      issueDate: new Date(cn.issueDate).toISOString(),
      financialYear: cn.financialYear,
      sourceType: cn.invoice?.sourceType || (cn.customOrderId ? 'CUSTOM_ORDER' : 'ORDER'),
      paymentVerificationSource: cn.invoice?.paymentVerificationSource || '',
      referenceId: cn.orderId || cn.customOrderId || '',
      originalInvoiceNumber: cn.invoice?.invoiceNumber || '',
      supplyType: cn.invoice?.supplyType || 'B2C',
      customerName: cust.legalName || cust.name || 'Customer',
      customerGstin: cust.gstin || '',
      placeOfSupply: cn.placeOfSupplyState,
      placeOfSupplyCode: cn.invoice?.placeOfSupplyCode || '',
      status: cn.reason,
      reversesGst,
      taxableAmount: taxable === 0 ? 0 : -taxable,
      cgstAmount: cgst === 0 ? 0 : -cgst,
      sgstAmount: sgst === 0 ? 0 : -sgst,
      igstAmount: igst === 0 ? 0 : -igst,
      totalGstAmount: totalGst === 0 ? 0 : -totalGst,
      totalAmount: total === 0 ? 0 : -total
    });
  }

  return {
    disclaimer: GST_REPORT_DISCLAIMER,
    filters,
    invoiceCount: invoices.length,
    creditNoteCount: creditNotes.length,
    commercialCreditNoteCount,
    rows,
    totals: {
      grossTaxableAmount: paiseToRupees(grossTaxablePaise),
      grossCgstAmount: paiseToRupees(grossCgstPaise),
      grossSgstAmount: paiseToRupees(grossSgstPaise),
      grossIgstAmount: paiseToRupees(grossIgstPaise),
      grossTotalGstAmount: paiseToRupees(grossCgstPaise + grossSgstPaise + grossIgstPaise),
      grossTotalAmount: paiseToRupees(grossTotalPaise),
      creditNoteTaxableAmount: paiseToRupees(gstCnTaxablePaise),
      creditNoteGstAmount: paiseToRupees(gstCnCgstPaise + gstCnSgstPaise + gstCnIgstPaise),
      creditNoteTotalAmount: paiseToRupees(gstCnTotalPaise),
      commercialCreditNoteTotalAmount: paiseToRupees(commercialCnTotalPaise),
      netTaxableAmount: paiseToRupees(grossTaxablePaise - gstCnTaxablePaise),
      netCgstAmount: paiseToRupees(grossCgstPaise - gstCnCgstPaise),
      netSgstAmount: paiseToRupees(grossSgstPaise - gstCnSgstPaise),
      netIgstAmount: paiseToRupees(grossIgstPaise - gstCnIgstPaise),
      netTotalGstAmount: paiseToRupees(
        grossCgstPaise + grossSgstPaise + grossIgstPaise - (gstCnCgstPaise + gstCnSgstPaise + gstCnIgstPaise)
      ),
      netTotalAmount: paiseToRupees(grossTotalPaise - gstCnTotalPaise - commercialCnTotalPaise)
    }
  };
}

export async function getHsnSummaryReport(filters: GstReportFilters = {}) {
  const { invoices, creditNotes } = await fetchFilteredInvoicesAndCreditNotes(filters);
  const buckets = new Map<
    string,
    {
      hsnSacCode: string;
      description: string;
      uqc: string;
      gstRate: number;
      totalQuantity: number;
      taxablePaise: number;
      cgstPaise: number;
      sgstPaise: number;
      igstPaise: number;
      totalTaxPaise: number;
      totalValuePaise: number;
    }
  >();

  const applyRow = (row: any, sign: 1 | -1, reverseGst = true) => {
    const code = String(row.hsnSacCode || 'UNASSIGNED').trim() || 'UNASSIGNED';
    const rate = reverseGst ? Number(row.gstRate || 0) : 0;
    const uqc = String(row.unit || (row.isShipping ? 'SER' : 'NOS')).toUpperCase();
    const key = `${code}__${uqc}__${rate.toFixed(2)}`;
    const b = buckets.get(key) || {
      hsnSacCode: code,
      description: String(row.description || row.name || ''),
      uqc,
      gstRate: rate,
      totalQuantity: 0,
      taxablePaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      totalTaxPaise: 0,
      totalValuePaise: 0
    };
    const qty = Number(row.quantity || 0);
    const taxable = rupeesToPaise(row.taxableAmount);
    const cgst = reverseGst ? rupeesToPaise(row.cgstAmount) : 0;
    const sgst = reverseGst ? rupeesToPaise(row.sgstAmount) : 0;
    const igst = reverseGst ? rupeesToPaise(row.igstAmount) : 0;
    const tax = cgst + sgst + igst;
    b.totalQuantity += sign * qty;
    b.taxablePaise += sign * taxable;
    b.cgstPaise += sign * cgst;
    b.sgstPaise += sign * sgst;
    b.igstPaise += sign * igst;
    b.totalTaxPaise += sign * tax;
    b.totalValuePaise += sign * (taxable + tax);
    buckets.set(key, b);
  };

  for (const inv of invoices) {
    if (Array.isArray(inv.items) && inv.items.length > 0) {
      inv.items.forEach((it: any) => applyRow(it, 1, true));
    } else if (Array.isArray(inv.hsnSummary)) {
      inv.hsnSummary.forEach((hs: any) => applyRow(hs, 1, true));
    }
  }

  for (const cn of creditNotes) {
    const reversesGst = cn.reversesGst !== false && cn.creditNoteType !== 'COMMERCIAL_CREDIT_NOTE';
    if (!reversesGst) continue; // Commercial credit notes do NOT reduce GST HSN tax totals
    const items = Array.isArray(cn.itemsJson) && cn.itemsJson.length > 0 ? cn.itemsJson : cn.hsnSummary || [];
    items.forEach((it: any) => applyRow(it, -1, true));
  }

  const rows = Array.from(buckets.values())
    .sort((a, b) => a.hsnSacCode.localeCompare(b.hsnSacCode) || a.gstRate - b.gstRate)
    .map((b) => ({
      hsnSacCode: b.hsnSacCode,
      description: b.description,
      uqc: b.uqc,
      gstRate: b.gstRate,
      totalQuantity: b.totalQuantity,
      taxableAmount: paiseToRupees(b.taxablePaise),
      cgstAmount: paiseToRupees(b.cgstPaise),
      sgstAmount: paiseToRupees(b.sgstPaise),
      igstAmount: paiseToRupees(b.igstPaise),
      totalGstAmount: paiseToRupees(b.totalTaxPaise),
      totalValue: paiseToRupees(b.totalValuePaise)
    }));

  const totals = rows.reduce(
    (acc, r) => ({
      totalQuantity: acc.totalQuantity + r.totalQuantity,
      taxableAmount: paiseToRupees(rupeesToPaise(acc.taxableAmount) + rupeesToPaise(r.taxableAmount)),
      cgstAmount: paiseToRupees(rupeesToPaise(acc.cgstAmount) + rupeesToPaise(r.cgstAmount)),
      sgstAmount: paiseToRupees(rupeesToPaise(acc.sgstAmount) + rupeesToPaise(r.sgstAmount)),
      igstAmount: paiseToRupees(rupeesToPaise(acc.igstAmount) + rupeesToPaise(r.igstAmount)),
      totalGstAmount: paiseToRupees(rupeesToPaise(acc.totalGstAmount) + rupeesToPaise(r.totalGstAmount)),
      totalValue: paiseToRupees(rupeesToPaise(acc.totalValue) + rupeesToPaise(r.totalValue))
    }),
    { totalQuantity: 0, taxableAmount: 0, cgstAmount: 0, sgstAmount: 0, igstAmount: 0, totalGstAmount: 0, totalValue: 0 }
  );

  return { disclaimer: GST_REPORT_DISCLAIMER, filters, rows, totals };
}

export async function getB2bB2cReport(filters: GstReportFilters = {}) {
  const { invoices } = await fetchFilteredInvoicesAndCreditNotes({ ...filters, supplyType: 'ALL' });

  const b2bInvoices: any[] = [];
  const b2cInvoices: any[] = [];
  let b2bTaxable = 0,
    b2bGst = 0,
    b2bTotal = 0;
  let b2cTaxable = 0,
    b2cGst = 0,
    b2cTotal = 0;

  for (const inv of invoices) {
    const cust = inv.customerSnapshot || {};
    const entry = {
      documentType: inv.invoiceType || 'TAX_INVOICE',
      invoiceNumber: inv.invoiceNumber,
      issueDate: new Date(inv.issueDate).toISOString(),
      financialYear: inv.financialYear,
      sourceType: inv.sourceType,
      customerName: cust.legalName || cust.name || 'Customer',
      customerGstin: cust.gstin || '',
      placeOfSupply: inv.placeOfSupplyState,
      placeOfSupplyCode: inv.placeOfSupplyCode || '',
      isIntraState: Boolean(inv.isIntraState),
      taxableAmount: Number(inv.taxableAmount || 0),
      cgstAmount: Number(inv.cgstAmount || 0),
      sgstAmount: Number(inv.sgstAmount || 0),
      igstAmount: Number(inv.igstAmount || 0),
      totalGstAmount: Number(inv.totalGstAmount || 0),
      totalAmount: Number(inv.totalAmount || 0),
      status: inv.status
    };

    if (inv.supplyType === 'B2B') {
      b2bInvoices.push(entry);
      b2bTaxable += rupeesToPaise(entry.taxableAmount);
      b2bGst += rupeesToPaise(entry.totalGstAmount);
      b2bTotal += rupeesToPaise(entry.totalAmount);
    } else {
      b2cInvoices.push(entry);
      b2cTaxable += rupeesToPaise(entry.taxableAmount);
      b2cGst += rupeesToPaise(entry.totalGstAmount);
      b2cTotal += rupeesToPaise(entry.totalAmount);
    }
  }

  return {
    disclaimer: GST_REPORT_DISCLAIMER,
    filters,
    b2b: {
      count: b2bInvoices.length,
      taxableAmount: paiseToRupees(b2bTaxable),
      totalGstAmount: paiseToRupees(b2bGst),
      totalAmount: paiseToRupees(b2bTotal),
      invoices: b2bInvoices
    },
    b2c: {
      count: b2cInvoices.length,
      taxableAmount: paiseToRupees(b2cTaxable),
      totalGstAmount: paiseToRupees(b2cGst),
      totalAmount: paiseToRupees(b2cTotal),
      invoices: b2cInvoices
    }
  };
}

export async function getMissingHsnClassificationReport() {
  const [products, hsnList] = await Promise.all([
    prisma.product.findMany({
      select: {
        id: true,
        name: true,
        hsnSacCode: true,
        hsnSacId: true,
        taxPercentage: true,
        gstMode: true
      }
    }).catch(() => []),
    (prisma as any).hsnSacMaster.findMany().catch(() => [])
  ]);

  const hsnByCode = new Map<string, any>();
  for (const h of hsnList || []) {
    hsnByCode.set(String(h.code), h);
  }

  const now = Date.now();
  const missing: any[] = [];
  const unapprovedOrExpired: any[] = [];

  for (const p of products || []) {
    const code = String((p as any).hsnSacCode || '').trim();
    if (!code) {
      missing.push({
        id: p.id,
        name: p.name,
        taxPercentage: Number(p.taxPercentage || 0),
        issue: 'MISSING_HSN_SAC'
      });
      continue;
    }
    const master = hsnByCode.get(code);
    if (!master) {
      unapprovedOrExpired.push({
        id: p.id,
        name: p.name,
        hsnSacCode: code,
        issue: 'UNLINKED_MASTER_CODE'
      });
    } else if (master.approvalStatus && master.approvalStatus !== 'APPROVED') {
      unapprovedOrExpired.push({
        id: p.id,
        name: p.name,
        hsnSacCode: code,
        issue: `STATUS_${master.approvalStatus}`
      });
    } else if (master.effectiveTo && new Date(master.effectiveTo).getTime() < now) {
      unapprovedOrExpired.push({
        id: p.id,
        name: p.name,
        hsnSacCode: code,
        issue: 'EXPIRED_HSN_SAC'
      });
    }
  }

  return {
    totalProducts: (products || []).length,
    missingCount: missing.length,
    unapprovedOrExpiredCount: unapprovedOrExpired.length,
    missing,
    unapprovedOrExpired
  };
}

export async function getCustomOrderPaymentLedgerReport(filters: GstReportFilters = {}) {
  const fromDt = filters.fromDate ? new Date(filters.fromDate) : null;
  const toDt = filters.toDate ? new Date(filters.toDate) : null;

  const [orders, payments]: [any[], any[]] = await Promise.all([
    (prisma as any).customOrder.findMany({
      include: { invoice: true },
      orderBy: { createdAt: 'desc' }
    }),
    (prisma as any).customOrderPayment.findMany({
      orderBy: { createdAt: 'desc' }
    })
  ]);

  const orderMap = new Map<string, any>();
  for (const o of orders) orderMap.set(o.id, o);

  const filteredPayments = payments.filter((p) => {
    const refDt = p.verifiedAt ? new Date(p.verifiedAt) : p.createdAt ? new Date(p.createdAt) : null;
    if (fromDt && !isNaN(fromDt.getTime()) && refDt && refDt < fromDt) return false;
    if (toDt && !isNaN(toDt.getTime()) && refDt && refDt > toDt) return false;
    return true;
  });

  const rows = filteredPayments.map((p) => {
    const o = orderMap.get(p.customOrderId);
    const totalOrder = Number(o?.finalPayableAmount ?? o?.amount ?? 0);
    const received = p.status === 'SUCCESS' ? Number(p.receivedAmount || 0) : 0;
    const refunded = p.status === 'SUCCESS' ? Number(p.refundAmount || 0) : 0;
    const netReceived = Math.max(0, received - refunded);
    return {
      paymentId: p.id,
      customOrderId: p.customOrderId,
      customerName: o?.customerName || 'Customer',
      customerGstin: o?.customerGstin || '',
      purpose: p.purpose || 'FULL',
      status: p.status || 'CREATED',
      paymentProvider: p.paymentProvider || 'CASHFREE',
      paymentMethod: p.paymentMethod || '',
      transactionReference: p.transactionReference || p.cashfreePaymentId || p.cashfreeOrderId || '',
      receiptNumber: p.receiptNumber || '',
      finalInvoiceNumber: o?.invoice?.invoiceNumber || '',
      verificationSource: p.verificationSource || 'PENDING',
      requestedAmount: Number(p.requestedAmount || 0),
      receivedAmount: received,
      refundAmount: refunded,
      netReceivedAmount: netReceived,
      orderTotalAmount: totalOrder,
      orderOutstandingBalance: Number(o?.outstandingBalance ?? Math.max(0, totalOrder - Number(o?.netReceivedAmount || 0))),
      orderPaymentStatus: o?.paymentStatus || 'AWAITING_PAYMENT',
      verifiedAt: p.verifiedAt ? new Date(p.verifiedAt).toISOString() : '',
      createdAt: p.createdAt ? new Date(p.createdAt).toISOString() : ''
    };
  });

  const totalBookedValue = orders
    .filter((o) => o.paymentStatus !== 'CANCELLED')
    .reduce((s, o) => s + Number(o.finalPayableAmount ?? o.amount ?? 0), 0);
  const advanceCollected = rows
    .filter((r) => r.status === 'SUCCESS' && r.purpose === 'ADVANCE')
    .reduce((s, r) => s + r.netReceivedAmount, 0);
  const totalCollected = rows
    .filter((r) => r.status === 'SUCCESS')
    .reduce((s, r) => s + r.netReceivedAmount, 0);
  const totalRefunded = rows
    .filter((r) => r.status === 'SUCCESS')
    .reduce((s, r) => s + r.refundAmount, 0);
  const totalOutstanding = orders
    .filter((o) => o.paymentStatus !== 'CANCELLED' && o.paymentStatus !== 'REFUNDED')
    .reduce((s, o) => s + Number(o.outstandingBalance ?? 0), 0);
  const partiallyPaidCount = orders.filter((o) => o.paymentStatus === 'PARTIALLY_PAID').length;
  const fullyPaidCount = orders.filter((o) => o.paymentStatus === 'PAID').length;

  return {
    rows,
    summary: {
      totalBookedValue: Number(totalBookedValue.toFixed(2)),
      advanceCollected: Number(advanceCollected.toFixed(2)),
      totalCollected: Number(totalCollected.toFixed(2)),
      totalRefunded: Number(totalRefunded.toFixed(2)),
      totalOutstanding: Number(totalOutstanding.toFixed(2)),
      partiallyPaidCount,
      fullyPaidCount,
      note: 'Cash collections & advances are reported separately from invoiced GST sales to prevent double counting.'
    }
  };
}

export async function exportGstReportCsv(
  reportType: 'sales-register' | 'hsn-summary' | 'b2b' | 'b2c' | 'custom-order-payments',
  filters: GstReportFilters = {}
): Promise<{ filename: string; content: string }> {
  const stamp = new Date().toISOString().slice(0, 10);

  if (reportType === 'custom-order-payments') {
    const ledger = await getCustomOrderPaymentLedgerReport(filters);
    const headers = [
      'Payment ID', 'Custom Order ID', 'Customer', 'GSTIN', 'Purpose', 'Attempt Status',
      'Provider', 'Method', 'Transaction Ref', 'Receipt No (Not Tax Inv)', 'Final Invoice No',
      'Order Total', 'Requested Amt', 'Received Amt', 'Refunded Amt', 'Net Received',
      'Order Outstanding', 'Order Status', 'Verified At'
    ];
    const lines = [
      csvEscapeCell('NOTE: Payment ledger reports cash collections separately from invoiced GST sales — do not double count advances and final invoices.'),
      headers.map(csvEscapeCell).join(','),
      ...ledger.rows.map((r) =>
        [
          r.paymentId, r.customOrderId, r.customerName, r.customerGstin, r.purpose, r.status,
          r.paymentProvider, r.paymentMethod, r.transactionReference, r.receiptNumber, r.finalInvoiceNumber,
          r.orderTotalAmount.toFixed(2), r.requestedAmount.toFixed(2), r.receivedAmount.toFixed(2),
          r.refundAmount.toFixed(2), r.netReceivedAmount.toFixed(2), r.orderOutstandingBalance.toFixed(2),
          r.orderPaymentStatus, r.verifiedAt ? r.verifiedAt.slice(0, 10) : ''
        ]
          .map(csvEscapeCell)
          .join(',')
      )
    ];
    return { filename: `nexra3d_custom_order_payments_${stamp}.csv`, content: lines.join('\r\n') };
  }

  if (reportType === 'hsn-summary') {
    const data = await getHsnSummaryReport(filters);
    const headers = ['HSN/SAC Code', 'Description', 'UQC', 'GST Rate (%)', 'Quantity', 'Taxable Value (INR)', 'CGST (INR)', 'SGST (INR)', 'IGST (INR)', 'Total GST (INR)', 'Total Value (INR)'];
    const lines = [
      csvEscapeCell(`DISCLAIMER: ${GST_REPORT_DISCLAIMER}`),
      headers.map(csvEscapeCell).join(','),
      ...data.rows.map((r) =>
        [
          r.hsnSacCode, r.description, r.uqc, r.gstRate, r.totalQuantity, r.taxableAmount.toFixed(2),
          r.cgstAmount.toFixed(2), r.sgstAmount.toFixed(2), r.igstAmount.toFixed(2),
          r.totalGstAmount.toFixed(2), r.totalValue.toFixed(2)
        ]
          .map(csvEscapeCell)
          .join(',')
      )
    ];
    return { filename: `nexra3d_hsn_sac_summary_${stamp}.csv`, content: lines.join('\r\n') };
  }

  if (reportType === 'b2b' || reportType === 'b2c') {
    const split = await getB2bB2cReport(filters);
    const list = reportType === 'b2b' ? split.b2b.invoices : split.b2c.invoices;
    const headers = ['Doc Type', 'Invoice No', 'Date', 'FY', 'Source', 'Customer Name', 'GSTIN', 'Place of Supply', 'State Code', 'Taxable Value', 'CGST', 'SGST', 'IGST', 'Total GST', 'Invoice Total', 'Status'];
    const lines = [
      csvEscapeCell(`DISCLAIMER: ${GST_REPORT_DISCLAIMER}`),
      headers.map(csvEscapeCell).join(','),
      ...list.map((r: any) =>
        [
          r.documentType, r.invoiceNumber, r.issueDate.slice(0, 10), r.financialYear, r.sourceType, r.customerName,
          r.customerGstin, r.placeOfSupply, r.placeOfSupplyCode, r.taxableAmount.toFixed(2),
          r.cgstAmount.toFixed(2), r.sgstAmount.toFixed(2), r.igstAmount.toFixed(2),
          r.totalGstAmount.toFixed(2), r.totalAmount.toFixed(2), r.status
        ]
          .map(csvEscapeCell)
          .join(',')
      )
    ];
    return { filename: `nexra3d_${reportType}_sales_${stamp}.csv`, content: lines.join('\r\n') };
  }

  const reg = await getGstSalesRegister(filters);
  const headers = ['Document Type', 'Document No', 'Date', 'FY', 'Source', 'Verification', 'Order Ref', 'Original Invoice', 'Supply Type', 'Customer Name', 'GSTIN', 'Place of Supply', 'State Code', 'Reverses GST', 'Status', 'Taxable Value', 'CGST', 'SGST', 'IGST', 'Total GST', 'Total Amount'];
  const lines = [
    csvEscapeCell(`DISCLAIMER: ${GST_REPORT_DISCLAIMER}`),
    headers.map(csvEscapeCell).join(','),
    ...reg.rows.map((r) =>
      [
        r.documentType, r.documentNumber, r.issueDate.slice(0, 10), r.financialYear, r.sourceType,
        r.paymentVerificationSource, r.referenceId, r.originalInvoiceNumber, r.supplyType, r.customerName,
        r.customerGstin, r.placeOfSupply, r.placeOfSupplyCode, r.reversesGst ? 'YES' : 'NO', r.status,
        r.taxableAmount.toFixed(2), r.cgstAmount.toFixed(2), r.sgstAmount.toFixed(2),
        r.igstAmount.toFixed(2), r.totalGstAmount.toFixed(2), r.totalAmount.toFixed(2)
      ]
        .map(csvEscapeCell)
        .join(',')
    )
  ];
  return { filename: `nexra3d_gst_sales_register_${stamp}.csv`, content: lines.join('\r\n') };
}

function styleHeaderRow(sheet: ExcelJS.Worksheet, colorHex = 'FF0F172A') {
  const row = sheet.getRow(1);
  row.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10 };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: colorHex } };
  row.alignment = { vertical: 'middle', horizontal: 'left' };
  row.height = 24;
  sheet.views = [{ state: 'frozen', ySplit: 1 }];
}

export async function exportGstReportExcel(filters: GstReportFilters = {}): Promise<{ filename: string; buffer: Buffer }> {
  const [salesReg, hsnReport, splitReport, coLedger] = await Promise.all([
    getGstSalesRegister(filters),
    getHsnSummaryReport(filters),
    getB2bB2cReport(filters),
    getCustomOrderPaymentLedgerReport(filters)
  ]);

  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'NEXRA 3D GST Billing System';
  workbook.created = new Date();

  // Sheet 1: GST Sales Register
  const wsSales = workbook.addWorksheet('Sales Register');
  wsSales.columns = [
    { header: 'Doc Type', key: 'documentType', width: 24 },
    { header: 'Document No', key: 'documentNumber', width: 20 },
    { header: 'Date', key: 'issueDate', width: 14 },
    { header: 'FY', key: 'financialYear', width: 10 },
    { header: 'Source', key: 'sourceType', width: 15 },
    { header: 'Verification', key: 'paymentVerificationSource', width: 18 },
    { header: 'Supply Type', key: 'supplyType', width: 11 },
    { header: 'Customer Name', key: 'customerName', width: 26 },
    { header: 'Customer GSTIN', key: 'customerGstin', width: 20 },
    { header: 'Place of Supply', key: 'placeOfSupply', width: 18 },
    { header: 'Original Invoice', key: 'originalInvoiceNumber', width: 20 },
    { header: 'Reverses GST', key: 'reversesGstLabel', width: 12 },
    { header: 'Status', key: 'status', width: 16 },
    { header: 'Taxable Value', key: 'taxableAmount', width: 15 },
    { header: 'CGST', key: 'cgstAmount', width: 13 },
    { header: 'SGST', key: 'sgstAmount', width: 13 },
    { header: 'IGST', key: 'igstAmount', width: 13 },
    { header: 'Total GST', key: 'totalGstAmount', width: 14 },
    { header: 'Total Amount', key: 'totalAmount', width: 16 }
  ];
  styleHeaderRow(wsSales, 'FF0F172A');
  for (const r of salesReg.rows) {
    wsSales.addRow({
      ...r,
      issueDate: r.issueDate.slice(0, 10),
      reversesGstLabel: r.reversesGst ? 'YES' : 'NO'
    });
  }
  const totalsRow = wsSales.addRow({
    documentType: 'NET TOTAL',
    taxableAmount: salesReg.totals.netTaxableAmount,
    cgstAmount: salesReg.totals.netCgstAmount,
    sgstAmount: salesReg.totals.netSgstAmount,
    igstAmount: salesReg.totals.netIgstAmount,
    totalGstAmount: salesReg.totals.netTotalGstAmount,
    totalAmount: salesReg.totals.netTotalAmount
  });
  totalsRow.font = { bold: true };
  totalsRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE2E8F0' } };

  if (salesReg.totals.commercialCreditNoteTotalAmount > 0) {
    const commRow = wsSales.addRow({
      documentType: 'COMMERCIAL CN (NO GST REV)',
      totalAmount: -salesReg.totals.commercialCreditNoteTotalAmount
    });
    commRow.font = { italic: true, color: { argb: 'FF9A3412' } };
  }

  // Sheet 2: HSN / SAC Summary
  const wsHsn = workbook.addWorksheet('HSN-SAC Summary');
  wsHsn.columns = [
    { header: 'HSN/SAC Code', key: 'hsnSacCode', width: 16 },
    { header: 'Description', key: 'description', width: 32 },
    { header: 'UQC', key: 'uqc', width: 9 },
    { header: 'GST Rate (%)', key: 'gstRate', width: 13 },
    { header: 'Net Qty', key: 'totalQuantity', width: 11 },
    { header: 'Taxable Value', key: 'taxableAmount', width: 16 },
    { header: 'CGST', key: 'cgstAmount', width: 13 },
    { header: 'SGST', key: 'sgstAmount', width: 13 },
    { header: 'IGST', key: 'igstAmount', width: 13 },
    { header: 'Total GST', key: 'totalGstAmount', width: 14 },
    { header: 'Total Value', key: 'totalValue', width: 16 }
  ];
  styleHeaderRow(wsHsn, 'FF4F46E5');
  for (const r of hsnReport.rows) {
    wsHsn.addRow(r);
  }
  const hsnTotalsRow = wsHsn.addRow({
    hsnSacCode: 'TOTAL',
    totalQuantity: hsnReport.totals.totalQuantity,
    taxableAmount: hsnReport.totals.taxableAmount,
    cgstAmount: hsnReport.totals.cgstAmount,
    sgstAmount: hsnReport.totals.sgstAmount,
    igstAmount: hsnReport.totals.igstAmount,
    totalGstAmount: hsnReport.totals.totalGstAmount,
    totalValue: hsnReport.totals.totalValue
  });
  hsnTotalsRow.font = { bold: true };

  // Sheet 3: B2B Invoices
  const wsB2b = workbook.addWorksheet('B2B Invoices');
  wsB2b.columns = [
    { header: 'Doc Type', key: 'documentType', width: 22 },
    { header: 'Invoice No', key: 'invoiceNumber', width: 20 },
    { header: 'Date', key: 'issueDate', width: 14 },
    { header: 'Customer / Legal Name', key: 'customerName', width: 26 },
    { header: 'GSTIN', key: 'customerGstin', width: 20 },
    { header: 'Place of Supply', key: 'placeOfSupply', width: 18 },
    { header: 'Taxable Value', key: 'taxableAmount', width: 15 },
    { header: 'CGST', key: 'cgstAmount', width: 13 },
    { header: 'SGST', key: 'sgstAmount', width: 13 },
    { header: 'IGST', key: 'igstAmount', width: 13 },
    { header: 'Total GST', key: 'totalGstAmount', width: 14 },
    { header: 'Invoice Total', key: 'totalAmount', width: 16 }
  ];
  styleHeaderRow(wsB2b, 'FF065F46');
  for (const r of splitReport.b2b.invoices) {
    wsB2b.addRow({ ...r, issueDate: r.issueDate.slice(0, 10) });
  }

  // Sheet 4: B2C Invoices
  const wsB2c = workbook.addWorksheet('B2C Invoices');
  wsB2c.columns = [
    { header: 'Doc Type', key: 'documentType', width: 22 },
    { header: 'Invoice No', key: 'invoiceNumber', width: 20 },
    { header: 'Date', key: 'issueDate', width: 14 },
    { header: 'Customer Name', key: 'customerName', width: 26 },
    { header: 'Place of Supply', key: 'placeOfSupply', width: 18 },
    { header: 'Taxable Value', key: 'taxableAmount', width: 15 },
    { header: 'CGST', key: 'cgstAmount', width: 13 },
    { header: 'SGST', key: 'sgstAmount', width: 13 },
    { header: 'IGST', key: 'igstAmount', width: 13 },
    { header: 'Total GST', key: 'totalGstAmount', width: 14 },
    { header: 'Invoice Total', key: 'totalAmount', width: 16 }
  ];
  styleHeaderRow(wsB2c, 'FF334155');
  for (const r of splitReport.b2c.invoices) {
    wsB2c.addRow({ ...r, issueDate: r.issueDate.slice(0, 10) });
  }

  // Sheet 5: Custom Order Payment Ledger (Collections & Receivables — distinct from Invoiced Sales)
  const wsCoPay = workbook.addWorksheet('Custom Order Payments');
  wsCoPay.columns = [
    { header: 'Custom Order ID', key: 'customOrderId', width: 22 },
    { header: 'Customer', key: 'customerName', width: 24 },
    { header: 'Purpose', key: 'purpose', width: 13 },
    { header: 'Status', key: 'status', width: 13 },
    { header: 'Provider', key: 'paymentProvider', width: 12 },
    { header: 'Method', key: 'paymentMethod', width: 15 },
    { header: 'Transaction Ref', key: 'transactionReference', width: 22 },
    { header: 'Receipt No', key: 'receiptNumber', width: 18 },
    { header: 'Final Invoice No', key: 'finalInvoiceNumber', width: 18 },
    { header: 'Order Total', key: 'orderTotalAmount', width: 14 },
    { header: 'Received', key: 'receivedAmount', width: 13 },
    { header: 'Refunded', key: 'refundAmount', width: 13 },
    { header: 'Net Received', key: 'netReceivedAmount', width: 14 },
    { header: 'Order Outstanding', key: 'orderOutstandingBalance', width: 16 },
    { header: 'Order Status', key: 'orderPaymentStatus', width: 18 },
    { header: 'Verified Date', key: 'verifiedDate', width: 14 }
  ];
  styleHeaderRow(wsCoPay, 'FF0E7490');
  for (const r of coLedger.rows) {
    wsCoPay.addRow({
      ...r,
      verifiedDate: r.verifiedAt ? r.verifiedAt.slice(0, 10) : ''
    });
  }
  const coSummaryRow = wsCoPay.addRow({
    customOrderId: 'COLLECTIONS SUMMARY',
    orderTotalAmount: coLedger.summary.totalBookedValue,
    receivedAmount: coLedger.summary.totalCollected + coLedger.summary.totalRefunded,
    refundAmount: coLedger.summary.totalRefunded,
    netReceivedAmount: coLedger.summary.totalCollected,
    orderOutstandingBalance: coLedger.summary.totalOutstanding
  });
  coSummaryRow.font = { bold: true };
  coSummaryRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFCFFAFE' } };

  // Sheet 6: Compliance Notes
  const wsNotes = workbook.addWorksheet('Compliance Notes');
  wsNotes.columns = [
    { header: 'Topic', key: 'topic', width: 26 },
    { header: 'Details', key: 'details', width: 88 }
  ];
  styleHeaderRow(wsNotes, 'FF475569');
  wsNotes.addRow({ topic: 'Statutory Disclaimer', details: GST_REPORT_DISCLAIMER });
  wsNotes.addRow({ topic: 'Advance & Balance Accounting', details: coLedger.summary.note });
  wsNotes.addRow({ topic: 'Generated At (ISO)', details: new Date().toISOString() });
  wsNotes.addRow({ topic: 'Applied Filters', details: JSON.stringify(filters) });
  wsNotes.addRow({
    topic: 'Commercial Credit Notes',
    details: 'Commercial credit notes adjust commercial revenue totals only and are excluded from GST tax reversal totals.'
  });

  const arrBuf = await workbook.xlsx.writeBuffer();
  const stamp = new Date().toISOString().slice(0, 10);
  return { filename: `nexra3d_gst_reports_${stamp}.xlsx`, buffer: Buffer.from(arrBuf) };
}
