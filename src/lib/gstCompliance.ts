/**
 * Phase 2 GST Compliance Utilities (NEXRA 3D)
 *
 * - Official Indian GSTIN format + Mod-36 checksum validation
 * - Indian GST state code lookup (01–38)
 * - HSN/SAC code validation (2–8 digits, never fabricates codes)
 * - Indian financial year helper (Apr 1 – Mar 31)
 * - Indian Rupee amount-in-words converter
 * - CSV formula-injection neutralization
 */

import { formatIndianStateDisplay, normalizeIndianStateKey } from './gst.js';

export const INDIAN_STATE_GST_CODES: Record<string, string> = {
  'jammu and kashmir': '01',
  'himachal pradesh': '02',
  'punjab': '03',
  'chandigarh': '04',
  'uttarakhand': '05',
  'haryana': '06',
  'delhi': '07',
  'rajasthan': '08',
  'uttar pradesh': '09',
  'bihar': '10',
  'sikkim': '11',
  'arunachal pradesh': '12',
  'nagaland': '13',
  'manipur': '14',
  'mizoram': '15',
  'tripura': '16',
  'meghalaya': '17',
  'assam': '18',
  'west bengal': '19',
  'jharkhand': '20',
  'odisha': '21',
  'chhattisgarh': '22',
  'madhya pradesh': '23',
  'gujarat': '24',
  'dadra and nagar haveli and daman and diu': '26',
  'maharashtra': '27',
  'andhra pradesh': '37',
  'karnataka': '29',
  'goa': '30',
  'lakshadweep': '31',
  'kerala': '32',
  'tamil nadu': '33',
  'puducherry': '34',
  'andaman and nicobar islands': '35',
  'telangana': '36',
  'ladakh': '38'
};

export const GST_CODE_TO_STATE_NAME: Record<string, string> = {
  '01': 'Jammu and Kashmir',
  '02': 'Himachal Pradesh',
  '03': 'Punjab',
  '04': 'Chandigarh',
  '05': 'Uttarakhand',
  '06': 'Haryana',
  '07': 'Delhi',
  '08': 'Rajasthan',
  '09': 'Uttar Pradesh',
  '10': 'Bihar',
  '11': 'Sikkim',
  '12': 'Arunachal Pradesh',
  '13': 'Nagaland',
  '14': 'Manipur',
  '15': 'Mizoram',
  '16': 'Tripura',
  '17': 'Meghalaya',
  '18': 'Assam',
  '19': 'West Bengal',
  '20': 'Jharkhand',
  '21': 'Odisha',
  '22': 'Chhattisgarh',
  '23': 'Madhya Pradesh',
  '24': 'Gujarat',
  '25': 'Daman and Diu',
  '26': 'Dadra and Nagar Haveli and Daman and Diu',
  '27': 'Maharashtra',
  '28': 'Andhra Pradesh',
  '29': 'Karnataka',
  '30': 'Goa',
  '31': 'Lakshadweep',
  '32': 'Kerala',
  '33': 'Tamil Nadu',
  '34': 'Puducherry',
  '35': 'Andaman and Nicobar Islands',
  '36': 'Telangana',
  '37': 'Andhra Pradesh',
  '38': 'Ladakh',
  '97': 'Other Territory'
};

export function getGstStateCode(state?: string | null): string | null {
  const key = normalizeIndianStateKey(state);
  if (!key) return null;
  return INDIAN_STATE_GST_CODES[key] || null;
}

export function getStateFromGstin(gstin?: string | null): string | null {
  const clean = String(gstin || '').trim().toUpperCase();
  if (clean.length < 2) return null;
  return GST_CODE_TO_STATE_NAME[clean.slice(0, 2)] || null;
}

const GSTIN_CHARSET = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export function computeGstinCheckDigit(first14: string): string {
  const upper = first14.toUpperCase();
  let factor = 2;
  let sum = 0;
  for (let i = upper.length - 1; i >= 0; i--) {
    const codePoint = GSTIN_CHARSET.indexOf(upper[i]);
    if (codePoint === -1) return '';
    let digit = factor * codePoint;
    factor = factor === 2 ? 1 : 2;
    digit = Math.floor(digit / 36) + (digit % 36);
    sum += digit;
  }
  const remainder = sum % 36;
  const checkCodePoint = (36 - remainder) % 36;
  return GSTIN_CHARSET[checkCodePoint];
}

export interface GstinValidationResult {
  valid: boolean;
  normalized: string;
  stateCode?: string;
  stateName?: string;
  pan?: string;
  error?: string;
}

export function validateGstin(rawGstin?: string | null, options: { allowEmpty?: boolean } = {}): GstinValidationResult {
  const normalized = String(rawGstin || '').trim().toUpperCase().replace(/\s+/g, '');
  if (!normalized) {
    if (options.allowEmpty) return { valid: true, normalized: '' };
    return { valid: false, normalized: '', error: 'GSTIN is required for B2B billing.' };
  }

  if (normalized.length !== 15) {
    return {
      valid: false,
      normalized,
      error: 'GSTIN must be exactly 15 characters long.'
    };
  }

  if (!GSTIN_REGEX.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'Invalid GSTIN format. Expected 2-digit state code, 10-char PAN, entity code, Z, and checksum character.'
    };
  }

  const stateCode = normalized.slice(0, 2);
  const stateName = GST_CODE_TO_STATE_NAME[stateCode];
  if (!stateName) {
    return {
      valid: false,
      normalized,
      error: `Invalid GST state code "${stateCode}" in GSTIN.`
    };
  }

  const expectedCheck = computeGstinCheckDigit(normalized.slice(0, 14));
  if (!expectedCheck || normalized[14] !== expectedCheck) {
    return {
      valid: false,
      normalized,
      error: 'Invalid GSTIN checksum digit. Please verify the GSTIN number.'
    };
  }

  return {
    valid: true,
    normalized,
    stateCode,
    stateName: formatIndianStateDisplay(stateName),
    pan: normalized.slice(2, 12)
  };
}

export function validateHsnSacCode(
  rawCode?: string | null,
  codeType?: string | null,
  options?: { strictDigits?: boolean; turnoverInr?: number | null }
): { valid: boolean; normalized: string; warning?: string; error?: string } {
  const normalized = String(rawCode || '').trim().replace(/\s+/g, '');
  if (!normalized) {
    return { valid: false, normalized: '', error: 'HSN/SAC code is required.' };
  }
  if (!/^\d{2,8}$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      error: 'HSN/SAC code must contain 2 to 8 numeric digits only.'
    };
  }
  if (codeType === 'SAC') {
    if (!normalized.startsWith('99') || (normalized.length !== 4 && normalized.length !== 6)) {
      return {
        valid: false,
        normalized,
        error: 'SAC service codes must start with 99 and be 4 or 6 digits long (6 digits recommended for statutory reporting).'
      };
    }
    return { valid: true, normalized };
  }
  // HSN goods checks (CBIC Notification 78/2020-CT digit tiers)
  if (options?.strictDigits && ![4, 6, 8].includes(normalized.length)) {
    return {
      valid: false,
      normalized,
      error: 'GST HSN codes must be 4, 6, or 8 digits (per CBIC Notification No. 78/2020-Central Tax).'
    };
  }
  const turnover = Number(options?.turnoverInr || 0);
  if (turnover > 50000000 && normalized.length < 6) {
    return {
      valid: false,
      normalized,
      error: 'Businesses with AATO above ₹5 Crore must report at least 6-digit HSN codes.'
    };
  }
  let warning: string | undefined;
  if (![4, 6, 8].includes(normalized.length)) {
    warning = '2-digit HSN is only a chapter heading. Use a verified 4-, 6-, or 8-digit HSN code before production filing.';
  }
  return { valid: true, normalized, warning };
}

export function getIndianFinancialYear(dateInput: Date | string = new Date(), compact = false): string {
  const d = dateInput instanceof Date ? dateInput : new Date(dateInput);
  const validDate = isNaN(d.getTime()) ? new Date() : d;
  // Use IST (+05:30) for statutory Indian financial year boundary (1 April – 31 March)
  const istTime = new Date(validDate.getTime() + 5.5 * 60 * 60 * 1000);
  const year = istTime.getUTCFullYear();
  const month = istTime.getUTCMonth(); // 0 = Jan, 3 = Apr
  const startYear = month >= 3 ? year : year - 1;
  const endYearShort = String((startYear + 1) % 100).padStart(2, '0');
  if (compact) {
    return `${String(startYear % 100).padStart(2, '0')}-${endYearShort}`;
  }
  return `${startYear}-${endYearShort}`;
}

export function sanitizeDocumentPrefix(rawPrefix?: string | null, fallback = 'N3D', maxLen = 6): string {
  const cleaned = String(rawPrefix || fallback)
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .slice(0, maxLen);
  return cleaned || fallback;
}

/**
 * Validate CGST Rule 46(b) invoice numbering rules:
 * - Max 16 characters
 * - Only alphabets, numerals, hyphen (-), and slash (/)
 */
export function validateInvoiceNumberFormat(docNumber: string): { valid: boolean; error?: string } {
  const s = String(docNumber || '').trim();
  if (!s) return { valid: false, error: 'Invoice number cannot be empty.' };
  if (s.length > 16) {
    return { valid: false, error: `Document number "${s}" is ${s.length} characters, exceeding the 16-character statutory limit under CGST Rule 46(b).` };
  }
  if (!/^[A-Z0-9/-]+$/.test(s)) {
    return { valid: false, error: 'Document number may only contain uppercase letters, digits, hyphen (-), and slash (/).' };
  }
  return { valid: true };
}

/**
 * Format a consecutive document number strictly <= 16 chars (CGST Rule 46(b)).
 * Uses exact NEXRA 3D reference format: PREFIX/001/2026-27 (min 3 digits, full FY YYYY-YY).
 * Automatically switches to compact FY (YY-YY) if prefix or sequence would exceed 16 chars.
 */
export function formatCompliantDocumentNumber(
  prefix: string,
  issueDate: Date,
  sequenceNumber: number,
  fallbackPrefix = 'N3D'
): { documentNumber: string; financialYear: string } {
  const financialYear = getIndianFinancialYear(issueDate, false);
  const compactFy = getIndianFinancialYear(issueDate, true);
  const cleanPrefix = sanitizeDocumentPrefix(prefix, fallbackPrefix, 6);
  const paddedSeq = String(Math.max(1, Math.floor(sequenceNumber))).padStart(3, '0');

  const fullCandidate = `${cleanPrefix}/${paddedSeq}/${financialYear}`;
  if (fullCandidate.length <= 16) {
    return { documentNumber: fullCandidate, financialYear };
  }

  const compactCandidate = `${cleanPrefix}/${paddedSeq}/${compactFy}`;
  if (compactCandidate.length <= 16) {
    return { documentNumber: compactCandidate, financialYear };
  }

  // Last-resort trim of prefix while preserving FY & sequence uniqueness
  const maxPrefixLen = Math.max(1, 16 - (compactFy.length + paddedSeq.length + 2));
  const trimmedPrefix = cleanPrefix.slice(0, maxPrefixLen);
  return { documentNumber: `${trimmedPrefix}/${paddedSeq}/${compactFy}`, financialYear };
}

/**
 * Convert an invoice number like "N3D/001/2026-27" into a safe PDF filename "N3D_001_2026-27.pdf".
 */
export function formatInvoiceAttachmentFilename(documentNumber?: string | null): string {
  const base = String(documentNumber || 'INVOICE')
    .trim()
    .replace(/\//g, '_')
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${base || 'INVOICE'}.pdf`;
}

/**
 * Normalize verified Cashfree / offline payment methods into exact display labels.
 * Never fabricates UPI for non-UPI payments.
 */
export function formatDisplayPaymentMethod(raw?: string | null): string {
  const clean = String(raw || '').trim();
  if (!clean) return 'Not Recorded';
  const upper = clean.toUpperCase().replace(/[\s-]+/g, '_');
  const map: Record<string, string> = {
    UPI: 'UPI',
    UPI_OFFLINE: 'UPI',
    UPI_QR: 'UPI',
    CREDIT_CARD: 'Credit Card',
    CC: 'Credit Card',
    DEBIT_CARD: 'Debit Card',
    DC: 'Debit Card',
    CARD: 'Card',
    CARD_POS: 'Card (POS)',
    PREPAID_CARD: 'Prepaid Card',
    NET_BANKING: 'Net Banking',
    NETBANKING: 'Net Banking',
    NB: 'Net Banking',
    APP: 'Wallet',
    WALLET: 'Wallet',
    PAY_LATER: 'Pay Later',
    PAYLATER: 'Pay Later',
    EMI: 'EMI',
    BANK_TRANSFER: 'Bank Transfer',
    NEFT_RTGS_IMPS: 'Bank Transfer',
    CASH: 'Cash',
    CHEQUE: 'Cheque',
    COD: 'Cash on Delivery',
    CASH_ON_DELIVERY: 'Cash on Delivery',
    CASHFREE: 'Cashfree',
    ONLINE: 'Online',
    RAZORPAY: 'Razorpay',
    OTHER: 'Other'
  };
  if (map[upper]) return map[upper];
  // Title-case unknown method strings gracefully
  return upper
    .split('_')
    .filter(Boolean)
    .map((w) => w.charAt(0) + w.slice(1).toLowerCase())
    .join(' ');
}

export type SupplierRegistrationType = 'REGULAR' | 'COMPOSITION' | 'UNREGISTERED' | 'SEZ';
export type InvoiceDocumentType =
  | 'TAX_INVOICE'
  | 'BILL_OF_SUPPLY'
  | 'COMMERCIAL_INVOICE'
  | 'INVOICE_CUM_BILL_OF_SUPPLY';

export function resolveSupplierRegistrationType(settings: {
  gstin?: string | null;
  registrationType?: string | null;
}): SupplierRegistrationType {
  const explicit = String(settings?.registrationType || '').trim().toUpperCase();
  const hasGstin = Boolean(String(settings?.gstin || '').trim());
  if (!hasGstin) return 'UNREGISTERED';
  if (explicit === 'COMPOSITION' || explicit === 'SEZ' || explicit === 'REGULAR' || explicit === 'UNREGISTERED') {
    return explicit as SupplierRegistrationType;
  }
  return 'REGULAR';
}

export interface DocumentClassificationResult {
  documentType: InvoiceDocumentType;
  canCollectGst: boolean;
  sequenceSeries: 'INVOICE' | 'BILL_OF_SUPPLY' | 'COMMERCIAL_INVOICE';
  statutoryBasis: string;
}

/**
 * Classify invoice document type strictly based on supplier registration type & nature of supply.
 * - Unregistered supplier: NEVER issues GST Tax Invoice or GST Bill of Supply; issues Commercial Invoice / Sales Receipt.
 * - Composition dealer: issues Bill of Supply (Sec 31(3)(c)), NEVER collects GST.
 * - Regular/SEZ registered supplier:
 *     - Mixed taxable + exempt lines → Invoice-cum-Bill of Supply (Rule 46A CGST Rules)
 *     - Purely exempt/nil-rated supply (no taxable items) → Bill of Supply (Sec 31(3)(c))
 *     - Taxable supply (including zero-tax after 100% discount) → Tax Invoice (Sec 31(1))
 */
export function classifyInvoiceDocument(params: {
  registrationType: SupplierRegistrationType;
  hasGstin: boolean;
  items: Array<{ gstRate: number; taxableAmount: number; isShipping?: boolean }>;
  totalGstAmount: number;
}): DocumentClassificationResult {
  if (!params.hasGstin || params.registrationType === 'UNREGISTERED') {
    return {
      documentType: 'COMMERCIAL_INVOICE',
      canCollectGst: false,
      sequenceSeries: 'COMMERCIAL_INVOICE',
      statutoryBasis: 'Unregistered supplier cannot charge GST or issue a GST Tax Invoice / GST Bill of Supply.'
    };
  }

  if (params.registrationType === 'COMPOSITION') {
    return {
      documentType: 'BILL_OF_SUPPLY',
      canCollectGst: false,
      sequenceSeries: 'BILL_OF_SUPPLY',
      statutoryBasis: 'Composition taxable person issues Bill of Supply under Sec. 31(3)(c) CGST Act and cannot collect GST.'
    };
  }

  const productLines = params.items.filter((i) => !i.isShipping && Number(i.taxableAmount) >= 0);
  const hasTaxableLines = productLines.some((i) => Number(i.gstRate || 0) > 0);
  const hasExemptLines = productLines.some((i) => Number(i.gstRate || 0) === 0);

  if (hasTaxableLines && hasExemptLines) {
    return {
      documentType: 'INVOICE_CUM_BILL_OF_SUPPLY',
      canCollectGst: true,
      sequenceSeries: 'INVOICE',
      statutoryBasis: 'Rule 46A CGST Rules: single document for registered supplier making taxable and exempt supplies.'
    };
  }

  if (!hasTaxableLines && hasExemptLines && Number(params.totalGstAmount || 0) === 0) {
    return {
      documentType: 'BILL_OF_SUPPLY',
      canCollectGst: true,
      sequenceSeries: 'BILL_OF_SUPPLY',
      statutoryBasis: 'Sec. 31(3)(c) CGST Act: Bill of Supply issued for exclusively exempt/nil-rated supplies.'
    };
  }

  return {
    documentType: 'TAX_INVOICE',
    canCollectGst: true,
    sequenceSeries: 'INVOICE',
    statutoryBasis: 'Sec. 31(1) / Rule 46 CGST Rules: Tax Invoice for taxable outward supply by registered supplier.'
  };
}

export type PlaceOfSupplyRule =
  | 'STORE_PICKUP_ORIGIN'
  | 'GOODS_DELIVERY_LOCATION'
  | 'BILL_TO_SHIP_TO_RECIPIENT'
  | 'SERVICES_RECIPIENT_LOCATION'
  | 'SERVICES_PERFORMANCE_LOCATION';

export function resolvePlaceOfSupplyRule(params: {
  deliveryMethod: 'STORE_PICKUP' | 'HOME_DELIVERY';
  supplierState: string;
  shippingState?: string | null;
  billingState?: string | null;
  isB2B?: boolean;
  isServiceOnly?: boolean;
}): { state: string; stateCode: string | null; rule: PlaceOfSupplyRule } {
  const sup = formatIndianStateDisplay(params.supplierState, 'Telangana');
  if (params.deliveryMethod === 'STORE_PICKUP') {
    return { state: sup, stateCode: getGstStateCode(sup), rule: 'STORE_PICKUP_ORIGIN' };
  }
  if (params.isServiceOnly) {
    const recipient = formatIndianStateDisplay(params.billingState || params.shippingState || sup, sup);
    return {
      state: recipient,
      stateCode: getGstStateCode(recipient),
      rule: params.isB2B ? 'SERVICES_RECIPIENT_LOCATION' : 'SERVICES_PERFORMANCE_LOCATION'
    };
  }
  const shipNorm = String(params.shippingState || '').trim().toLowerCase();
  const billNorm = String(params.billingState || '').trim().toLowerCase();
  // Bill-to / Ship-to (Sec. 10(1)(b) IGST Act): when registered B2B buyer directs delivery to another address
  if (params.isB2B && billNorm && shipNorm && billNorm !== shipNorm) {
    const billState = formatIndianStateDisplay(params.billingState, sup);
    return { state: billState, stateCode: getGstStateCode(billState), rule: 'BILL_TO_SHIP_TO_RECIPIENT' };
  }
  const dest = formatIndianStateDisplay(params.shippingState || params.billingState || sup, sup);
  return { state: dest, stateCode: getGstStateCode(dest), rule: 'GOODS_DELIVERY_LOCATION' };
}

export interface EInvoiceApplicabilityResult {
  eInvoiceRequired: boolean;
  eWayBillCheckRequired: boolean;
  status: 'NOT_APPLICABLE' | 'REQUIRED_PENDING_IRP' | 'NOT_CONFIGURED';
  reason: string;
}

export function evaluateEInvoiceApplicability(
  settings: {
    gstin?: string | null;
    registrationType?: string | null;
    aggregateAnnualTurnoverInr?: number | string | null;
    eInvoiceApplicable?: boolean;
    eInvoiceThresholdInr?: number | string | null;
    eWayBillThresholdInr?: number | string | null;
  },
  doc: { supplyType: string; totalAmount: number; invoiceType?: string; isServiceOnly?: boolean }
): EInvoiceApplicabilityResult {
  const threshold = Number(settings.eInvoiceThresholdInr ?? 50000000) || 50000000;
  const eWayThreshold = Number(settings.eWayBillThresholdInr ?? 50000) || 50000;
  const turnover = Number(settings.aggregateAnnualTurnoverInr ?? 0) || 0;
  const regType = resolveSupplierRegistrationType(settings);
  const isB2b = String(doc.supplyType || '').toUpperCase() === 'B2B';
  const eWayBillCheckRequired =
    regType !== 'UNREGISTERED' && !doc.isServiceOnly && Number(doc.totalAmount || 0) >= eWayThreshold;

  if (regType === 'UNREGISTERED' || regType === 'COMPOSITION') {
    return {
      eInvoiceRequired: false,
      eWayBillCheckRequired: false,
      status: 'NOT_APPLICABLE',
      reason: `Supplier registration type (${regType}) is outside e-invoicing mandate.`
    };
  }

  const exceedsThreshold = Boolean(settings.eInvoiceApplicable) || turnover > threshold;
  if (exceedsThreshold && isB2b && doc.invoiceType !== 'COMMERCIAL_INVOICE') {
    return {
      eInvoiceRequired: true,
      eWayBillCheckRequired,
      status: 'REQUIRED_PENDING_IRP',
      reason: 'E-invoicing (IRN & signed QR from authorized IRP/GSP) is marked applicable for this B2B document. Do not represent as IRP-validated until submitted through an authorized IRP.'
    };
  }

  return {
    eInvoiceRequired: false,
    eWayBillCheckRequired,
    status: 'NOT_APPLICABLE',
    reason: exceedsThreshold
      ? 'B2C supplies are outside current mandatory e-invoicing scope (IRN applies to B2B/exports).'
      : `Annual aggregate turnover does not exceed configured ₹${(threshold / 10000000).toFixed(2)} Cr threshold.`
  };
}

const ONES = [
  '',
  'One',
  'Two',
  'Three',
  'Four',
  'Five',
  'Six',
  'Seven',
  'Eight',
  'Nine',
  'Ten',
  'Eleven',
  'Twelve',
  'Thirteen',
  'Fourteen',
  'Fifteen',
  'Sixteen',
  'Seventeen',
  'Eighteen',
  'Nineteen'
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

function twoDigitsToWords(n: number): string {
  if (n < 20) return ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o ? `${TENS[t]} ${ONES[o]}` : TENS[t];
}

function threeDigitsToWords(n: number): string {
  const h = Math.floor(n / 100);
  const rem = n % 100;
  const parts: string[] = [];
  if (h > 0) parts.push(`${ONES[h]} Hundred`);
  if (rem > 0) parts.push(twoDigitsToWords(rem));
  return parts.join(' ');
}

export function integerToIndianWords(num: number): string {
  const n = Math.floor(Math.abs(num));
  if (n === 0) return 'Zero';
  const parts: string[] = [];
  let rem = n;

  const crore = Math.floor(rem / 10000000);
  rem %= 10000000;
  if (crore > 0) parts.push(`${integerToIndianWords(crore)} Crore`);

  const lakh = Math.floor(rem / 100000);
  rem %= 100000;
  if (lakh > 0) parts.push(`${twoDigitsToWords(lakh)} Lakh`);

  const thousand = Math.floor(rem / 1000);
  rem %= 1000;
  if (thousand > 0) parts.push(`${twoDigitsToWords(thousand)} Thousand`);

  if (rem > 0) parts.push(threeDigitsToWords(rem));

  return parts.join(' ').trim();
}

export function numberToIndianCurrencyWords(amount: number): string {
  const safe = Number.isFinite(amount) ? Math.abs(amount) : 0;
  const totalPaise = Math.round(safe * 100);
  const rupees = Math.floor(totalPaise / 100);
  const paise = totalPaise % 100;
  const rupeePart = `Rupees ${integerToIndianWords(rupees)}`;
  if (paise > 0) {
    return `${rupeePart} and ${twoDigitsToWords(paise)} Paise Only`;
  }
  return `${rupeePart} Only`;
}

/**
 * Neutralize CSV formula injection (Excel/Sheets leading =, +, -, @, \t, \r)
 */
export function csvEscapeCell(value: unknown): string {
  let str = value === null || value === undefined ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
