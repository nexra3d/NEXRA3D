/**
 * Phase 2 Core GST Invoicing Engine (NEXRA 3D)
 *
 * - Company GST, registration type, shipping tax treatment & e-invoice settings (zero fabricated GSTIN/PAN/HSN)
 * - Statutory document classification (TAX_INVOICE, BILL_OF_SUPPLY, COMMERCIAL_INVOICE, INVOICE_CUM_BILL_OF_SUPPLY)
 * - Atomic DB-backed sequential numbering by (docType, financialYear) compliant with CGST Rule 46(b) (<= 16 chars)
 * - Multi-HSN / Multi-GST-rate invoice generation for storefront Orders & Custom Orders
 * - Private object storage adapter + SHA-256 integrity checks
 * - Cryptographic guest invoice access tokens (SHA-256 hash stored only, expiry, revocation, IDOR-safe)
 * - Item-level & quantity-level Credit Notes (GST Credit Note vs Commercial Credit Note)
 * - Voiding with audit trail (never reuses document numbers)
 * - Idempotent Resend email (PDF attachment + secure guest link) & WhatsApp/SMS notifications
 */

import crypto from 'crypto';
import { prisma } from './prisma.js';
import {
  calculateGstBreakdown,
  formatIndianStateDisplay,
  paiseToRupees,
  rupeesToPaise,
  GstPricingMode,
  ShippingTaxTreatment
} from './gst.js';
import {
  classifyInvoiceDocument,
  evaluateEInvoiceApplicability,
  formatCompliantDocumentNumber,
  formatDisplayPaymentMethod,
  formatInvoiceAttachmentFilename,
  getGstStateCode,
  getIndianFinancialYear,
  numberToIndianCurrencyWords,
  resolvePlaceOfSupplyRule,
  resolveSupplierRegistrationType,
  sanitizeDocumentPrefix,
  SupplierRegistrationType,
  validateGstin,
  validateInvoiceNumberFormat
} from './gstCompliance.js';
import {
  generateGstDocumentPdf,
  GstPdfDocumentData,
  PdfDocumentKind,
  PdfHsnSummaryRow,
  PdfLineItem,
  PdfSupplierInfo
} from './invoicePdf.js';
import {
  loadPrivateInvoicePdf,
  storePrivateInvoicePdf
} from './invoiceStorage.js';
import {
  sendCreditNoteEmail,
  sendInvoiceEmail,
  sendInvoiceWhatsappOrSms
} from './notifications.js';

export type InvoiceIssuanceTiming = 'ON_PAYMENT' | 'ON_DISPATCH' | 'MANUAL_ADMIN';
export type SequenceDocType =
  | 'INVOICE'
  | 'BILL_OF_SUPPLY'
  | 'COMMERCIAL_INVOICE'
  | 'CREDIT_NOTE'
  | 'PAYMENT_RECEIPT';

const DEFAULT_COMPANY_SETTINGS = {
  id: 'default',
  key: 'default',
  legalName: 'NEXRA 3D',
  tradeName: 'NEXRA 3D',
  registrationType: 'UNREGISTERED' as SupplierRegistrationType,
  gstin: null as string | null,
  pan: null as string | null,
  state: 'Telangana',
  stateCode: '36',
  addressLine1: 'Flat No - 202, Road No 10, ALEAP Industrial Area, Pragati Nagar',
  addressLine2: null as string | null,
  city: 'Hyderabad',
  pincode: '500090',
  country: 'India',
  phone: null as string | null,
  email: null as string | null,
  website: 'https://nexra3d.in',
  bankName: null as string | null,
  bankAccountNumber: null as string | null,
  bankIfsc: null as string | null,
  bankBranch: null as string | null,
  upiId: null as string | null,
  invoicePrefix: 'N3D',
  creditNotePrefix: 'CN',
  invoiceStartSequence: 1,
  creditNoteStartSequence: 1,
  invoiceIssuanceTiming: 'ON_PAYMENT' as InvoiceIssuanceTiming,
  defaultDeliverySacCode: null as string | null,
  defaultDeliveryGstRate: 18,
  defaultDeliveryPricingMode: 'EXCLUSIVE' as GstPricingMode,
  shippingTaxTreatment: 'COMPOSITE_PRINCIPAL' as ShippingTaxTreatment,
  defaultGstMode: 'EXCLUSIVE' as GstPricingMode,
  strictHsnEnforcement: false,
  aggregateAnnualTurnoverInr: 0,
  eInvoiceApplicable: false,
  eInvoiceThresholdInr: 50000000,
  eWayBillThresholdInr: 50000,
  eInvoiceProviderStatus: 'NOT_CONFIGURED',
  termsAndConditions: null as string | null,
  declarationText: null as string | null,
  authorizedSignatoryName: null as string | null,
  signatoryDesignation: null as string | null,
  logoUrl: '/assets/aistudio/Nexra_3D_logo_68e61069.jpeg'
};

export async function recordInvoiceAuditLog(params: {
  entityType: string;
  entityId: string;
  action: string;
  actorId?: string | null;
  actorEmail?: string | null;
  actorRole?: string | null;
  reason?: string | null;
  beforeJson?: any;
  afterJson?: any;
  metadata?: any;
}) {
  try {
    await (prisma as any).invoiceAuditLog.create({
      data: {
        entityType: String(params.entityType).toUpperCase(),
        entityId: String(params.entityId),
        action: String(params.action).toUpperCase(),
        actorId: params.actorId || null,
        actorEmail: params.actorEmail || null,
        actorRole: params.actorRole || null,
        reason: params.reason || null,
        beforeJson: params.beforeJson ?? null,
        afterJson: params.afterJson ?? null,
        metadata: params.metadata ?? null
      }
    });
  } catch {
    // Non-blocking audit logging fallback when mock/minimal DB lacks table
  }
}

export const CURRENT_INVOICE_TEMPLATE_VERSION = 'NEXRA_REF_V1';

export interface InvoiceTemplateConfig {
  defaultInvoiceNotes: string;
  signatureImageUrl: string | null;
  companyBannerTitle: string | null;
  signatoryCompanyLine: string | null;
  signatoryBrandLine: string | null;
}

const DEFAULT_TEMPLATE_CONFIG: InvoiceTemplateConfig = {
  defaultInvoiceNotes: 'Thanks for your business.',
  signatureImageUrl: null,
  companyBannerTitle: null,
  signatoryCompanyLine: null,
  signatoryBrandLine: null
};

export async function getInvoiceTemplateConfig(): Promise<InvoiceTemplateConfig> {
  try {
    const row = await prisma.siteSetting.findUnique({ where: { key: 'invoice_template_config' } });
    const val = (row?.value && typeof row.value === 'object' ? row.value : {}) as Record<string, any>;
    return {
      defaultInvoiceNotes:
        typeof val.defaultInvoiceNotes === 'string' && val.defaultInvoiceNotes.trim()
          ? val.defaultInvoiceNotes.trim()
          : DEFAULT_TEMPLATE_CONFIG.defaultInvoiceNotes,
      signatureImageUrl:
        typeof val.signatureImageUrl === 'string' && val.signatureImageUrl.trim()
          ? val.signatureImageUrl.trim()
          : null,
      companyBannerTitle:
        typeof val.companyBannerTitle === 'string' && val.companyBannerTitle.trim()
          ? val.companyBannerTitle.trim()
          : null,
      signatoryCompanyLine:
        typeof val.signatoryCompanyLine === 'string' && val.signatoryCompanyLine.trim()
          ? val.signatoryCompanyLine.trim()
          : null,
      signatoryBrandLine:
        typeof val.signatoryBrandLine === 'string' && val.signatoryBrandLine.trim()
          ? val.signatoryBrandLine.trim()
          : null
    };
  } catch {
    return { ...DEFAULT_TEMPLATE_CONFIG };
  }
}

export async function updateInvoiceTemplateConfig(
  input: Partial<InvoiceTemplateConfig>,
  adminIdentifier?: string
): Promise<InvoiceTemplateConfig> {
  const existing = await getInvoiceTemplateConfig();
  const next: InvoiceTemplateConfig = {
    defaultInvoiceNotes:
      input.defaultInvoiceNotes !== undefined
        ? String(input.defaultInvoiceNotes || '').trim() || 'Thanks for your business.'
        : existing.defaultInvoiceNotes,
    signatureImageUrl:
      input.signatureImageUrl !== undefined
        ? String(input.signatureImageUrl || '').trim() || null
        : existing.signatureImageUrl,
    companyBannerTitle:
      input.companyBannerTitle !== undefined
        ? String(input.companyBannerTitle || '').trim() || null
        : existing.companyBannerTitle,
    signatoryCompanyLine:
      input.signatoryCompanyLine !== undefined
        ? String(input.signatoryCompanyLine || '').trim() || null
        : existing.signatoryCompanyLine,
    signatoryBrandLine:
      input.signatoryBrandLine !== undefined
        ? String(input.signatoryBrandLine || '').trim() || null
        : existing.signatoryBrandLine
  };
  await prisma.siteSetting.upsert({
    where: { key: 'invoice_template_config' },
    create: { key: 'invoice_template_config', value: next as any },
    update: { value: next as any }
  });
  await recordInvoiceAuditLog({
    entityType: 'GST_SETTINGS',
    entityId: 'invoice_template_config',
    action: 'TEMPLATE_CONFIG_UPDATED',
    actorEmail: adminIdentifier || null,
    afterJson: {
      defaultInvoiceNotes: next.defaultInvoiceNotes,
      hasSignatureImage: Boolean(next.signatureImageUrl),
      companyBannerTitle: next.companyBannerTitle
    }
  });
  return next;
}

export async function getInvoiceSequenceOverview(financialYear?: string) {
  const fy = financialYear || getIndianFinancialYear();
  const sequences =
    (await (prisma as any).invoiceSequence
      .findMany({ where: { financialYear: fy } })
      .catch(() => [])) || [];
  const invoices =
    (await (prisma as any).invoice
      .findMany({ where: { financialYear: fy }, select: { sequenceNumber: true, invoiceType: true } })
      .catch(() => [])) || [];
  const maxIssuedBySeries: Record<string, number> = {
    INVOICE: 0,
    BILL_OF_SUPPLY: 0,
    COMMERCIAL_INVOICE: 0,
    CREDIT_NOTE: 0
  };
  for (const inv of invoices) {
    const series =
      inv.invoiceType === 'BILL_OF_SUPPLY'
        ? 'BILL_OF_SUPPLY'
        : inv.invoiceType === 'COMMERCIAL_INVOICE'
        ? 'COMMERCIAL_INVOICE'
        : 'INVOICE';
    maxIssuedBySeries[series] = Math.max(maxIssuedBySeries[series] || 0, Number(inv.sequenceNumber || 0));
  }
  const byType: Record<string, { lastNumber: number; nextNumber: number; maxIssued: number; prefix: string }> = {};
  for (const s of sequences) {
    const last = Number(s.lastNumber || 0);
    byType[s.docType] = {
      lastNumber: last,
      nextNumber: last + 1,
      maxIssued: maxIssuedBySeries[s.docType] || 0,
      prefix: s.prefix || 'N3D'
    };
  }
  return { financialYear: fy, sequences: byType, maxIssuedBySeries };
}

export async function setNextInvoiceSequence(params: {
  docType: SequenceDocType;
  financialYear?: string;
  nextSequenceNumber: number;
  prefix?: string;
  actorEmail?: string;
}) {
  const fy = params.financialYear || getIndianFinancialYear();
  const nextNum = Math.floor(Number(params.nextSequenceNumber));
  if (!Number.isFinite(nextNum) || nextNum < 1) {
    throw new Error('Next invoice sequence number must be at least 1.');
  }
  const overview = await getInvoiceSequenceOverview(fy);
  const maxIssued = overview.maxIssuedBySeries[params.docType] || 0;
  if (nextNum <= maxIssued) {
    throw new Error(
      `Cannot set next ${params.docType} sequence to ${nextNum} because sequence #${maxIssued} has already been issued for FY ${fy}.`
    );
  }
  const settings = await getCompanyGstSettings();
  const defaultPrefix =
    params.docType === 'CREDIT_NOTE'
      ? settings.creditNotePrefix || 'CN'
      : params.docType === 'BILL_OF_SUPPLY'
      ? `${settings.invoicePrefix || 'N3D'}B`
      : params.docType === 'COMMERCIAL_INVOICE'
      ? `${settings.invoicePrefix || 'N3D'}C`
      : settings.invoicePrefix || 'N3D';
  const cleanPrefix = sanitizeDocumentPrefix(params.prefix || defaultPrefix, defaultPrefix, 6);
  const targetLast = nextNum - 1;

  const existing = await (prisma as any).invoiceSequence
    .findUnique({ where: { docType_financialYear: { docType: params.docType, financialYear: fy } } })
    .catch(() => null);

  const saved = existing
    ? await (prisma as any).invoiceSequence.update({
        where: { docType_financialYear: { docType: params.docType, financialYear: fy } },
        data: { prefix: cleanPrefix, lastNumber: targetLast }
      })
    : await (prisma as any).invoiceSequence.create({
        data: { docType: params.docType, financialYear: fy, prefix: cleanPrefix, lastNumber: targetLast }
      });

  await recordInvoiceAuditLog({
    entityType: 'INVOICE_SEQUENCE',
    entityId: `${params.docType}:${fy}`,
    action: 'SEQUENCE_UPDATED',
    actorEmail: params.actorEmail || null,
    beforeJson: existing ? { lastNumber: existing.lastNumber, prefix: existing.prefix } : null,
    afterJson: { lastNumber: saved.lastNumber, nextSequenceNumber: nextNum, prefix: cleanPrefix }
  });

  return {
    financialYear: fy,
    docType: params.docType,
    prefix: cleanPrefix,
    lastNumber: saved.lastNumber,
    nextSequenceNumber: nextNum,
    previewNextNumber: formatCompliantDocumentNumber(cleanPrefix, new Date(), nextNum).documentNumber
  };
}

function extractMethodFromCashfreePayload(payload: any): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const paymentObj = payload?.data?.payment || payload?.payment || payload;
  if (paymentObj?.payment_group && typeof paymentObj.payment_group === 'string') {
    return formatDisplayPaymentMethod(paymentObj.payment_group);
  }
  const pm = paymentObj?.payment_method;
  if (pm && typeof pm === 'object') {
    const keys = Object.keys(pm);
    if (keys.length > 0) return formatDisplayPaymentMethod(keys[0]);
  }
  if (typeof pm === 'string' && pm.trim()) {
    return formatDisplayPaymentMethod(pm);
  }
  return null;
}

async function resolveActualPaymentDetails(params: {
  orderId?: string | null;
  customOrderId?: string | null;
  cfPaymentId?: string | null;
  paymentRecord?: any;
  fallbackMethod?: string | null;
  manualPaymentMethod?: string | null;
}): Promise<{ method: string; paymentDate: Date | null }> {
  if (params.manualPaymentMethod && String(params.manualPaymentMethod).trim()) {
    return { method: formatDisplayPaymentMethod(params.manualPaymentMethod), paymentDate: null };
  }

  // 1. Try Payment table rawResponse / paymentMethod
  if (params.paymentRecord) {
    const fromRaw = extractMethodFromCashfreePayload(params.paymentRecord.rawResponse);
    if (fromRaw && fromRaw !== 'Cashfree') {
      return {
        method: fromRaw,
        paymentDate: params.paymentRecord.paidAt ? new Date(params.paymentRecord.paidAt) : null
      };
    }
    const pm = String(params.paymentRecord.paymentMethod || '').trim();
    if (pm && pm.toUpperCase() !== 'CASHFREE' && pm.toUpperCase() !== 'RAZORPAY' && pm.toUpperCase() !== 'ONLINE') {
      return {
        method: formatDisplayPaymentMethod(pm),
        paymentDate: params.paymentRecord.paidAt ? new Date(params.paymentRecord.paidAt) : null
      };
    }
  }

  // 2. Try CashfreeWebhookEvent payload matching orderId / customOrderId / cfPaymentId
  try {
    const whereOr: any[] = [];
    if (params.cfPaymentId) whereOr.push({ cfPaymentId: String(params.cfPaymentId) });
    if (params.orderId) whereOr.push({ orderId: String(params.orderId) });
    if (params.customOrderId) whereOr.push({ customOrderId: String(params.customOrderId) });
    if (whereOr.length > 0 && (prisma as any).cashfreeWebhookEvent) {
      const evt = await (prisma as any).cashfreeWebhookEvent
        .findFirst({
          where: { OR: whereOr },
          orderBy: { processedAt: 'desc' }
        })
        .catch(() => null);
      if (evt?.payload) {
        const fromEvt = extractMethodFromCashfreePayload(evt.payload);
        if (fromEvt) {
          const rawTime = (evt.payload as any)?.data?.payment?.payment_time;
          return {
            method: fromEvt,
            paymentDate: rawTime ? new Date(rawTime) : evt.processedAt ? new Date(evt.processedAt) : null
          };
        }
      }
    }
  } catch {
    // non-fatal lookup
  }

  // 3. Fallback to recorded method without fabricating UPI
  if (params.fallbackMethod && String(params.fallbackMethod).trim()) {
    return { method: formatDisplayPaymentMethod(params.fallbackMethod), paymentDate: null };
  }
  return { method: 'Cashfree', paymentDate: null };
}

export async function getCompanyGstSettings() {
  const existing = await (prisma as any).companyGstSettings.findUnique({ where: { key: 'default' } }).catch(() => null);
  const tpl = await getInvoiceTemplateConfig();
  if (existing) {
    return {
      ...DEFAULT_COMPANY_SETTINGS,
      ...existing,
      registrationType: resolveSupplierRegistrationType(existing),
      defaultDeliveryGstRate: Number(existing.defaultDeliveryGstRate ?? 18),
      aggregateAnnualTurnoverInr: Number(existing.aggregateAnnualTurnoverInr ?? 0),
      eInvoiceThresholdInr: Number(existing.eInvoiceThresholdInr ?? 50000000),
      eWayBillThresholdInr: Number(existing.eWayBillThresholdInr ?? 50000),
      defaultInvoiceNotes: tpl.defaultInvoiceNotes,
      signatureImageUrl: tpl.signatureImageUrl,
      companyBannerTitle: tpl.companyBannerTitle,
      signatoryCompanyLine: tpl.signatoryCompanyLine,
      signatoryBrandLine: tpl.signatoryBrandLine
    };
  }
  return {
    ...DEFAULT_COMPANY_SETTINGS,
    defaultInvoiceNotes: tpl.defaultInvoiceNotes,
    signatureImageUrl: tpl.signatureImageUrl,
    companyBannerTitle: tpl.companyBannerTitle,
    signatoryCompanyLine: tpl.signatoryCompanyLine,
    signatoryBrandLine: tpl.signatoryBrandLine
  };
}

function normalizeShippingTaxTreatment(raw?: string | null): ShippingTaxTreatment {
  const v = String(raw || '').trim().toUpperCase();
  if (v === 'MIXED_HIGHEST' || v === 'INDEPENDENT_SAC' || v === 'EXEMPT' || v === 'COMPOSITE_PRINCIPAL') {
    return v as ShippingTaxTreatment;
  }
  return 'COMPOSITE_PRINCIPAL';
}

export async function updateCompanyGstSettings(input: Record<string, any>, adminIdentifier?: string) {
  const existing = await getCompanyGstSettings();

  let validatedGstin: string | null = existing.gstin ?? null;
  if (input.gstin !== undefined) {
    const gCheck = validateGstin(input.gstin, { allowEmpty: true });
    if (!gCheck.valid) {
      throw new Error(gCheck.error || 'Invalid company GSTIN.');
    }
    validatedGstin = gCheck.normalized || null;
  }

  // Compatibility rule: infer REGULAR if gstin provided without registrationType; UNREGISTERED if blank
  let registrationType: SupplierRegistrationType;
  if (input.registrationType !== undefined && String(input.registrationType).trim()) {
    const rawReg = String(input.registrationType).trim().toUpperCase();
    if (!['REGULAR', 'COMPOSITION', 'UNREGISTERED', 'SEZ'].includes(rawReg)) {
      throw new Error('Invalid supplier registration type. Use REGULAR, COMPOSITION, SEZ, or UNREGISTERED.');
    }
    registrationType = validatedGstin ? (rawReg as SupplierRegistrationType) : 'UNREGISTERED';
  } else if (input.gstin !== undefined) {
    registrationType = validatedGstin ? 'REGULAR' : 'UNREGISTERED';
  } else {
    registrationType = resolveSupplierRegistrationType({
      gstin: validatedGstin,
      registrationType: existing.registrationType
    });
  }

  if (registrationType !== 'UNREGISTERED' && !validatedGstin) {
    throw new Error(`A valid 15-character GSTIN is required for registration type "${registrationType}".`);
  }

  const nextState = formatIndianStateDisplay(input.state ?? existing.state ?? 'Telangana');
  const derivedStateCode =
    (validatedGstin ? validatedGstin.slice(0, 2) : null) ||
    (input.stateCode ? String(input.stateCode).trim().padStart(2, '0').slice(0, 2) : null) ||
    getGstStateCode(nextState) ||
    '36';

  const timingRaw = String(input.invoiceIssuanceTiming ?? existing.invoiceIssuanceTiming ?? 'ON_PAYMENT').toUpperCase();
  const invoiceIssuanceTiming: InvoiceIssuanceTiming =
    timingRaw === 'ON_DISPATCH' || timingRaw === 'MANUAL_ADMIN' ? timingRaw : 'ON_PAYMENT';

  const gstModeRaw = String(input.defaultGstMode ?? existing.defaultGstMode ?? 'EXCLUSIVE').toUpperCase();
  const defaultGstMode: GstPricingMode = gstModeRaw === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE';

  const delModeRaw = String(input.defaultDeliveryPricingMode ?? existing.defaultDeliveryPricingMode ?? 'EXCLUSIVE').toUpperCase();
  const defaultDeliveryPricingMode: GstPricingMode = delModeRaw === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE';

  const cleanStr = (v: any, fallback: string | null = null): string | null => {
    if (v === undefined) return fallback;
    const t = String(v ?? '').trim();
    return t ? t : null;
  };

  const payload = {
    key: 'default',
    legalName: String(input.legalName ?? existing.legalName ?? 'NEXRA 3D').trim() || 'NEXRA 3D',
    tradeName: cleanStr(input.tradeName, existing.tradeName ?? 'NEXRA 3D'),
    registrationType,
    gstin: validatedGstin,
    pan:
      input.pan !== undefined
        ? cleanStr(input.pan, null)?.toUpperCase() || null
        : validatedGstin
        ? validatedGstin.slice(2, 12)
        : existing.pan ?? null,
    state: nextState,
    stateCode: derivedStateCode,
    addressLine1:
      String(input.addressLine1 ?? existing.addressLine1 ?? '').trim() || DEFAULT_COMPANY_SETTINGS.addressLine1,
    addressLine2: cleanStr(input.addressLine2, existing.addressLine2 ?? null),
    city: String(input.city ?? existing.city ?? 'Hyderabad').trim() || 'Hyderabad',
    pincode: String(input.pincode ?? existing.pincode ?? '500090').trim() || '500090',
    country: String(input.country ?? existing.country ?? 'India').trim() || 'India',
    phone: cleanStr(input.phone, existing.phone ?? null),
    email: cleanStr(input.email, existing.email ?? null),
    website: cleanStr(input.website, existing.website ?? 'https://nexra3d.in'),
    bankName: cleanStr(input.bankName, existing.bankName ?? null),
    bankAccountNumber: cleanStr(input.bankAccountNumber, existing.bankAccountNumber ?? null),
    bankIfsc: cleanStr(input.bankIfsc, existing.bankIfsc ?? null)?.toUpperCase() || null,
    bankBranch: cleanStr(input.bankBranch, existing.bankBranch ?? null),
    upiId: cleanStr(input.upiId, existing.upiId ?? null),
    invoicePrefix: sanitizeDocumentPrefix(input.invoicePrefix ?? existing.invoicePrefix, 'N3D', 6),
    creditNotePrefix: sanitizeDocumentPrefix(input.creditNotePrefix ?? existing.creditNotePrefix, 'CN', 6),
    invoiceStartSequence: Math.max(1, Math.floor(Number(input.invoiceStartSequence ?? existing.invoiceStartSequence ?? 1) || 1)),
    creditNoteStartSequence: Math.max(1, Math.floor(Number(input.creditNoteStartSequence ?? existing.creditNoteStartSequence ?? 1) || 1)),
    invoiceIssuanceTiming,
    defaultDeliverySacCode: cleanStr(input.defaultDeliverySacCode, existing.defaultDeliverySacCode ?? null),
    defaultDeliveryGstRate: Math.max(0, Math.min(28, Number(input.defaultDeliveryGstRate ?? existing.defaultDeliveryGstRate ?? 18))),
    defaultDeliveryPricingMode,
    shippingTaxTreatment: normalizeShippingTaxTreatment(input.shippingTaxTreatment ?? existing.shippingTaxTreatment),
    defaultGstMode,
    strictHsnEnforcement: Boolean(input.strictHsnEnforcement ?? existing.strictHsnEnforcement ?? false),
    aggregateAnnualTurnoverInr: Math.max(0, Number(input.aggregateAnnualTurnoverInr ?? existing.aggregateAnnualTurnoverInr ?? 0) || 0),
    eInvoiceApplicable: Boolean(input.eInvoiceApplicable ?? existing.eInvoiceApplicable ?? false),
    eInvoiceThresholdInr: Math.max(0, Number(input.eInvoiceThresholdInr ?? existing.eInvoiceThresholdInr ?? 50000000) || 50000000),
    eWayBillThresholdInr: Math.max(0, Number(input.eWayBillThresholdInr ?? existing.eWayBillThresholdInr ?? 50000) || 50000),
    eInvoiceProviderStatus: String(input.eInvoiceProviderStatus ?? existing.eInvoiceProviderStatus ?? 'NOT_CONFIGURED').toUpperCase(),
    termsAndConditions: cleanStr(input.termsAndConditions, existing.termsAndConditions ?? null),
    declarationText: cleanStr(input.declarationText, existing.declarationText ?? null),
    authorizedSignatoryName: cleanStr(input.authorizedSignatoryName, existing.authorizedSignatoryName ?? null),
    signatoryDesignation: cleanStr(input.signatoryDesignation, existing.signatoryDesignation ?? null),
    logoUrl: cleanStr(input.logoUrl, existing.logoUrl ?? DEFAULT_COMPANY_SETTINGS.logoUrl),
    updatedBy: adminIdentifier || null
  };

  const saved = await (prisma as any).companyGstSettings.upsert({
    where: { key: 'default' },
    create: { id: 'default', ...payload },
    update: payload
  });

  if (
    input.defaultInvoiceNotes !== undefined ||
    input.signatureImageUrl !== undefined ||
    input.companyBannerTitle !== undefined ||
    input.signatoryCompanyLine !== undefined ||
    input.signatoryBrandLine !== undefined
  ) {
    await updateInvoiceTemplateConfig(
      {
        defaultInvoiceNotes: input.defaultInvoiceNotes,
        signatureImageUrl: input.signatureImageUrl,
        companyBannerTitle: input.companyBannerTitle,
        signatoryCompanyLine: input.signatoryCompanyLine,
        signatoryBrandLine: input.signatoryBrandLine
      },
      adminIdentifier
    );
  }

  const tpl = await getInvoiceTemplateConfig();

  await recordInvoiceAuditLog({
    entityType: 'GST_SETTINGS',
    entityId: 'default',
    action: 'UPDATED',
    actorEmail: adminIdentifier || null,
    beforeJson: {
      registrationType: existing.registrationType,
      gstin: existing.gstin,
      shippingTaxTreatment: existing.shippingTaxTreatment,
      strictHsnEnforcement: existing.strictHsnEnforcement
    },
    afterJson: {
      registrationType: saved.registrationType,
      gstin: saved.gstin,
      shippingTaxTreatment: saved.shippingTaxTreatment,
      strictHsnEnforcement: saved.strictHsnEnforcement
    }
  });

  return {
    ...saved,
    defaultInvoiceNotes: tpl.defaultInvoiceNotes,
    signatureImageUrl: tpl.signatureImageUrl,
    companyBannerTitle: tpl.companyBannerTitle,
    signatoryCompanyLine: tpl.signatoryCompanyLine,
    signatoryBrandLine: tpl.signatoryBrandLine
  };
}

/**
 * Atomic, DB-backed sequential numbering keyed by (docType, financialYear).
 * Guarantees CGST Rule 46(b) compliance (<= 16 characters, [A-Z0-9/-]) and separate series per docType.
 */
export async function allocateNextDocumentNumber(
  docType: SequenceDocType,
  prefix: string,
  startSequence = 1,
  issueDate: Date = new Date()
): Promise<{ documentNumber: string; sequenceNumber: number; financialYear: string }> {
  const defaultFallback =
    docType === 'CREDIT_NOTE'
      ? 'CN'
      : docType === 'BILL_OF_SUPPLY'
      ? 'BS'
      : docType === 'COMMERCIAL_INVOICE'
      ? 'CM'
      : docType === 'PAYMENT_RECEIPT'
      ? 'RCP'
      : 'N3D';
  const cleanPrefix = sanitizeDocumentPrefix(prefix, defaultFallback, 6);
  const { financialYear } = formatCompliantDocumentNumber(cleanPrefix, issueDate, 1, defaultFallback);
  const minStart = Math.max(1, Math.floor(Number(startSequence) || 1));

  let seq: any = null;
  for (let attempt = 0; attempt < 8; attempt++) {
    try {
      seq = await (prisma as any).invoiceSequence.update({
        where: {
          docType_financialYear: { docType, financialYear }
        },
        data: {
          prefix: cleanPrefix,
          lastNumber: { increment: 1 }
        }
      });
      break;
    } catch (updateErr: any) {
      const isMissing = updateErr?.code === 'P2025' || /not found/i.test(String(updateErr?.message || ''));
      if (!isMissing && attempt === 0) {
        const existing = await (prisma as any).invoiceSequence
          .findUnique({ where: { docType_financialYear: { docType, financialYear } } })
          .catch(() => null);
        if (existing) throw updateErr;
      }
      try {
        seq = await (prisma as any).invoiceSequence.create({
          data: {
            docType,
            financialYear,
            prefix: cleanPrefix,
            lastNumber: minStart
          }
        });
        break;
      } catch (createErr: any) {
        if (createErr?.code === 'P2002') {
          continue;
        }
        throw createErr;
      }
    }
  }

  if (!seq) {
    throw new Error(`Unable to allocate sequential number for ${docType} (${financialYear}).`);
  }

  const sequenceNumber = Number(seq?.lastNumber || minStart);
  const formatted = formatCompliantDocumentNumber(cleanPrefix, issueDate, sequenceNumber, defaultFallback);
  const check = validateInvoiceNumberFormat(formatted.documentNumber);
  if (!check.valid) {
    throw new Error(check.error || 'Generated document number violates CGST Rule 46(b).');
  }
  return { documentNumber: formatted.documentNumber, sequenceNumber, financialYear: formatted.financialYear };
}

export function buildHsnSummary(items: PdfLineItem[], isIntraState: boolean): PdfHsnSummaryRow[] {
  const map = new Map<
    string,
    {
      hsnSacCode: string;
      gstRate: number;
      taxablePaise: number;
      cgstPaise: number;
      sgstPaise: number;
      igstPaise: number;
      cessPaise: number;
      totalTaxPaise: number;
    }
  >();

  for (const item of items) {
    const code = String(item.hsnSacCode || 'UNASSIGNED').trim() || 'UNASSIGNED';
    const rate = Number(item.gstRate || 0);
    const key = `${code}__${rate.toFixed(2)}`;
    const entry = map.get(key) || {
      hsnSacCode: code,
      gstRate: rate,
      taxablePaise: 0,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: 0,
      cessPaise: 0,
      totalTaxPaise: 0
    };
    entry.taxablePaise += rupeesToPaise(item.taxableAmount);
    entry.cgstPaise += rupeesToPaise(item.cgstAmount);
    entry.sgstPaise += rupeesToPaise(item.sgstAmount);
    entry.igstPaise += rupeesToPaise(item.igstAmount);
    entry.cessPaise += rupeesToPaise(item.cessAmount || 0);
    entry.totalTaxPaise += rupeesToPaise(item.totalGstAmount);
    map.set(key, entry);
  }

  return Array.from(map.values()).map((e) => ({
    hsnSacCode: e.hsnSacCode,
    gstRate: e.gstRate,
    taxableAmount: paiseToRupees(e.taxablePaise),
    cgstRate: isIntraState ? e.gstRate / 2 : 0,
    cgstAmount: paiseToRupees(e.cgstPaise),
    sgstRate: isIntraState ? e.gstRate / 2 : 0,
    sgstAmount: paiseToRupees(e.sgstPaise),
    igstRate: isIntraState ? 0 : e.gstRate,
    igstAmount: paiseToRupees(e.igstPaise),
    cessAmount: paiseToRupees(e.cessPaise),
    totalTaxAmount: paiseToRupees(e.totalTaxPaise)
  }));
}

/**
 * Cryptographic Guest Invoice Access Tokens
 * - 32-byte random token (256-bit entropy)
 * - ONLY SHA-256 hash stored in DB (raw token never persisted)
 * - Scoped to a single invoiceId with controlled expiry and instant revocation
 */
export function hashGuestInvoiceToken(rawToken: string): string {
  return crypto.createHash('sha256').update(String(rawToken || '').trim()).digest('hex');
}

export async function issueGuestInvoiceToken(
  invoiceId: string,
  options: { ttlDays?: number; label?: string; createdBy?: string } = {}
): Promise<{ rawToken: string; expiresAt: Date; tokenRecord: any }> {
  const defaultTtlDays = Math.max(1, Math.min(90, Number(process.env.INVOICE_GUEST_TOKEN_TTL_DAYS || 30) || 30));
  const ttlDays = Math.max(1, Math.min(90, Number(options.ttlDays ?? defaultTtlDays) || defaultTtlDays));
  const rawToken = crypto.randomBytes(32).toString('base64url');
  const tokenHash = hashGuestInvoiceToken(rawToken);
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);

  const tokenRecord = await (prisma as any).invoiceAccessToken.create({
    data: {
      invoiceId,
      tokenHash,
      label: options.label || 'CUSTOMER_LINK',
      expiresAt,
      createdBy: options.createdBy || null
    }
  });

  await recordInvoiceAuditLog({
    entityType: 'INVOICE',
    entityId: invoiceId,
    action: 'GUEST_TOKEN_ISSUED',
    actorEmail: options.createdBy || null,
    metadata: { tokenId: tokenRecord.id, expiresAt: expiresAt.toISOString(), label: tokenRecord.label }
  });

  return { rawToken, expiresAt, tokenRecord };
}

export function buildGuestInvoiceDownloadUrl(rawToken: string, publicOrigin?: string): string {
  const cleanOrigin = (
    publicOrigin ||
    process.env.APP_URL ||
    process.env.FRONTEND_URL ||
    'https://nexra3d.in'
  )
    .trim()
    .replace(/\/$/, '');
  return `${cleanOrigin}/api/guest/invoices/${encodeURIComponent(rawToken)}/pdf`;
}

export async function verifyGuestInvoiceToken(rawToken: string): Promise<{
  valid: boolean;
  reason?: string;
  invoice?: any;
  tokenRecord?: any;
}> {
  const clean = String(rawToken || '').trim();
  if (!clean || clean.length < 24 || clean.length > 128) {
    return { valid: false, reason: 'Invalid invoice access link.' };
  }
  const tokenHash = hashGuestInvoiceToken(clean);
  const record = await (prisma as any).invoiceAccessToken.findUnique({
    where: { tokenHash },
    include: {
      invoice: {
        include: { items: true, creditNotes: true }
      }
    }
  });
  if (!record || !record.invoice) {
    return { valid: false, reason: 'Invoice access link not found or expired.' };
  }
  if (record.revokedAt) {
    return { valid: false, reason: 'This invoice access link has been revoked.' };
  }
  if (new Date(record.expiresAt).getTime() <= Date.now()) {
    return { valid: false, reason: 'This invoice access link has expired.' };
  }

  // Timing-safe secondary hash equality check
  const storedBuf = Buffer.from(String(record.tokenHash), 'hex');
  const computedBuf = Buffer.from(tokenHash, 'hex');
  if (storedBuf.length !== computedBuf.length || !crypto.timingSafeEqual(storedBuf, computedBuf)) {
    return { valid: false, reason: 'Invalid invoice access link.' };
  }

  await (prisma as any).invoiceAccessToken
    .update({
      where: { id: record.id },
      data: {
        accessCount: { increment: 1 },
        lastAccessedAt: new Date()
      }
    })
    .catch(() => {});

  return { valid: true, invoice: record.invoice, tokenRecord: record };
}

export async function revokeInvoiceGuestTokens(invoiceId: string, actorEmail?: string, reason?: string) {
  const now = new Date();
  const res = await (prisma as any).invoiceAccessToken.updateMany({
    where: { invoiceId, revokedAt: null },
    data: { revokedAt: now, revokedBy: actorEmail || 'ADMIN' }
  });
  await recordInvoiceAuditLog({
    entityType: 'INVOICE',
    entityId: invoiceId,
    action: 'GUEST_TOKENS_REVOKED',
    actorEmail: actorEmail || null,
    reason: reason || 'Admin revoked guest invoice access tokens',
    metadata: { revokedCount: res?.count ?? 0 }
  });
  return { revokedCount: res?.count ?? 0 };
}

export async function getInvoicePdfBuffer(invoice: any): Promise<Buffer> {
  const loaded = await loadPrivateInvoicePdf(invoice);
  if (loaded) return loaded;

  // Regenerate deterministically from immutable invoice snapshots if binary was cleared/unavailable
  const pdfDoc = await generateGstDocumentPdf(mapInvoiceRecordToPdfData(invoice));
  const stored = await storePrivateInvoicePdf({
    subdir: 'invoices',
    documentNumber: invoice.invoiceNumber,
    buffer: pdfDoc.buffer,
    sha256: pdfDoc.sha256
  });
  await (prisma as any).invoice
    .update({
      where: { id: invoice.id },
      data: {
        pdfStorageProvider: stored.provider,
        pdfStorageBucket: stored.bucket,
        pdfStoragePath: stored.storagePath,
        pdfBase64: stored.storeDbBase64 ? pdfDoc.buffer.toString('base64') : null,
        pdfSha256: pdfDoc.sha256,
        pdfSizeBytes: pdfDoc.sizeBytes
      }
    })
    .catch(() => {});
  return pdfDoc.buffer;
}

export async function getCreditNotePdfBuffer(creditNote: any, invoice?: any): Promise<Buffer> {
  const loaded = await loadPrivateInvoicePdf(creditNote);
  if (loaded) return loaded;

  const parentInvoice = invoice || (await (prisma as any).invoice.findUnique({ where: { id: creditNote.invoiceId } }));
  const pdfDoc = await generateGstDocumentPdf(mapCreditNoteRecordToPdfData(creditNote, parentInvoice));
  const stored = await storePrivateInvoicePdf({
    subdir: 'credit-notes',
    documentNumber: creditNote.creditNoteNumber,
    buffer: pdfDoc.buffer,
    sha256: pdfDoc.sha256
  });
  await (prisma as any).creditNote
    .update({
      where: { id: creditNote.id },
      data: {
        pdfStorageProvider: stored.provider,
        pdfStorageBucket: stored.bucket,
        pdfStoragePath: stored.storagePath,
        pdfBase64: stored.storeDbBase64 ? pdfDoc.buffer.toString('base64') : null,
        pdfSha256: pdfDoc.sha256,
        pdfSizeBytes: pdfDoc.sizeBytes
      }
    })
    .catch(() => {});
  return pdfDoc.buffer;
}

function buildSupplierSnapshot(settings: any): PdfSupplierInfo {
  return {
    legalName: settings.legalName || 'NEXRA 3D',
    tradeName: settings.tradeName || settings.legalName || 'NEXRA 3D',
    registrationType: resolveSupplierRegistrationType(settings),
    gstin: settings.gstin || null,
    pan: settings.pan || null,
    state: settings.state || 'Telangana',
    stateCode: settings.stateCode || getGstStateCode(settings.state) || '36',
    addressLine1: settings.addressLine1 || DEFAULT_COMPANY_SETTINGS.addressLine1,
    addressLine2: settings.addressLine2 || null,
    city: settings.city || 'Hyderabad',
    pincode: settings.pincode || '500090',
    country: settings.country || 'India',
    phone: settings.phone || null,
    email: settings.email || null,
    website: settings.website || 'https://nexra3d.in',
    bankName: settings.bankName || null,
    bankAccountNumber: settings.bankAccountNumber || null,
    bankIfsc: settings.bankIfsc || null,
    bankBranch: settings.bankBranch || null,
    upiId: settings.upiId || null,
    termsAndConditions: settings.termsAndConditions || null,
    declarationText: settings.declarationText || null,
    authorizedSignatoryName: settings.authorizedSignatoryName || null,
    signatoryDesignation: settings.signatoryDesignation || null,
    signatureImageUrl: settings.signatureImageUrl || null,
    companyBannerTitle: settings.companyBannerTitle || null,
    signatoryCompanyLine: settings.signatoryCompanyLine || null,
    signatoryBrandLine: settings.signatoryBrandLine || null,
    templateVersion: CURRENT_INVOICE_TEMPLATE_VERSION
  };
}

function mapInvoiceRecordToPdfData(invoice: any): GstPdfDocumentData {
  const items: PdfLineItem[] = (Array.isArray(invoice.items) ? invoice.items : []).map((it: any) => ({
    name: String(it.name || 'Item'),
    description: it.description || null,
    hsnSacCode: it.hsnSacCode || null,
    quantity: Number(it.quantity || 1),
    unit: it.unit || 'NOS',
    unitPrice: Number(it.unitPrice || 0),
    grossAmount: Number(it.grossAmount || 0),
    discountAmount: Number(it.discountAmount || 0),
    taxableAmount: Number(it.taxableAmount || 0),
    gstRate: Number(it.gstRate || 0),
    cgstRate: Number(it.cgstRate || 0),
    cgstAmount: Number(it.cgstAmount || 0),
    sgstRate: Number(it.sgstRate || 0),
    sgstAmount: Number(it.sgstAmount || 0),
    igstRate: Number(it.igstRate || 0),
    igstAmount: Number(it.igstAmount || 0),
    cessRate: Number(it.cessRate || 0),
    cessAmount: Number(it.cessAmount || 0),
    totalGstAmount: Number(it.totalGstAmount || 0),
    lineTotal: Number(it.lineTotal || 0),
    isShipping: Boolean(it.isShipping)
  }));

  const validKinds: PdfDocumentKind[] = [
    'TAX_INVOICE',
    'BILL_OF_SUPPLY',
    'COMMERCIAL_INVOICE',
    'INVOICE_CUM_BILL_OF_SUPPLY'
  ];
  const documentKind: PdfDocumentKind = validKinds.includes(invoice.invoiceType)
    ? invoice.invoiceType
    : 'TAX_INVOICE';

  return {
    documentKind,
    documentNumber: invoice.invoiceNumber,
    financialYear: invoice.financialYear,
    issueDate: invoice.issueDate,
    referenceOrderNumber: invoice.orderId || invoice.customOrderId || null,
    paymentReference: invoice.paymentReference || null,
    paymentMethod: invoice.paymentMethod || null,
    paymentVerificationSource: invoice.paymentVerificationSource || 'CASHFREE_VERIFIED',
    paymentDate: invoice.paymentDate || null,
    paymentStatus: invoice.paymentDate ? 'PAID' : 'UNPAID',
    supplyType: invoice.supplyType === 'B2B' ? 'B2B' : 'B2C',
    reverseCharge: Boolean(invoice.reverseCharge),
    placeOfSupplyState: invoice.placeOfSupplyState || 'Telangana',
    placeOfSupplyCode: invoice.placeOfSupplyCode || getGstStateCode(invoice.placeOfSupplyState),
    placeOfSupplyRule: invoice.placeOfSupplyRule || null,
    shippingTaxTreatment: invoice.shippingTaxTreatment || null,
    eInvoiceStatus: invoice.eInvoiceStatus || 'NOT_APPLICABLE',
    isIntraState: Boolean(invoice.isIntraState),
    gstMode: invoice.gstMode || 'EXCLUSIVE',
    supplier: invoice.supplierSnapshot || buildSupplierSnapshot(DEFAULT_COMPANY_SETTINGS),
    customer: invoice.customerSnapshot || { name: 'Customer', billingType: 'B2C' },
    items,
    hsnSummary: Array.isArray(invoice.hsnSummary) ? invoice.hsnSummary : [],
    subtotalAmount: Number(invoice.subtotalAmount || 0),
    discountAmount: Number(invoice.discountAmount || 0),
    deliveryCharges: Number(invoice.deliveryCharges || 0),
    deliverySacCode: invoice.deliverySacCode || null,
    deliveryGstRate: Number(invoice.deliveryGstRate || 0),
    deliveryGstAmount: Number(invoice.deliveryGstAmount || 0),
    taxableAmount: Number(invoice.taxableAmount || 0),
    cgstAmount: Number(invoice.cgstAmount || 0),
    sgstAmount: Number(invoice.sgstAmount || 0),
    igstAmount: Number(invoice.igstAmount || 0),
    cessAmount: Number(invoice.cessAmount || 0),
    totalGstAmount: Number(invoice.totalGstAmount || 0),
    roundOffAmount: Number(invoice.roundOffAmount || 0),
    totalAmount: Number(invoice.totalAmount || 0),
    amountInWords: invoice.amountInWords || numberToIndianCurrencyWords(Number(invoice.totalAmount || 0)),
    notes: invoice.notes || 'Thanks for your business.'
  };
}

function mapCreditNoteRecordToPdfData(creditNote: any, invoice: any): GstPdfDocumentData {
  const items: PdfLineItem[] = Array.isArray(creditNote.itemsJson) ? creditNote.itemsJson : [];
  const isCommercial =
    creditNote.creditNoteType === 'COMMERCIAL_CREDIT_NOTE' || creditNote.reversesGst === false;
  return {
    documentKind: isCommercial ? 'COMMERCIAL_CREDIT_NOTE' : 'CREDIT_NOTE',
    documentNumber: creditNote.creditNoteNumber,
    financialYear: creditNote.financialYear,
    issueDate: creditNote.issueDate,
    originalInvoiceNumber: invoice?.invoiceNumber || null,
    originalInvoiceDate: invoice?.issueDate || null,
    creditNoteReason: creditNote.reason,
    creditNoteReasonDetails: creditNote.reasonDetails || null,
    refundReference: creditNote.refundReference || null,
    referenceOrderNumber: creditNote.orderId || creditNote.customOrderId || null,
    paymentReference: creditNote.refundReference || invoice?.paymentReference || null,
    paymentMethod: invoice?.paymentMethod || 'CASHFREE',
    paymentVerificationSource: invoice?.paymentVerificationSource || null,
    supplyType: invoice?.supplyType === 'B2B' ? 'B2B' : 'B2C',
    reverseCharge: false,
    placeOfSupplyState: creditNote.placeOfSupplyState || invoice?.placeOfSupplyState || 'Telangana',
    placeOfSupplyCode: invoice?.placeOfSupplyCode || getGstStateCode(creditNote.placeOfSupplyState),
    isIntraState: Boolean(creditNote.isIntraState),
    gstMode: invoice?.gstMode || 'EXCLUSIVE',
    supplier: creditNote.supplierSnapshot || invoice?.supplierSnapshot || buildSupplierSnapshot(DEFAULT_COMPANY_SETTINGS),
    customer: creditNote.customerSnapshot || invoice?.customerSnapshot || { name: 'Customer', billingType: 'B2C' },
    items,
    hsnSummary: Array.isArray(creditNote.hsnSummary) ? creditNote.hsnSummary : [],
    subtotalAmount: Number(creditNote.taxableAmount || 0),
    discountAmount: 0,
    deliveryCharges: 0,
    taxableAmount: Number(creditNote.taxableAmount || 0),
    cgstAmount: Number(creditNote.cgstAmount || 0),
    sgstAmount: Number(creditNote.sgstAmount || 0),
    igstAmount: Number(creditNote.igstAmount || 0),
    cessAmount: Number(creditNote.cessAmount || 0),
    totalGstAmount: Number(creditNote.totalGstAmount || 0),
    roundOffAmount: 0,
    totalAmount: Number(creditNote.totalAmount || 0),
    amountInWords: creditNote.amountInWords || numberToIndianCurrencyWords(Number(creditNote.totalAmount || 0))
  };
}

export function sanitizeInvoiceForClient(invoice: any) {
  if (!invoice) return null;
  const { pdfBase64, pdfStoragePath, pdfStorageBucket, ...rest } = invoice;
  return {
    ...rest,
    hasPdf: Boolean(pdfBase64 || pdfStoragePath),
    subtotalAmount: Number(invoice.subtotalAmount || 0),
    discountAmount: Number(invoice.discountAmount || 0),
    deliveryCharges: Number(invoice.deliveryCharges || 0),
    deliveryGstRate: Number(invoice.deliveryGstRate || 0),
    deliveryGstAmount: Number(invoice.deliveryGstAmount || 0),
    taxableAmount: Number(invoice.taxableAmount || 0),
    cgstAmount: Number(invoice.cgstAmount || 0),
    sgstAmount: Number(invoice.sgstAmount || 0),
    igstAmount: Number(invoice.igstAmount || 0),
    cessAmount: Number(invoice.cessAmount || 0),
    totalGstAmount: Number(invoice.totalGstAmount || 0),
    roundOffAmount: Number(invoice.roundOffAmount || 0),
    totalAmount: Number(invoice.totalAmount || 0),
    items: Array.isArray(invoice.items)
      ? invoice.items.map((it: any) => ({
          ...it,
          unitPrice: Number(it.unitPrice || 0),
          grossAmount: Number(it.grossAmount || 0),
          discountAmount: Number(it.discountAmount || 0),
          taxableAmount: Number(it.taxableAmount || 0),
          gstRate: Number(it.gstRate || 0),
          cgstRate: Number(it.cgstRate || 0),
          cgstAmount: Number(it.cgstAmount || 0),
          sgstRate: Number(it.sgstRate || 0),
          sgstAmount: Number(it.sgstAmount || 0),
          igstRate: Number(it.igstRate || 0),
          igstAmount: Number(it.igstAmount || 0),
          totalGstAmount: Number(it.totalGstAmount || 0),
          lineTotal: Number(it.lineTotal || 0),
          creditedQuantity: Number(it.creditedQuantity || 0),
          creditedAmount: Number(it.creditedAmount || 0),
          isShipping: Boolean(it.isShipping)
        }))
      : undefined,
    creditNotes: Array.isArray(invoice.creditNotes)
      ? invoice.creditNotes.map(sanitizeCreditNoteForClient)
      : undefined
  };
}

export function sanitizeCreditNoteForClient(cn: any) {
  if (!cn) return null;
  const { pdfBase64, pdfStoragePath, pdfStorageBucket, ...rest } = cn;
  return {
    ...rest,
    hasPdf: Boolean(pdfBase64 || pdfStoragePath),
    reversesGst: cn.reversesGst !== false,
    creditNoteType: cn.creditNoteType || (cn.reversesGst === false ? 'COMMERCIAL_CREDIT_NOTE' : 'GST_CREDIT_NOTE'),
    taxableAmount: Number(cn.taxableAmount || 0),
    cgstAmount: Number(cn.cgstAmount || 0),
    sgstAmount: Number(cn.sgstAmount || 0),
    igstAmount: Number(cn.igstAmount || 0),
    cessAmount: Number(cn.cessAmount || 0),
    totalGstAmount: Number(cn.totalGstAmount || 0),
    totalAmount: Number(cn.totalAmount || 0)
  };
}

function formatAddressString(addr: any): string {
  if (!addr || typeof addr !== 'object') return '';
  return [
    addr.addressLine1 || addr.streetAddress,
    addr.addressLine2 || addr.apartment,
    addr.landmark ? `Landmark: ${addr.landmark}` : null,
    [addr.city, addr.state, addr.postalCode || addr.pincode].filter(Boolean).join(', ')
  ]
    .filter(Boolean)
    .join(', ');
}

function enforceStrictHsnIfConfigured(
  settings: any,
  documentType: string,
  items: PdfLineItem[]
) {
  if (!settings.strictHsnEnforcement) return;
  if (documentType !== 'TAX_INVOICE' && documentType !== 'INVOICE_CUM_BILL_OF_SUPPLY') return;
  const missing = items.filter((it) => !it.isShipping && !String(it.hsnSacCode || '').trim());
  if (missing.length > 0) {
    throw new Error(
      `Strict HSN enforcement is enabled: missing HSN/SAC code on ${missing.map((m) => m.name).slice(0, 3).join(', ')}. Assign HSN/SAC codes before issuing a GST Tax Invoice.`
    );
  }
}

export async function generateInvoiceForOrder(
  orderId: string,
  options: {
    trigger?: 'PAYMENT_VERIFIED' | 'ORDER_DISPATCHED' | 'ADMIN_MANUAL';
    forceBypassTiming?: boolean;
    sendNotifications?: boolean;
    resumeNotifications?: boolean;
    publicOrigin?: string;
    paymentReference?: string;
  } = {}
): Promise<{ invoice: any | null; created: boolean; skippedReason?: string }> {
  const existing = await (prisma as any).invoice
    .findUnique({
      where: { orderId },
      include: { items: true, creditNotes: true }
    })
    .catch(() => null);
  if (existing) {
    if (options.resumeNotifications && options.sendNotifications !== false) {
      const pdfBuf = await getInvoicePdfBuffer(existing);
      const updated = await dispatchInvoiceNotifications(existing, pdfBuf, options.publicOrigin);
      return { invoice: updated, created: false };
    }
    return { invoice: existing, created: false };
  }

  const settings = await getCompanyGstSettings();
  const timing: InvoiceIssuanceTiming = (settings.invoiceIssuanceTiming as InvoiceIssuanceTiming) || 'ON_PAYMENT';

  if (!options.forceBypassTiming) {
    if (options.trigger === 'PAYMENT_VERIFIED' && timing !== 'ON_PAYMENT') {
      return { invoice: null, created: false, skippedReason: `Invoice issuance timing is configured as ${timing}.` };
    }
    if (options.trigger === 'ORDER_DISPATCHED' && timing !== 'ON_DISPATCH') {
      return { invoice: null, created: false, skippedReason: `Invoice issuance timing is configured as ${timing}.` };
    }
  }

  const order = await prisma.order.findUnique({
    where: { id: orderId },
    include: { items: { include: { product: true } }, user: true, payment: true }
  });
  if (!order) {
    throw new Error(`Order '${orderId}' not found.`);
  }
  if (order.paymentStatus !== 'PAID' && options.trigger !== 'ADMIN_MANUAL' && options.trigger !== 'ORDER_DISPATCHED') {
    return { invoice: null, created: false, skippedReason: 'Invoice requires verified payment before issuance.' };
  }

  const regType = resolveSupplierRegistrationType(settings);
  const canCollectGst = regType === 'REGULAR' || regType === 'SEZ';

  const shipAddr: any = order.shippingAddress || {};
  const billAddr: any = order.billingAddress || shipAddr;
  const rawGstin = String((order as any).customerGstin || billAddr?.gstin || order.user?.gst || '').trim();
  const gstinCheck = validateGstin(rawGstin, { allowEmpty: true });
  const isB2B =
    String((order as any).customerBillingType || '').toUpperCase() === 'B2B' ||
    Boolean(rawGstin && gstinCheck.valid);

  const deliveryMethod = (order as any).deliveryMethod === 'STORE_PICKUP' ? 'STORE_PICKUP' : 'HOME_DELIVERY';
  const supplierState = formatIndianStateDisplay(settings.state || (order as any).supplierState || 'Telangana');
  const posResolved = resolvePlaceOfSupplyRule({
    deliveryMethod,
    supplierState,
    shippingState: shipAddr?.state || null,
    billingState: (order as any).billingState || billAddr?.state || null,
    isB2B
  });
  const placeOfSupplyState = formatIndianStateDisplay((order as any).placeOfSupplyState || posResolved.state, supplierState);
  const placeOfSupplyRule = (order as any).placeOfSupplyRule || posResolved.rule;
  const shippingTaxTreatment = normalizeShippingTaxTreatment(
    (order as any).shippingTaxTreatment || settings.shippingTaxTreatment
  );

  const gstMode: GstPricingMode =
    String((order as any).gstMode || settings.defaultGstMode || 'EXCLUSIVE').toUpperCase() === 'INCLUSIVE'
      ? 'INCLUSIVE'
      : 'EXCLUSIVE';

  const orderItems = Array.isArray(order.items) ? order.items : [];
  const gstCalc = calculateGstBreakdown({
    items: orderItems.map((it: any) => ({
      id: it.id,
      name: it.productTitle || it.product?.name || 'Item',
      quantity: Number(it.quantity || 1),
      unitPrice: Number(it.price || 0),
      gstRate: Number(it.gstRate ?? it.product?.taxPercentage ?? 0),
      pricingMode: (it.product?.gstMode === 'INCLUSIVE' || it.product?.gstMode === 'EXCLUSIVE'
        ? it.product.gstMode
        : gstMode) as GstPricingMode
    })),
    discountAmount: Number(order.discountAmount || 0),
    deliveryMethod,
    deliveryCharges: Number(order.shippingFee || 0),
    deliveryChargesPricingMode: settings.defaultDeliveryPricingMode || 'EXCLUSIVE',
    deliveryGstRate: shippingTaxTreatment === 'INDEPENDENT_SAC' ? Number(settings.defaultDeliveryGstRate ?? 18) : undefined,
    shippingTaxTreatment,
    supplierState,
    destinationState: placeOfSupplyState,
    defaultPricingMode: gstMode,
    supplierRegistered: canCollectGst
  });

  const pdfItems: PdfLineItem[] = orderItems.map((it: any, idx: number) => {
    const calc = gstCalc.items[idx];
    const hsnCode = String(it.hsnSacCode || it.product?.hsnSacCode || '').trim() || null;
    const isIntra = gstCalc.isIntraState;
    const rate = calc?.gstRate ?? 0;
    return {
      name: String(it.productTitle || it.product?.name || 'Item'),
      description: [it.selectedColour, it.selectedWattage].filter(Boolean).join(' • ') || null,
      hsnSacCode: hsnCode,
      quantity: calc?.quantity ?? Number(it.quantity || 1),
      unit: 'NOS',
      unitPrice: calc?.unitPrice ?? Number(it.price || 0),
      grossAmount: calc?.lineGrossAmount ?? 0,
      discountAmount: calc?.discountAllocated ?? 0,
      taxableAmount: calc?.taxableAmount ?? 0,
      gstRate: rate,
      cgstRate: isIntra ? rate / 2 : 0,
      cgstAmount: calc?.cgstAmount ?? 0,
      sgstRate: isIntra ? rate / 2 : 0,
      sgstAmount: calc?.sgstAmount ?? 0,
      igstRate: isIntra ? 0 : rate,
      igstAmount: calc?.igstAmount ?? 0,
      cessRate: 0,
      cessAmount: 0,
      totalGstAmount: calc?.gstAmount ?? 0,
      lineTotal: calc?.lineTotal ?? 0,
      isShipping: false
    };
  });

  if (gstCalc.deliveryCharges > 0) {
    const isIntra = gstCalc.isIntraState;
    const delGstPaise = gstCalc.paise.deliveryGst;
    const delCgst = isIntra ? paiseToRupees(Math.floor(delGstPaise / 2)) : 0;
    const delSgst = isIntra ? paiseToRupees(delGstPaise - Math.floor(delGstPaise / 2)) : 0;
    const delIgst = !isIntra ? paiseToRupees(delGstPaise) : 0;
    pdfItems.push({
      name: 'Delivery / Shipping Charges',
      description: deliveryMethod === 'HOME_DELIVERY' ? 'Courier delivery charges' : 'Handling charges',
      hsnSacCode: settings.defaultDeliverySacCode || null,
      quantity: 1,
      unit: 'SER',
      unitPrice: gstCalc.deliveryTaxableAmount,
      grossAmount: gstCalc.deliveryTaxableAmount,
      discountAmount: 0,
      taxableAmount: gstCalc.deliveryTaxableAmount,
      gstRate: gstCalc.deliveryGstRate,
      cgstRate: isIntra ? gstCalc.deliveryGstRate / 2 : 0,
      cgstAmount: delCgst,
      sgstRate: isIntra ? gstCalc.deliveryGstRate / 2 : 0,
      sgstAmount: delSgst,
      igstRate: isIntra ? 0 : gstCalc.deliveryGstRate,
      igstAmount: delIgst,
      cessRate: 0,
      cessAmount: 0,
      totalGstAmount: gstCalc.deliveryGstAmount,
      lineTotal: gstCalc.deliveryTotalWithGst,
      isShipping: true
    });
  }

  const classification = classifyInvoiceDocument({
    registrationType: regType,
    hasGstin: Boolean(settings.gstin),
    items: pdfItems.map((it) => ({
      gstRate: it.gstRate,
      taxableAmount: it.taxableAmount,
      isShipping: Boolean(it.isShipping)
    })),
    totalGstAmount: gstCalc.totalGstAmount
  });

  enforceStrictHsnIfConfigured(settings, classification.documentType, pdfItems);

  const hsnSummary = buildHsnSummary(pdfItems, gstCalc.isIntraState);
  const issueDate = new Date();
  const seriesPrefix =
    classification.sequenceSeries === 'BILL_OF_SUPPLY'
      ? `${settings.invoicePrefix || 'N3D'}B`
      : classification.sequenceSeries === 'COMMERCIAL_INVOICE'
      ? `${settings.invoicePrefix || 'N3D'}C`
      : settings.invoicePrefix || 'N3D';

  const { documentNumber, sequenceNumber, financialYear } = await allocateNextDocumentNumber(
    classification.sequenceSeries,
    seriesPrefix,
    settings.invoiceStartSequence || 1,
    issueDate
  );

  // Use authoritative order total when difference is rounding only
  const exactOrderTotal = Number(order.totalAmount || gstCalc.finalPayableAmount);
  const roundOffPaise = rupeesToPaise(exactOrderTotal) - gstCalc.paise.finalPayable;
  const roundOffAmount = Math.abs(roundOffPaise) <= 100 ? paiseToRupees(roundOffPaise) : 0;
  const finalTotal = roundOffAmount !== 0 ? exactOrderTotal : gstCalc.finalPayableAmount;
  const amountInWords = numberToIndianCurrencyWords(finalTotal);

  const eInvEval = evaluateEInvoiceApplicability(settings, {
    supplyType: isB2B ? 'B2B' : 'B2C',
    totalAmount: finalTotal,
    invoiceType: classification.documentType
  });

  const supplierSnapshot = buildSupplierSnapshot(settings);
  const customerSnapshot = {
    name: String(shipAddr?.fullName || shipAddr?.name || order.user?.name || 'Customer'),
    legalName: (order as any).customerLegalName || billAddr?.company || (isB2B ? order.user?.company : null) || null,
    billingType: (isB2B ? 'B2B' : 'B2C') as 'B2B' | 'B2C',
    gstin: gstinCheck.valid && gstinCheck.normalized ? gstinCheck.normalized : null,
    email: String(shipAddr?.email || billAddr?.email || order.user?.email || '').trim() || null,
    phone: String(shipAddr?.phone || billAddr?.phone || order.user?.phone || '').trim() || null,
    billingAddress: formatAddressString(billAddr),
    shippingAddress:
      deliveryMethod === 'STORE_PICKUP'
        ? `Store Pickup — ${supplierSnapshot.addressLine1}, ${supplierSnapshot.city} - ${supplierSnapshot.pincode}`
        : formatAddressString(shipAddr),
    billingState: (order as any).billingState || billAddr?.state || placeOfSupplyState,
    shippingState: deliveryMethod === 'STORE_PICKUP' ? supplierState : shipAddr?.state || placeOfSupplyState
  };

  const actualPayment = await resolveActualPaymentDetails({
    orderId: order.id,
    cfPaymentId: options.paymentReference || order.razorpayPaymentId || null,
    paymentRecord: (order as any).payment || null,
    fallbackMethod: order.paymentMethod || null
  });
  const isOrderPaid = order.paymentStatus === 'PAID';
  const effectivePaymentDate = isOrderPaid
    ? actualPayment.paymentDate || ((order as any).payment?.paidAt ? new Date((order as any).payment.paidAt) : new Date())
    : null;
  const orderNotes = String(settings.defaultInvoiceNotes || 'Thanks for your business.').trim() || 'Thanks for your business.';

  const pdfData: GstPdfDocumentData = {
    documentKind: classification.documentType,
    documentNumber,
    financialYear,
    issueDate,
    referenceOrderNumber: order.orderNumber || order.id,
    referenceQuotationNo: order.orderNumber || '-',
    paymentReference: options.paymentReference || order.razorpayPaymentId || order.razorpayOrderId || null,
    paymentMethod: actualPayment.method,
    paymentVerificationSource: 'CASHFREE_VERIFIED',
    paymentDate: effectivePaymentDate,
    paymentStatus: isOrderPaid ? 'PAID' : 'UNPAID',
    supplyType: isB2B ? 'B2B' : 'B2C',
    reverseCharge: false,
    placeOfSupplyState,
    placeOfSupplyCode: getGstStateCode(placeOfSupplyState),
    placeOfSupplyRule,
    shippingTaxTreatment,
    eInvoiceStatus: eInvEval.status,
    isIntraState: gstCalc.isIntraState,
    gstMode,
    supplier: supplierSnapshot,
    customer: customerSnapshot,
    items: pdfItems,
    hsnSummary,
    subtotalAmount: gstCalc.productSubtotal,
    discountAmount: gstCalc.discountAmount,
    deliveryCharges: gstCalc.deliveryTaxableAmount,
    deliverySacCode: settings.defaultDeliverySacCode || null,
    deliveryGstRate: gstCalc.deliveryGstRate,
    deliveryGstAmount: gstCalc.deliveryGstAmount,
    taxableAmount: gstCalc.taxableAmount,
    cgstAmount: gstCalc.cgstAmount,
    sgstAmount: gstCalc.sgstAmount,
    igstAmount: gstCalc.igstAmount,
    cessAmount: 0,
    totalGstAmount: gstCalc.totalGstAmount,
    roundOffAmount,
    totalAmount: finalTotal,
    amountInWords,
    notes: orderNotes
  };

  const pdfResult = await generateGstDocumentPdf(pdfData);
  const stored = await storePrivateInvoicePdf({
    subdir: 'invoices',
    documentNumber,
    buffer: pdfResult.buffer,
    sha256: pdfResult.sha256
  });

  let createdInvoice: any;
  try {
    createdInvoice = await (prisma as any).invoice.create({
      data: {
        invoiceNumber: documentNumber,
        sequenceNumber,
        financialYear,
        sourceType: 'ORDER',
        orderId: order.id,
        userId: order.userId,
        status: 'ISSUED',
        invoiceType: classification.documentType,
        supplyType: isB2B ? 'B2B' : 'B2C',
        reverseCharge: false,
        issueDate,
        paymentDate: effectivePaymentDate,
        paymentReference: pdfData.paymentReference,
        paymentMethod: actualPayment.method,
        paymentVerificationSource: 'CASHFREE_VERIFIED',
        notes: orderNotes,
        supplierSnapshot,
        customerSnapshot,
        placeOfSupplyState,
        placeOfSupplyCode: pdfData.placeOfSupplyCode,
        placeOfSupplyRule,
        shippingTaxTreatment,
        eInvoiceStatus: eInvEval.status,
        isIntraState: gstCalc.isIntraState,
        gstMode,
        subtotalAmount: gstCalc.productSubtotal,
        discountAmount: gstCalc.discountAmount,
        deliveryCharges: gstCalc.deliveryTaxableAmount,
        deliverySacCode: settings.defaultDeliverySacCode || null,
        deliveryGstRate: gstCalc.deliveryGstRate,
        deliveryGstAmount: gstCalc.deliveryGstAmount,
        taxableAmount: gstCalc.taxableAmount,
        cgstAmount: gstCalc.cgstAmount,
        sgstAmount: gstCalc.sgstAmount,
        igstAmount: gstCalc.igstAmount,
        cessAmount: 0,
        totalGstAmount: gstCalc.totalGstAmount,
        roundOffAmount,
        totalAmount: finalTotal,
        amountInWords,
        hsnSummary,
        pdfStorageProvider: stored.provider,
        pdfStorageBucket: stored.bucket,
        pdfStoragePath: stored.storagePath,
        pdfBase64: stored.storeDbBase64 ? pdfResult.buffer.toString('base64') : null,
        pdfSha256: pdfResult.sha256,
        pdfSizeBytes: pdfResult.sizeBytes,
        emailNotificationStatus: 'PENDING',
        whatsappNotificationStatus: 'PENDING',
        emailIdempotencyKey: `inv-email-${documentNumber}`,
        whatsappIdempotencyKey: `inv-wa-${documentNumber}`,
        items: {
          create: pdfItems.map((it, idx) => ({
            productId: orderItems[idx]?.productId || null,
            name: it.name,
            description: it.description || null,
            hsnSacCode: it.hsnSacCode || null,
            quantity: it.quantity,
            unit: it.unit || 'NOS',
            unitPrice: it.unitPrice,
            grossAmount: it.grossAmount,
            discountAmount: it.discountAmount,
            taxableAmount: it.taxableAmount,
            gstRate: it.gstRate,
            cgstRate: it.cgstRate,
            cgstAmount: it.cgstAmount,
            sgstRate: it.sgstRate,
            sgstAmount: it.sgstAmount,
            igstRate: it.igstRate,
            igstAmount: it.igstAmount,
            cessRate: 0,
            cessAmount: 0,
            totalGstAmount: it.totalGstAmount,
            lineTotal: it.lineTotal,
            isShipping: Boolean(it.isShipping),
            sortOrder: idx
          }))
        }
      },
      include: { items: true, creditNotes: true }
    });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      const raceWinner = await (prisma as any).invoice.findUnique({
        where: { orderId },
        include: { items: true, creditNotes: true }
      });
      if (raceWinner) return { invoice: raceWinner, created: false };
    }
    throw err;
  }

  await recordInvoiceAuditLog({
    entityType: 'INVOICE',
    entityId: createdInvoice.id,
    action: 'ISSUED',
    metadata: {
      invoiceNumber: documentNumber,
      invoiceType: classification.documentType,
      statutoryBasis: classification.statutoryBasis,
      sourceType: 'ORDER',
      orderId
    }
  });

  if (options.sendNotifications !== false) {
    createdInvoice = await dispatchInvoiceNotifications(createdInvoice, pdfResult.buffer, options.publicOrigin);
  }

  return { invoice: createdInvoice, created: true };
}

export async function generateInvoiceForCustomOrder(
  customOrderId: string,
  options: {
    trigger?: 'PAYMENT_VERIFIED' | 'ADMIN_MANUAL';
    forceBypassTiming?: boolean;
    sendNotifications?: boolean;
    resumeNotifications?: boolean;
    publicOrigin?: string;
    paymentReference?: string;
  } = {}
): Promise<{ invoice: any | null; created: boolean; skippedReason?: string }> {
  const existing = await (prisma as any).invoice
    .findUnique({
      where: { customOrderId },
      include: { items: true, creditNotes: true }
    })
    .catch(() => null);
  if (existing) {
    if (options.resumeNotifications && options.sendNotifications !== false) {
      const pdfBuf = await getInvoicePdfBuffer(existing);
      const updated = await dispatchInvoiceNotifications(existing, pdfBuf, options.publicOrigin);
      return { invoice: updated, created: false };
    }
    return { invoice: existing, created: false };
  }

  const settings = await getCompanyGstSettings();
  const timing: InvoiceIssuanceTiming = (settings.invoiceIssuanceTiming as InvoiceIssuanceTiming) || 'ON_PAYMENT';
  if (!options.forceBypassTiming && options.trigger === 'PAYMENT_VERIFIED' && timing !== 'ON_PAYMENT') {
    return { invoice: null, created: false, skippedReason: `Invoice issuance timing is configured as ${timing}.` };
  }

  const co = await (prisma as any).customOrder.findUnique({ where: { id: customOrderId } });
  if (!co) {
    throw new Error(`Custom order '${customOrderId}' not found.`);
  }
  if (co.paymentStatus !== 'PAID' && options.trigger !== 'ADMIN_MANUAL') {
    return { invoice: null, created: false, skippedReason: 'Invoice requires verified payment before issuance.' };
  }

  const regType = resolveSupplierRegistrationType(settings);
  const canCollectGst = regType === 'REGULAR' || regType === 'SEZ';

  const isHomeDelivery = co.deliveryType === 'HOME_DELIVERY' || co.deliveryType === 'COURIER_DELIVERY';
  const rawGstin = String(co.customerGstin || '').trim();
  const gstinCheck = validateGstin(rawGstin, { allowEmpty: true });
  const isB2B = String(co.customerBillingType || '').toUpperCase() === 'B2B' || Boolean(rawGstin && gstinCheck.valid);

  const supplierState = formatIndianStateDisplay(settings.state || co.supplierState || 'Telangana');
  const posResolved = resolvePlaceOfSupplyRule({
    deliveryMethod: isHomeDelivery ? 'HOME_DELIVERY' : 'STORE_PICKUP',
    supplierState,
    shippingState: co.deliveryState || null,
    billingState: co.billingState || null,
    isB2B
  });
  const placeOfSupplyState = formatIndianStateDisplay(co.placeOfSupplyState || posResolved.state, supplierState);
  const placeOfSupplyRule = co.placeOfSupplyRule || posResolved.rule;
  const shippingTaxTreatment = normalizeShippingTaxTreatment(co.shippingTaxTreatment || settings.shippingTaxTreatment);

  const gstMode: GstPricingMode = String(co.gstMode || 'EXCLUSIVE').toUpperCase() === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE';

  const customLineItemsRaw: any[] =
    Array.isArray(co.itemsJson) && co.itemsJson.length > 0
      ? co.itemsJson
      : [
          {
            name: co.customOrderName || 'Custom 3D Print Order',
            description: co.description || null,
            hsnSacCode: co.hsnSacCode || null,
            quantity: Math.max(1, Number(co.quantity || 1)),
            unitPrice: Number(
              co.unitPrice ?? Number(co.productSubtotal ?? co.amount ?? 0) / Math.max(1, Number(co.quantity || 1))
            ),
            gstRate: Number(co.gstRate || 0),
            pricingMode: gstMode
          }
        ];

  const gstCalc = calculateGstBreakdown({
    items: customLineItemsRaw.map((li: any) => ({
      name: String(li.name || 'Custom Item'),
      quantity: Math.max(1, Number(li.quantity || 1)),
      unitPrice: Number(li.unitPrice || 0),
      gstRate: Number(li.gstRate ?? co.gstRate ?? 0),
      pricingMode: (li.pricingMode === 'INCLUSIVE' || li.pricingMode === 'EXCLUSIVE'
        ? li.pricingMode
        : gstMode) as GstPricingMode
    })),
    discountAmount: Number(co.discountAmount || 0),
    deliveryMethod: isHomeDelivery ? 'HOME_DELIVERY' : 'STORE_PICKUP',
    deliveryCharges: isHomeDelivery ? Number(co.deliveryCharges || 0) : 0,
    deliveryChargesPricingMode: settings.defaultDeliveryPricingMode || 'EXCLUSIVE',
    deliveryGstRate:
      isHomeDelivery && co.deliveryGstRate !== undefined
        ? Number(co.deliveryGstRate)
        : shippingTaxTreatment === 'INDEPENDENT_SAC'
        ? Number(settings.defaultDeliveryGstRate ?? 18)
        : undefined,
    shippingTaxTreatment,
    supplierState,
    destinationState: placeOfSupplyState,
    defaultPricingMode: gstMode,
    supplierRegistered: canCollectGst
  });

  const pdfItems: PdfLineItem[] = customLineItemsRaw.map((li: any, idx: number) => {
    const calc = gstCalc.items[idx];
    const isIntra = gstCalc.isIntraState;
    const rate = calc?.gstRate ?? 0;
    return {
      name: String(li.name || 'Custom 3D Print Order'),
      description: li.description || null,
      hsnSacCode: String(li.hsnSacCode || co.hsnSacCode || '').trim() || null,
      quantity: calc?.quantity ?? 1,
      unit: li.unit || 'NOS',
      unitPrice: calc?.unitPrice ?? 0,
      grossAmount: calc?.lineGrossAmount ?? 0,
      discountAmount: calc?.discountAllocated ?? 0,
      taxableAmount: calc?.taxableAmount ?? 0,
      gstRate: rate,
      cgstRate: isIntra ? rate / 2 : 0,
      cgstAmount: calc?.cgstAmount ?? 0,
      sgstRate: isIntra ? rate / 2 : 0,
      sgstAmount: calc?.sgstAmount ?? 0,
      igstRate: isIntra ? 0 : rate,
      igstAmount: calc?.igstAmount ?? 0,
      cessRate: 0,
      cessAmount: 0,
      totalGstAmount: calc?.gstAmount ?? 0,
      lineTotal: calc?.lineTotal ?? 0,
      isShipping: false
    };
  });

  if (gstCalc.deliveryCharges > 0) {
    const isIntra = gstCalc.isIntraState;
    const delGstPaise = gstCalc.paise.deliveryGst;
    pdfItems.push({
      name: 'Delivery / Shipping Charges',
      description: 'Delhivery courier charges',
      hsnSacCode: settings.defaultDeliverySacCode || null,
      quantity: 1,
      unit: 'SER',
      unitPrice: gstCalc.deliveryTaxableAmount,
      grossAmount: gstCalc.deliveryTaxableAmount,
      discountAmount: 0,
      taxableAmount: gstCalc.deliveryTaxableAmount,
      gstRate: gstCalc.deliveryGstRate,
      cgstRate: isIntra ? gstCalc.deliveryGstRate / 2 : 0,
      cgstAmount: isIntra ? paiseToRupees(Math.floor(delGstPaise / 2)) : 0,
      sgstRate: isIntra ? gstCalc.deliveryGstRate / 2 : 0,
      sgstAmount: isIntra ? paiseToRupees(delGstPaise - Math.floor(delGstPaise / 2)) : 0,
      igstRate: isIntra ? 0 : gstCalc.deliveryGstRate,
      igstAmount: !isIntra ? paiseToRupees(delGstPaise) : 0,
      cessRate: 0,
      cessAmount: 0,
      totalGstAmount: gstCalc.deliveryGstAmount,
      lineTotal: gstCalc.deliveryTotalWithGst,
      isShipping: true
    });
  }

  const classification = classifyInvoiceDocument({
    registrationType: regType,
    hasGstin: Boolean(settings.gstin),
    items: pdfItems.map((it) => ({
      gstRate: it.gstRate,
      taxableAmount: it.taxableAmount,
      isShipping: Boolean(it.isShipping)
    })),
    totalGstAmount: gstCalc.totalGstAmount
  });

  enforceStrictHsnIfConfigured(settings, classification.documentType, pdfItems);

  const hsnSummary = buildHsnSummary(pdfItems, gstCalc.isIntraState);
  const issueDate = new Date();
  const seriesPrefix =
    classification.sequenceSeries === 'BILL_OF_SUPPLY'
      ? `${settings.invoicePrefix || 'N3D'}B`
      : classification.sequenceSeries === 'COMMERCIAL_INVOICE'
      ? `${settings.invoicePrefix || 'N3D'}C`
      : settings.invoicePrefix || 'N3D';

  const { documentNumber, sequenceNumber, financialYear } = await allocateNextDocumentNumber(
    classification.sequenceSeries,
    seriesPrefix,
    settings.invoiceStartSequence || 1,
    issueDate
  );

  const exactAmount = Number(co.finalPayableAmount ?? co.amount ?? gstCalc.finalPayableAmount);
  const roundOffPaise = rupeesToPaise(exactAmount) - gstCalc.paise.finalPayable;
  const roundOffAmount = Math.abs(roundOffPaise) <= 100 ? paiseToRupees(roundOffPaise) : 0;
  const finalTotal = roundOffAmount !== 0 ? exactAmount : gstCalc.finalPayableAmount;
  const amountInWords = numberToIndianCurrencyWords(finalTotal);

  const eInvEval = evaluateEInvoiceApplicability(settings, {
    supplyType: isB2B ? 'B2B' : 'B2C',
    totalAmount: finalTotal,
    invoiceType: classification.documentType
  });

  const paymentVerificationSource = co.paymentVerificationSource || (co.manualPaymentReference ? 'MANUAL_OFFLINE' : 'CASHFREE_VERIFIED');
  const ledgerRows: any[] = await (prisma as any).customOrderPayment
    .findMany({
      where: { customOrderId: co.id, status: 'SUCCESS' },
      orderBy: [{ verifiedAt: 'asc' }, { createdAt: 'asc' }]
    })
    .catch(() => []);

  const formatPurposeTag = (p: any): string => {
    const u = String(p || 'FULL').toUpperCase();
    if (u === 'ADVANCE') return 'Advance';
    if (u === 'BALANCE') return 'Balance';
    if (u === 'INSTALLMENT') return 'Installment';
    return '';
  };

  const resolvedCoPayment = await resolveActualPaymentDetails({
    customOrderId: co.id,
    cfPaymentId: options.paymentReference || co.cashfreePaymentId || null,
    manualPaymentMethod: co.manualPaymentMethod || null,
    fallbackMethod: co.paymentMethod || null
  });
  const paymentMethod = resolvedCoPayment.method;

  const ledgerPaymentEntries = ledgerRows
    .filter((row) => Number(row.receivedAmount || 0) > 0)
    .map((row) => {
      const baseMethod = row.paymentMethod
        ? formatDisplayPaymentMethod(row.paymentMethod)
        : row.paymentProvider === 'CASHFREE'
        ? 'Cashfree'
        : row.paymentProvider === 'MANUAL'
        ? 'Direct Payment'
        : row.paymentProvider || 'Verified';
      const purposeTag = formatPurposeTag(row.purpose);
      const label = purposeTag && ledgerRows.length > 1 ? `${baseMethod} – ${purposeTag}` : baseMethod;
      return {
        date: row.verifiedAt ? new Date(row.verifiedAt) : row.createdAt ? new Date(row.createdAt) : new Date(),
        method: label,
        amount: Number(row.receivedAmount || 0),
        reference: row.transactionReference || row.cashfreePaymentId || row.cashfreeOrderId || null
      };
    });

  const ledgerTotalReceived = ledgerRows.reduce(
    (sum, r) => sum + Math.max(0, Number(r.receivedAmount || 0) - Number(r.refundAmount || 0)),
    0
  );
  const effectiveReceivedTotal = ledgerRows.length > 0 ? ledgerTotalReceived : co.paymentStatus === 'PAID' ? Number(co.finalPayableAmount ?? co.amount ?? 0) : 0;
  const effectiveBalanceDue = Math.max(0, Number(co.finalPayableAmount ?? co.amount ?? 0) - effectiveReceivedTotal);

  const isCoPaid = co.paymentStatus === 'PAID' || (ledgerRows.length > 0 && effectiveBalanceDue <= 0.005);
  const isCoPartial = !isCoPaid && effectiveReceivedTotal > 0.005;
  const effectiveCoPayDate = isCoPaid
    ? (co.fullyPaidAt
        ? new Date(co.fullyPaidAt)
        : co.manualPaymentDate
        ? new Date(co.manualPaymentDate)
        : co.paidAt
        ? new Date(co.paidAt)
        : resolvedCoPayment.paymentDate || new Date())
    : ledgerPaymentEntries.length > 0
    ? ledgerPaymentEntries[ledgerPaymentEntries.length - 1].date
    : null;
  const customNotes = String(co.notes || settings.defaultInvoiceNotes || 'Thanks for your business.').trim() || 'Thanks for your business.';

  const supplierSnapshot = buildSupplierSnapshot(settings);
  const shippingAddrStr = isHomeDelivery
    ? [
        co.deliveryAddressLine1,
        co.deliveryAddressLine2,
        co.deliveryLandmark ? `Landmark: ${co.deliveryLandmark}` : null,
        [co.deliveryCity, co.deliveryState, co.deliveryPincode].filter(Boolean).join(', ')
      ]
        .filter(Boolean)
        .join(', ')
    : `Store Pickup — ${supplierSnapshot.addressLine1}, ${supplierSnapshot.city} - ${supplierSnapshot.pincode}`;
  const billingAddrStr =
    [co.billingAddressLine1, co.billingAddressLine2, [co.billingCity, co.billingState, co.billingPincode].filter(Boolean).join(', ')]
      .filter(Boolean)
      .join(', ') || shippingAddrStr;

  const customerSnapshot = {
    name: String(co.customerName || 'Customer'),
    legalName: co.customerLegalName || null,
    billingType: (isB2B ? 'B2B' : 'B2C') as 'B2B' | 'B2C',
    gstin: gstinCheck.valid && gstinCheck.normalized ? gstinCheck.normalized : null,
    email: co.email || null,
    phone: co.phone || null,
    billingAddress: billingAddrStr,
    shippingAddress: shippingAddrStr,
    billingState: co.billingState || placeOfSupplyState,
    shippingState: isHomeDelivery ? co.deliveryState || placeOfSupplyState : supplierState
  };

  const pdfData: GstPdfDocumentData = {
    documentKind: classification.documentType,
    documentNumber,
    financialYear,
    issueDate,
    referenceOrderNumber: co.id,
    referenceQuotationNo: co.id ? String(co.id).slice(0, 18) : '-',
    paymentReference:
      options.paymentReference ||
      co.manualPaymentReference ||
      co.cashfreePaymentId ||
      co.cashfreeOrderId ||
      co.razorpayOrderId ||
      null,
    paymentMethod,
    paymentVerificationSource,
    paymentDate: effectiveCoPayDate,
    paymentStatus: isCoPaid ? 'PAID' : isCoPartial ? 'PARTIAL' : 'UNPAID',
    ...(ledgerPaymentEntries.length > 0
      ? {
          paymentEntries: ledgerPaymentEntries,
          totalReceivedAmount: paiseToRupees(rupeesToPaise(effectiveReceivedTotal)),
          balanceDueAmount: paiseToRupees(rupeesToPaise(effectiveBalanceDue))
        }
      : {}),
    supplyType: isB2B ? 'B2B' : 'B2C',
    reverseCharge: false,
    placeOfSupplyState,
    placeOfSupplyCode: getGstStateCode(placeOfSupplyState),
    placeOfSupplyRule,
    shippingTaxTreatment,
    eInvoiceStatus: eInvEval.status,
    isIntraState: gstCalc.isIntraState,
    gstMode,
    supplier: supplierSnapshot,
    customer: customerSnapshot,
    items: pdfItems,
    hsnSummary,
    subtotalAmount: gstCalc.productSubtotal,
    discountAmount: gstCalc.discountAmount,
    deliveryCharges: gstCalc.deliveryTaxableAmount,
    deliverySacCode: settings.defaultDeliverySacCode || null,
    deliveryGstRate: gstCalc.deliveryGstRate,
    deliveryGstAmount: gstCalc.deliveryGstAmount,
    taxableAmount: gstCalc.taxableAmount,
    cgstAmount: gstCalc.cgstAmount,
    sgstAmount: gstCalc.sgstAmount,
    igstAmount: gstCalc.igstAmount,
    cessAmount: 0,
    totalGstAmount: gstCalc.totalGstAmount,
    roundOffAmount,
    totalAmount: finalTotal,
    amountInWords,
    notes: customNotes
  };

  const pdfResult = await generateGstDocumentPdf(pdfData);
  const stored = await storePrivateInvoicePdf({
    subdir: 'invoices',
    documentNumber,
    buffer: pdfResult.buffer,
    sha256: pdfResult.sha256
  });

  let createdInvoice: any;
  try {
    createdInvoice = await (prisma as any).invoice.create({
      data: {
        invoiceNumber: documentNumber,
        sequenceNumber,
        financialYear,
        sourceType: 'CUSTOM_ORDER',
        customOrderId: co.id,
        userId: null,
        status: 'ISSUED',
        invoiceType: classification.documentType,
        supplyType: isB2B ? 'B2B' : 'B2C',
        reverseCharge: false,
        issueDate,
        paymentDate: effectiveCoPayDate,
        paymentReference: pdfData.paymentReference,
        paymentMethod,
        paymentVerificationSource,
        notes: customNotes,
        supplierSnapshot,
        customerSnapshot,
        placeOfSupplyState,
        placeOfSupplyCode: pdfData.placeOfSupplyCode,
        placeOfSupplyRule,
        shippingTaxTreatment,
        eInvoiceStatus: eInvEval.status,
        isIntraState: gstCalc.isIntraState,
        gstMode,
        subtotalAmount: gstCalc.productSubtotal,
        discountAmount: gstCalc.discountAmount,
        deliveryCharges: gstCalc.deliveryTaxableAmount,
        deliverySacCode: settings.defaultDeliverySacCode || null,
        deliveryGstRate: gstCalc.deliveryGstRate,
        deliveryGstAmount: gstCalc.deliveryGstAmount,
        taxableAmount: gstCalc.taxableAmount,
        cgstAmount: gstCalc.cgstAmount,
        sgstAmount: gstCalc.sgstAmount,
        igstAmount: gstCalc.igstAmount,
        cessAmount: 0,
        totalGstAmount: gstCalc.totalGstAmount,
        roundOffAmount,
        totalAmount: finalTotal,
        amountInWords,
        hsnSummary,
        pdfStorageProvider: stored.provider,
        pdfStorageBucket: stored.bucket,
        pdfStoragePath: stored.storagePath,
        pdfBase64: stored.storeDbBase64 ? pdfResult.buffer.toString('base64') : null,
        pdfSha256: pdfResult.sha256,
        pdfSizeBytes: pdfResult.sizeBytes,
        emailNotificationStatus: 'PENDING',
        whatsappNotificationStatus: 'PENDING',
        emailIdempotencyKey: `inv-email-${documentNumber}`,
        whatsappIdempotencyKey: `inv-wa-${documentNumber}`,
        items: {
          create: pdfItems.map((it, idx) => ({
            productId: null,
            name: it.name,
            description: it.description || null,
            hsnSacCode: it.hsnSacCode || null,
            quantity: it.quantity,
            unit: it.unit || 'NOS',
            unitPrice: it.unitPrice,
            grossAmount: it.grossAmount,
            discountAmount: it.discountAmount,
            taxableAmount: it.taxableAmount,
            gstRate: it.gstRate,
            cgstRate: it.cgstRate,
            cgstAmount: it.cgstAmount,
            sgstRate: it.sgstRate,
            sgstAmount: it.sgstAmount,
            igstRate: it.igstRate,
            igstAmount: it.igstAmount,
            cessRate: 0,
            cessAmount: 0,
            totalGstAmount: it.totalGstAmount,
            lineTotal: it.lineTotal,
            isShipping: Boolean(it.isShipping),
            sortOrder: idx
          }))
        }
      },
      include: { items: true, creditNotes: true }
    });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      const raceWinner = await (prisma as any).invoice.findUnique({
        where: { customOrderId },
        include: { items: true, creditNotes: true }
      });
      if (raceWinner) return { invoice: raceWinner, created: false };
    }
    throw err;
  }

  await recordInvoiceAuditLog({
    entityType: 'INVOICE',
    entityId: createdInvoice.id,
    action: 'ISSUED',
    metadata: {
      invoiceNumber: documentNumber,
      invoiceType: classification.documentType,
      statutoryBasis: classification.statutoryBasis,
      paymentVerificationSource,
      sourceType: 'CUSTOM_ORDER',
      customOrderId
    }
  });

  if (options.sendNotifications !== false) {
    createdInvoice = await dispatchInvoiceNotifications(createdInvoice, pdfResult.buffer, options.publicOrigin);
  }

  return { invoice: createdInvoice, created: true };
}

async function dispatchInvoiceNotifications(
  invoice: any,
  pdfBuffer: Buffer,
  publicOrigin?: string,
  options: { forceEmail?: boolean; forceWhatsapp?: boolean } = {}
) {
  const shouldSendEmail = options.forceEmail || invoice.emailNotificationStatus !== 'SENT';
  const shouldSendWhatsapp = options.forceWhatsapp || invoice.whatsappNotificationStatus !== 'SENT';

  let guestDownloadUrl: string | null = null;
  if (shouldSendEmail || shouldSendWhatsapp) {
    try {
      const minted = await issueGuestInvoiceToken(invoice.id, { label: 'NOTIFICATION_LINK' });
      guestDownloadUrl = buildGuestInvoiceDownloadUrl(minted.rawToken, publicOrigin);
    } catch {
      guestDownloadUrl = null;
    }
  }

  const emailKey = invoice.emailIdempotencyKey || `inv-email-${invoice.invoiceNumber}`;
  const waKey = invoice.whatsappIdempotencyKey || `inv-wa-${invoice.invoiceNumber}`;

  const [emailRes, waRes] = await Promise.all([
    shouldSendEmail
      ? sendInvoiceEmail({ invoice, pdfBuffer, publicOrigin, guestDownloadUrl, idempotencyKey: emailKey }).catch(
          (e: any) => ({
            success: false,
            status: 'FAILED' as const,
            provider: 'Resend',
            messageId: undefined as string | undefined,
            sentAt: undefined as string | undefined,
            error: e?.message || 'Invoice email send failed'
          })
        )
      : Promise.resolve(null),
    shouldSendWhatsapp
      ? sendInvoiceWhatsappOrSms({ invoice, pdfBuffer, publicOrigin, guestDownloadUrl, idempotencyKey: waKey }).catch(
          (e: any) => ({
            success: false,
            status: 'FAILED' as const,
            provider: 'WhatsApp/SMS',
            messageId: undefined as string | undefined,
            sentAt: undefined as string | undefined,
            error: e?.message || 'Invoice WhatsApp/SMS send failed'
          })
        )
      : Promise.resolve(null)
  ]);

  const updateData: any = {};
  if (emailRes) {
    updateData.emailNotificationStatus = emailRes.status;
    updateData.emailSentAt = emailRes.sentAt ? new Date(emailRes.sentAt) : invoice.emailSentAt || null;
    updateData.emailMessageId = emailRes.messageId || invoice.emailMessageId || null;
    updateData.emailError = emailRes.error || null;
    updateData.emailAttempts = Number(invoice.emailAttempts || 0) + 1;
    updateData.emailIdempotencyKey = emailKey;
  }
  if (waRes) {
    updateData.whatsappNotificationStatus = waRes.status;
    updateData.whatsappSentAt = waRes.sentAt ? new Date(waRes.sentAt) : invoice.whatsappSentAt || null;
    updateData.whatsappMessageId = waRes.messageId || invoice.whatsappMessageId || null;
    updateData.whatsappProvider = waRes.provider || invoice.whatsappProvider || null;
    updateData.whatsappError = waRes.error || null;
    updateData.whatsappAttempts = Number(invoice.whatsappAttempts || 0) + 1;
    updateData.whatsappIdempotencyKey = waKey;
  }

  if (Object.keys(updateData).length === 0) return invoice;

  return (prisma as any).invoice
    .update({
      where: { id: invoice.id },
      data: updateData,
      include: { items: true, creditNotes: true }
    })
    .catch(() => invoice);
}

export async function resendInvoiceEmail(invoiceId: string, recipientEmail?: string, publicOrigin?: string) {
  const invoice = await (prisma as any).invoice.findUnique({
    where: { id: invoiceId },
    include: { items: true, creditNotes: true }
  });
  if (!invoice) throw new Error('Invoice not found.');
  const pdfBuffer = await getInvoicePdfBuffer(invoice);
  let guestDownloadUrl: string | null = null;
  try {
    const minted = await issueGuestInvoiceToken(invoice.id, { label: 'EMAIL_RESEND' });
    guestDownloadUrl = buildGuestInvoiceDownloadUrl(minted.rawToken, publicOrigin);
  } catch {
    guestDownloadUrl = null;
  }
  const attemptNum = Number(invoice.emailAttempts || 0) + 1;
  const res = await sendInvoiceEmail({
    invoice,
    pdfBuffer,
    recipientEmail,
    publicOrigin,
    guestDownloadUrl,
    idempotencyKey: `inv-email-${invoice.invoiceNumber}-r${attemptNum}`
  });
  const updated = await (prisma as any).invoice.update({
    where: { id: invoice.id },
    data: {
      emailNotificationStatus: res.status,
      emailSentAt: res.sentAt ? new Date(res.sentAt) : invoice.emailSentAt,
      emailMessageId: res.messageId || invoice.emailMessageId,
      emailError: res.error || null,
      emailAttempts: attemptNum
    },
    include: { items: true, creditNotes: true }
  });
  return { invoice: updated, result: res };
}

export async function resendInvoiceWhatsapp(invoiceId: string, publicOrigin?: string) {
  const invoice = await (prisma as any).invoice.findUnique({
    where: { id: invoiceId },
    include: { items: true, creditNotes: true }
  });
  if (!invoice) throw new Error('Invoice not found.');
  const pdfBuffer = await getInvoicePdfBuffer(invoice);
  let guestDownloadUrl: string | null = null;
  try {
    const minted = await issueGuestInvoiceToken(invoice.id, { label: 'WHATSAPP_RESEND' });
    guestDownloadUrl = buildGuestInvoiceDownloadUrl(minted.rawToken, publicOrigin);
  } catch {
    guestDownloadUrl = null;
  }
  const attemptNum = Number(invoice.whatsappAttempts || 0) + 1;
  const res = await sendInvoiceWhatsappOrSms({
    invoice,
    pdfBuffer,
    publicOrigin,
    guestDownloadUrl,
    idempotencyKey: `inv-wa-${invoice.invoiceNumber}-r${attemptNum}`
  });
  const updated = await (prisma as any).invoice.update({
    where: { id: invoice.id },
    data: {
      whatsappNotificationStatus: res.status,
      whatsappSentAt: res.sentAt ? new Date(res.sentAt) : invoice.whatsappSentAt,
      whatsappMessageId: res.messageId || invoice.whatsappMessageId,
      whatsappProvider: res.provider || invoice.whatsappProvider,
      whatsappError: res.error || null,
      whatsappAttempts: attemptNum
    },
    include: { items: true, creditNotes: true }
  });
  return { invoice: updated, result: res };
}

export interface CreditNoteItemRequest {
  invoiceItemId: string;
  quantity?: number;
  amount?: number; // inclusive line amount override for partial price adjustment
}

export async function generateCreditNoteForInvoice(
  invoiceId: string,
  input: {
    reason: string;
    reasonDetails?: string;
    creditNoteType?: 'GST_CREDIT_NOTE' | 'COMMERCIAL_CREDIT_NOTE';
    refundAmount?: number; // omit for full remaining reversal (or computed from items[])
    items?: CreditNoteItemRequest[]; // optional item-level & quantity-level partial credit
    refundReference?: string;
    sendEmail?: boolean;
    createdBy?: string;
  }
) {
  const invoice = await (prisma as any).invoice.findUnique({
    where: { id: invoiceId },
    include: { items: true, creditNotes: true }
  });
  if (!invoice) {
    throw new Error('Invoice not found.');
  }
  if (invoice.status === 'VOID') {
    throw new Error('Cannot issue a credit note against a voided document.');
  }
  if (invoice.status === 'CREDITED') {
    throw new Error('This invoice has already been fully credited.');
  }

  const origTotalPaise = rupeesToPaise(invoice.totalAmount);
  const existingCreditedPaise = (Array.isArray(invoice.creditNotes) ? invoice.creditNotes : []).reduce(
    (sum: number, cn: any) => sum + rupeesToPaise(cn.totalAmount),
    0
  );
  const remainingPaise = Math.max(0, origTotalPaise - existingCreditedPaise);
  if (remainingPaise <= 0) {
    throw new Error('No remaining balance left to credit on this invoice.');
  }

  const origItems: any[] = Array.isArray(invoice.items) ? invoice.items : [];
  const isIntra = Boolean(invoice.isIntraState);

  // Determine statutory GST vs commercial credit note
  const originalCollectedGst =
    invoice.invoiceType !== 'COMMERCIAL_INVOICE' &&
    !(invoice.invoiceType === 'BILL_OF_SUPPLY' && Number(invoice.totalGstAmount || 0) === 0);
  const creditNoteType: 'GST_CREDIT_NOTE' | 'COMMERCIAL_CREDIT_NOTE' =
    input.creditNoteType === 'COMMERCIAL_CREDIT_NOTE'
      ? 'COMMERCIAL_CREDIT_NOTE'
      : originalCollectedGst
      ? 'GST_CREDIT_NOTE'
      : 'COMMERCIAL_CREDIT_NOTE';
  const reversesGst = creditNoteType === 'GST_CREDIT_NOTE' && originalCollectedGst;

  let sumTaxablePaise = 0;
  let sumCgstPaise = 0;
  let sumSgstPaise = 0;
  let sumIgstPaise = 0;
  let requestedPaise = 0;
  let creditItems: PdfLineItem[] = [];
  const itemUpdates: Array<{ id: string; addQty: number; addAmount: number }> = [];

  if (Array.isArray(input.items) && input.items.length > 0) {
    // Item-level & quantity-level credit note validation (prevents over-crediting per line item)
    for (const reqItem of input.items) {
      const orig = origItems.find((i: any) => i.id === reqItem.invoiceItemId);
      if (!orig) {
        throw new Error(`Invoice item "${reqItem.invoiceItemId}" was not found on invoice ${invoice.invoiceNumber}.`);
      }
      const origQty = Math.max(1, Number(orig.quantity || 1));
      const alreadyCredQty = Number(orig.creditedQuantity || 0);
      const remainingQty = Math.max(0, origQty - alreadyCredQty);
      const origLineTotalPaise = rupeesToPaise(orig.lineTotal);
      const alreadyCredPaise = rupeesToPaise(orig.creditedAmount || 0);
      const remainingLinePaise = Math.max(0, origLineTotalPaise - alreadyCredPaise);

      const reqQty = reqItem.quantity !== undefined ? Number(reqItem.quantity) : remainingQty;
      if (reqQty < 0 || reqQty > remainingQty) {
        throw new Error(
          `Requested credit quantity (${reqQty}) for "${orig.name}" exceeds remaining eligible quantity (${remainingQty}).`
        );
      }

      const ratio = reqItem.amount !== undefined
        ? rupeesToPaise(reqItem.amount) / Math.max(1, origLineTotalPaise)
        : reqQty / origQty;

      const lineTotalPaise =
        reqItem.amount !== undefined
          ? rupeesToPaise(reqItem.amount)
          : Math.round(origLineTotalPaise * ratio);

      if (lineTotalPaise <= 0) {
        throw new Error(`Credit amount for "${orig.name}" must be greater than ₹0.`);
      }
      if (lineTotalPaise > remainingLinePaise) {
        throw new Error(
          `Credit amount (₹${paiseToRupees(lineTotalPaise).toFixed(2)}) for "${orig.name}" exceeds remaining eligible item balance (₹${paiseToRupees(remainingLinePaise).toFixed(2)}).`
        );
      }

      const lineCgstPaise = reversesGst && isIntra ? Math.round(rupeesToPaise(orig.cgstAmount) * ratio) : 0;
      const lineSgstPaise = reversesGst && isIntra ? Math.round(rupeesToPaise(orig.sgstAmount) * ratio) : 0;
      const lineIgstPaise = reversesGst && !isIntra ? Math.round(rupeesToPaise(orig.igstAmount) * ratio) : 0;
      const lineGstPaise = lineCgstPaise + lineSgstPaise + lineIgstPaise;
      const lineTaxablePaise = lineTotalPaise - lineGstPaise;

      sumTaxablePaise += lineTaxablePaise;
      sumCgstPaise += lineCgstPaise;
      sumSgstPaise += lineSgstPaise;
      sumIgstPaise += lineIgstPaise;
      requestedPaise += lineTotalPaise;

      creditItems.push({
        name: String(orig.name),
        description: orig.description || null,
        hsnSacCode: orig.hsnSacCode || null,
        quantity: reqQty || origQty,
        unit: orig.unit || 'NOS',
        unitPrice: paiseToRupees(lineTaxablePaise / Math.max(1, reqQty || origQty)),
        grossAmount: paiseToRupees(lineTaxablePaise),
        discountAmount: 0,
        taxableAmount: paiseToRupees(lineTaxablePaise),
        gstRate: reversesGst ? Number(orig.gstRate || 0) : 0,
        cgstRate: reversesGst && isIntra ? Number(orig.cgstRate || 0) : 0,
        cgstAmount: paiseToRupees(lineCgstPaise),
        sgstRate: reversesGst && isIntra ? Number(orig.sgstRate || 0) : 0,
        sgstAmount: paiseToRupees(lineSgstPaise),
        igstRate: reversesGst && !isIntra ? Number(orig.igstRate || 0) : 0,
        igstAmount: paiseToRupees(lineIgstPaise),
        cessRate: 0,
        cessAmount: 0,
        totalGstAmount: paiseToRupees(lineGstPaise),
        lineTotal: paiseToRupees(lineTotalPaise),
        isShipping: Boolean(orig.isShipping)
      });

      itemUpdates.push({
        id: orig.id,
        addQty: reqItem.amount !== undefined ? 0 : reqQty,
        addAmount: paiseToRupees(lineTotalPaise)
      });
    }

    if (requestedPaise > remainingPaise) {
      throw new Error(
        `Total credit note amount (₹${paiseToRupees(requestedPaise).toFixed(2)}) exceeds remaining refundable invoice balance (₹${paiseToRupees(remainingPaise).toFixed(2)}).`
      );
    }
  } else {
    requestedPaise =
      input.refundAmount !== undefined && input.refundAmount !== null
        ? rupeesToPaise(input.refundAmount)
        : remainingPaise;

    if (requestedPaise <= 0) {
      throw new Error('Credit note amount must be greater than ₹0.');
    }
    if (requestedPaise > remainingPaise) {
      throw new Error(
        `Credit note amount (₹${paiseToRupees(requestedPaise).toFixed(2)}) exceeds remaining refundable balance (₹${paiseToRupees(remainingPaise).toFixed(2)}).`
      );
    }

    const ratio = origTotalPaise > 0 ? requestedPaise / origTotalPaise : 1;
    creditItems = origItems.map((it: any, idx: number) => {
      const lineCgstPaise = reversesGst && isIntra ? Math.round(rupeesToPaise(it.cgstAmount) * ratio) : 0;
      const lineSgstPaise = reversesGst && isIntra ? Math.round(rupeesToPaise(it.sgstAmount) * ratio) : 0;
      const lineIgstPaise = reversesGst && !isIntra ? Math.round(rupeesToPaise(it.igstAmount) * ratio) : 0;
      const lineGstPaise = lineCgstPaise + lineSgstPaise + lineIgstPaise;
      const lineTaxablePaise = reversesGst
        ? Math.round(rupeesToPaise(it.taxableAmount) * ratio)
        : Math.round(rupeesToPaise(it.lineTotal) * ratio);

      sumTaxablePaise += lineTaxablePaise;
      sumCgstPaise += lineCgstPaise;
      sumSgstPaise += lineSgstPaise;
      sumIgstPaise += lineIgstPaise;

      const lineTotalPaise = lineTaxablePaise + lineGstPaise;
      itemUpdates.push({
        id: it.id,
        addQty: requestedPaise === remainingPaise && existingCreditedPaise === 0 ? Number(it.quantity || 1) : 0,
        addAmount: paiseToRupees(lineTotalPaise)
      });

      return {
        name: String(it.name || `Item ${idx + 1}`),
        description: it.description || null,
        hsnSacCode: it.hsnSacCode || null,
        quantity: Number(it.quantity || 1),
        unit: it.unit || 'NOS',
        unitPrice: paiseToRupees(lineTaxablePaise / Math.max(1, Number(it.quantity || 1))),
        grossAmount: paiseToRupees(lineTaxablePaise),
        discountAmount: 0,
        taxableAmount: paiseToRupees(lineTaxablePaise),
        gstRate: reversesGst ? Number(it.gstRate || 0) : 0,
        cgstRate: reversesGst && isIntra ? Number(it.cgstRate || 0) : 0,
        cgstAmount: paiseToRupees(lineCgstPaise),
        sgstRate: reversesGst && isIntra ? Number(it.sgstRate || 0) : 0,
        sgstAmount: paiseToRupees(lineSgstPaise),
        igstRate: reversesGst && !isIntra ? Number(it.igstRate || 0) : 0,
        igstAmount: paiseToRupees(lineIgstPaise),
        cessRate: 0,
        cessAmount: 0,
        totalGstAmount: paiseToRupees(lineGstPaise),
        lineTotal: paiseToRupees(lineTotalPaise),
        isShipping: Boolean(it.isShipping)
      };
    });

    // Absorb 1-2 paise rounding difference on final item so totals strictly match requestedPaise
    const currentTotalPaise = sumTaxablePaise + sumCgstPaise + sumSgstPaise + sumIgstPaise;
    const driftPaise = requestedPaise - currentTotalPaise;
    if (driftPaise !== 0 && creditItems.length > 0) {
      const last = creditItems[creditItems.length - 1];
      sumTaxablePaise += driftPaise;
      last.taxableAmount = paiseToRupees(rupeesToPaise(last.taxableAmount) + driftPaise);
      last.lineTotal = paiseToRupees(rupeesToPaise(last.lineTotal) + driftPaise);
    }
  }

  const isFullReversal = requestedPaise === remainingPaise && existingCreditedPaise === 0;
  const isCompletingCredit = requestedPaise === remainingPaise;
  const totalGstPaise = sumCgstPaise + sumSgstPaise + sumIgstPaise;
  const hsnSummary = buildHsnSummary(creditItems, isIntra);
  const settings = await getCompanyGstSettings();
  const issueDate = new Date();
  const { documentNumber, sequenceNumber, financialYear } = await allocateNextDocumentNumber(
    'CREDIT_NOTE',
    settings.creditNotePrefix || 'CN',
    settings.creditNoteStartSequence || 1,
    issueDate
  );

  const amountInWords = numberToIndianCurrencyWords(paiseToRupees(requestedPaise));
  const pdfResult = await generateGstDocumentPdf({
    documentKind: reversesGst ? 'CREDIT_NOTE' : 'COMMERCIAL_CREDIT_NOTE',
    documentNumber,
    financialYear,
    issueDate,
    originalInvoiceNumber: invoice.invoiceNumber,
    originalInvoiceDate: invoice.issueDate,
    creditNoteReason: input.reason || 'REFUND',
    creditNoteReasonDetails: input.reasonDetails || null,
    refundReference: input.refundReference || null,
    referenceOrderNumber: invoice.orderId || invoice.customOrderId || null,
    paymentReference: input.refundReference || invoice.paymentReference || null,
    paymentMethod: invoice.paymentMethod || 'CASHFREE',
    supplyType: invoice.supplyType === 'B2B' ? 'B2B' : 'B2C',
    reverseCharge: false,
    placeOfSupplyState: invoice.placeOfSupplyState,
    placeOfSupplyCode: invoice.placeOfSupplyCode,
    isIntraState: isIntra,
    gstMode: invoice.gstMode || 'EXCLUSIVE',
    supplier: invoice.supplierSnapshot,
    customer: invoice.customerSnapshot,
    items: creditItems,
    hsnSummary,
    subtotalAmount: paiseToRupees(sumTaxablePaise),
    discountAmount: 0,
    deliveryCharges: 0,
    taxableAmount: paiseToRupees(sumTaxablePaise),
    cgstAmount: paiseToRupees(sumCgstPaise),
    sgstAmount: paiseToRupees(sumSgstPaise),
    igstAmount: paiseToRupees(sumIgstPaise),
    cessAmount: 0,
    totalGstAmount: paiseToRupees(totalGstPaise),
    roundOffAmount: 0,
    totalAmount: paiseToRupees(requestedPaise),
    amountInWords
  });

  const stored = await storePrivateInvoicePdf({
    subdir: 'credit-notes',
    documentNumber,
    buffer: pdfResult.buffer,
    sha256: pdfResult.sha256
  });

  let createdCn = await (prisma as any).creditNote.create({
    data: {
      creditNoteNumber: documentNumber,
      sequenceNumber,
      financialYear,
      invoiceId: invoice.id,
      orderId: invoice.orderId || null,
      customOrderId: invoice.customOrderId || null,
      userId: invoice.userId || null,
      creditNoteType,
      reversesGst,
      reason: String(input.reason || 'REFUND').toUpperCase(),
      reasonDetails: input.reasonDetails ? String(input.reasonDetails).trim() : null,
      issueDate,
      refundReference: input.refundReference ? String(input.refundReference).trim() : null,
      isFullReversal,
      supplierSnapshot: invoice.supplierSnapshot,
      customerSnapshot: invoice.customerSnapshot,
      placeOfSupplyState: invoice.placeOfSupplyState,
      isIntraState: isIntra,
      taxableAmount: paiseToRupees(sumTaxablePaise),
      cgstAmount: paiseToRupees(sumCgstPaise),
      sgstAmount: paiseToRupees(sumSgstPaise),
      igstAmount: paiseToRupees(sumIgstPaise),
      cessAmount: 0,
      totalGstAmount: paiseToRupees(totalGstPaise),
      totalAmount: paiseToRupees(requestedPaise),
      amountInWords,
      hsnSummary,
      itemsJson: creditItems,
      pdfStorageProvider: stored.provider,
      pdfStorageBucket: stored.bucket,
      pdfStoragePath: stored.storagePath,
      pdfBase64: stored.storeDbBase64 ? pdfResult.buffer.toString('base64') : null,
      pdfSha256: pdfResult.sha256,
      pdfSizeBytes: pdfResult.sizeBytes,
      emailNotificationStatus: 'PENDING',
      createdBy: input.createdBy || null
    }
  });

  // Update item-level credited tracking
  for (const upd of itemUpdates) {
    const orig = origItems.find((i: any) => i.id === upd.id);
    if (!orig) continue;
    await (prisma as any).invoiceItem
      .update({
        where: { id: upd.id },
        data: {
          creditedQuantity: Math.min(Number(orig.quantity || 1), Number(orig.creditedQuantity || 0) + upd.addQty),
          creditedAmount: paiseToRupees(rupeesToPaise(orig.creditedAmount || 0) + rupeesToPaise(upd.addAmount))
        }
      })
      .catch(() => {});
  }

  await (prisma as any).invoice.update({
    where: { id: invoice.id },
    data: {
      status: isCompletingCredit ? 'CREDITED' : 'PARTIALLY_REFUNDED'
    }
  });

  await recordInvoiceAuditLog({
    entityType: 'CREDIT_NOTE',
    entityId: createdCn.id,
    action: 'ISSUED',
    actorEmail: input.createdBy || null,
    reason: input.reason,
    metadata: {
      creditNoteNumber: documentNumber,
      creditNoteType,
      reversesGst,
      invoiceId: invoice.id,
      invoiceNumber: invoice.invoiceNumber,
      totalAmount: paiseToRupees(requestedPaise),
      refundReference: input.refundReference || null
    }
  });

  if (input.sendEmail !== false) {
    const mailRes = await sendCreditNoteEmail({
      creditNote: createdCn,
      invoice,
      pdfBuffer: pdfResult.buffer
    }).catch((e: any) => ({
      success: false,
      status: 'FAILED' as const,
      messageId: undefined as string | undefined,
      sentAt: undefined as string | undefined,
      error: e?.message || 'Credit note email failed'
    }));

    createdCn = await (prisma as any).creditNote
      .update({
        where: { id: createdCn.id },
        data: {
          emailNotificationStatus: mailRes.status,
          emailSentAt: mailRes.sentAt ? new Date(mailRes.sentAt) : null,
          emailMessageId: mailRes.messageId || null,
          emailError: mailRes.error || null
        }
      })
      .catch(() => createdCn);
  }

  return createdCn;
}

export async function voidInvoice(invoiceId: string, reason: string, actor?: { id?: string; email?: string; role?: string }) {
  const cleanReason = String(reason || '').trim();
  if (!cleanReason) {
    throw new Error('A clear reason is required to void an invoice.');
  }
  const invoice = await (prisma as any).invoice.findUnique({ where: { id: invoiceId } });
  if (!invoice) throw new Error('Invoice not found.');
  if (invoice.status === 'VOID') throw new Error('Invoice is already voided.');

  const updated = await (prisma as any).invoice.update({
    where: { id: invoiceId },
    data: {
      status: 'VOID',
      voidReason: cleanReason,
      voidedAt: new Date(),
      voidedBy: actor?.email || actor?.id || 'ADMIN'
    },
    include: { items: true, creditNotes: true }
  });

  // Automatically revoke any active guest download tokens for the voided document
  await revokeInvoiceGuestTokens(invoiceId, actor?.email || 'ADMIN', 'Invoice voided');

  await recordInvoiceAuditLog({
    entityType: 'INVOICE',
    entityId: invoiceId,
    action: 'VOIDED',
    actorId: actor?.id || null,
    actorEmail: actor?.email || null,
    actorRole: actor?.role || null,
    reason: cleanReason,
    metadata: { invoiceNumber: invoice.invoiceNumber, note: 'Number permanently retired and never reused.' }
  });

  return updated;
}

export function buildSecurePdfDownloadHeaders(
  filename: string,
  sha256?: string | null,
  options?: { inline?: boolean }
) {
  const safeName = filename.replace(/\//g, '_').replace(/[^a-zA-Z0-9._-]/g, '_');
  const disposition = options?.inline ? 'inline' : 'attachment';
  const headers: Record<string, string> = {
    'Content-Type': 'application/pdf',
    'Content-Disposition': `${disposition}; filename="${safeName}"`,
    'Cache-Control': 'private, no-store, max-age=0',
    'Pragma': 'no-cache',
    'X-Content-Type-Options': 'nosniff'
  };
  if (sha256) headers['X-Document-SHA256'] = sha256;
  return headers;
}

export { formatInvoiceAttachmentFilename, formatDisplayPaymentMethod };

export { crypto };
