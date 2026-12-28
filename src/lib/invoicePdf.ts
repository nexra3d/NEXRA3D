/**
 * Official NEXRA 3D Invoice PDF Generator — Exact Reference Format (N3D/001/2026-27)
 *
 * Matches the authoritative reference PDF geometry (595.32 × 841.92 pt, thin 0.48 pt black borders,
 * original NEXRA 3D logo, Times New Roman metric-compatible LiberationSerif + NotoSerif ₹ glyph).
 *
 * Supports:
 * - TAX_INVOICE, BILL_OF_SUPPLY, COMMERCIAL_INVOICE, INVOICE_CUM_BILL_OF_SUPPLY,
 *   CREDIT_NOTE (GST Credit Note), COMMERCIAL_CREDIT_NOTE
 * - Inter-state grouped IGST (% | Amount) & Intra-state grouped CGST (% | Amount) + SGST (% | Amount)
 * - Multiple HSN/SAC codes, multiple GST rates, rate-wise summary rows, delivery charges, discounts
 * - Spacious single-item layout matching reference & automatic multi-page pagination with repeating headers
 * - Actual payment date, actual verified payment method & amount received (supports multiple payments / unpaid)
 * - Optional admin-configured signature image (never fabricates signatures, IRNs, or government QR codes)
 * - Diagonal `SAMPLE / NOT A TAX INVOICE` watermark when `isSample` is true
 */

import PDFDocument from 'pdfkit';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export interface PdfSupplierInfo {
  legalName: string;
  tradeName?: string | null;
  registrationType?: string | null;
  gstin?: string | null;
  pan?: string | null;
  state: string;
  stateCode?: string | null;
  addressLine1: string;
  addressLine2?: string | null;
  city: string;
  pincode: string;
  country?: string;
  phone?: string | null;
  email?: string | null;
  website?: string | null;
  bankName?: string | null;
  bankAccountNumber?: string | null;
  bankIfsc?: string | null;
  bankBranch?: string | null;
  upiId?: string | null;
  termsAndConditions?: string | null;
  declarationText?: string | null;
  authorizedSignatoryName?: string | null;
  signatoryDesignation?: string | null;
  signatureImageUrl?: string | null;
  companyBannerTitle?: string | null;
  signatoryCompanyLine?: string | null;
  signatoryBrandLine?: string | null;
  templateVersion?: string | null;
}

export interface PdfCustomerInfo {
  name: string;
  legalName?: string | null;
  billingType: 'B2B' | 'B2C';
  gstin?: string | null;
  email?: string | null;
  phone?: string | null;
  billingAddress?: string | null;
  shippingAddress?: string | null;
  billingState?: string | null;
  shippingState?: string | null;
}

export interface PdfLineItem {
  name: string;
  description?: string | null;
  hsnSacCode?: string | null;
  quantity: number;
  unit?: string;
  unitPrice: number;
  grossAmount: number;
  discountAmount: number;
  taxableAmount: number;
  gstRate: number;
  cgstRate: number;
  cgstAmount: number;
  sgstRate: number;
  sgstAmount: number;
  igstRate: number;
  igstAmount: number;
  cessRate?: number;
  cessAmount?: number;
  totalGstAmount: number;
  lineTotal: number;
  isShipping?: boolean;
}

export interface PdfHsnSummaryRow {
  hsnSacCode: string;
  gstRate: number;
  taxableAmount: number;
  cgstRate: number;
  cgstAmount: number;
  sgstRate: number;
  sgstAmount: number;
  igstRate: number;
  igstAmount: number;
  cessAmount?: number;
  totalTaxAmount: number;
}

export interface PdfPaymentEntry {
  date?: Date | string | null;
  method: string;
  amount: number;
  reference?: string | null;
}

export type PdfDocumentKind =
  | 'TAX_INVOICE'
  | 'BILL_OF_SUPPLY'
  | 'COMMERCIAL_INVOICE'
  | 'INVOICE_CUM_BILL_OF_SUPPLY'
  | 'CREDIT_NOTE'
  | 'COMMERCIAL_CREDIT_NOTE';

export interface GstPdfDocumentData {
  documentKind: PdfDocumentKind;
  documentNumber: string;
  financialYear: string;
  issueDate: Date | string;
  originalInvoiceNumber?: string | null;
  originalInvoiceDate?: Date | string | null;
  creditNoteReason?: string | null;
  creditNoteReasonDetails?: string | null;
  refundReference?: string | null;
  referenceOrderNumber?: string | null;
  referenceQuotationNo?: string | null;
  paymentReference?: string | null;
  paymentMethod?: string | null;
  paymentVerificationSource?: string | null;
  paymentDate?: Date | string | null;
  paymentStatus?: 'PAID' | 'UNPAID' | 'PARTIAL' | null;
  paymentEntries?: PdfPaymentEntry[];
  totalReceivedAmount?: number | null;
  balanceDueAmount?: number | null;
  supplyType: 'B2B' | 'B2C';
  reverseCharge?: boolean;
  placeOfSupplyState: string;
  placeOfSupplyCode?: string | null;
  placeOfSupplyRule?: string | null;
  shippingTaxTreatment?: string | null;
  eInvoiceStatus?: string | null;
  isIntraState: boolean;
  gstMode: string;
  isSample?: boolean;
  supplier: PdfSupplierInfo;
  customer: PdfCustomerInfo;
  items: PdfLineItem[];
  hsnSummary: PdfHsnSummaryRow[];
  subtotalAmount: number;
  discountAmount: number;
  deliveryCharges: number;
  deliverySacCode?: string | null;
  deliveryGstRate?: number;
  deliveryGstAmount?: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  cessAmount?: number;
  totalGstAmount: number;
  roundOffAmount?: number;
  totalAmount: number;
  amountInWords: string;
  notes?: string | null;
}

// ---------------------------------------------------------------------------
// Reference PDF geometry constants (N3D_001_2026-27.pdf: 595.32 x 841.92 pt)
// ---------------------------------------------------------------------------
const PAGE_WIDTH = 595.32;
const PAGE_HEIGHT = 841.92;
const BOX_LEFT = 28.20;
const BOX_RIGHT = 566.76;
const BOX_WIDTH = BOX_RIGHT - BOX_LEFT; // 538.56 pt
const BOX_TOP = 34.20;
const LINE_WIDTH = 0.48;

const HEADER_BOTTOM = 179.66;
const PARTY_DIVIDER_X = 303.05;
const SUMMARY_DIVIDER_X = 327.91;
const SUMMARY_VAL_X = 448.06;
const GAP_HEIGHT = 14.28;
const TABLE_HEADER_ROW1_H = 19.56;
const TABLE_HEADER_ROW2_H = 21.14;
const TABLE_HEADER_TOTAL_H = TABLE_HEADER_ROW1_H + TABLE_HEADER_ROW2_H; // 40.70 pt
const MIN_TABLE_BODY_H = 140.76;
const MIN_SUMMARY_ROW_H = 81.63;
const PAY_HEADER_H = 19.44;
const PAY_BODY_H = 63.84;
const MAX_BODY_BOTTOM_Y = 752.14;

function fmtNumFixed(n: number | string | null | undefined): string {
  const v = Number(n || 0);
  const safe = Number.isFinite(v) ? v : 0;
  return safe.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtNumCompact(n: number | string | null | undefined): string {
  const v = Number(n || 0);
  const safe = Number.isFinite(v) ? v : 0;
  const roundedPaise = Math.round(safe * 100);
  if (roundedPaise % 100 === 0) {
    return (roundedPaise / 100).toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
  }
  return (roundedPaise / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtRate(r: number | string | null | undefined): string {
  const v = Number(r || 0);
  if (!Number.isFinite(v)) return '0';
  return Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/\.?0+$/, '');
}

/**
 * Formats dates strictly in DD-MM-YYYY using IST (+05:30) as required by the reference invoice.
 */
function fmtDateDdMmYyyy(d: Date | string | null | undefined): string {
  if (!d) return '-';
  const dt = d instanceof Date ? d : new Date(d);
  if (isNaN(dt.getTime())) return '-';
  const ist = new Date(dt.getTime() + 5.5 * 60 * 60 * 1000);
  const dd = String(ist.getUTCDate()).padStart(2, '0');
  const mm = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = ist.getUTCFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

function resolveLogoBuffer(): Buffer | null {
  try {
    const candidates = [
      path.resolve(process.cwd(), 'src/assets/invoice/nexra3d_invoice_logo.png'),
      path.resolve(process.cwd(), 'public/assets/aistudio/Nexra_3D_logo_68e61069.jpeg'),
      path.resolve(process.cwd(), 'dist/assets/aistudio/Nexra_3D_logo_68e61069.jpeg')
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) return fs.readFileSync(p);
    }
  } catch {
    // Graceful text-only fallback
  }
  return null;
}

function resolveSignatureBuffer(signatureImageUrl?: string | null): Buffer | null {
  if (!signatureImageUrl) return null;
  const trimmed = String(signatureImageUrl).trim();
  if (!trimmed) return null;
  try {
    // Support data:image/png;base64,... or data:image/jpeg;base64,...
    const dataMatch = trimmed.match(/^data:image\/(?:png|jpeg|jpg);base64,([A-Za-z0-9+/=\s]+)$/i);
    if (dataMatch) {
      return Buffer.from(dataMatch[1].replace(/\s+/g, ''), 'base64');
    }
    // Support safe local relative asset paths inside project root
    if (!/^https?:/i.test(trimmed) && !trimmed.includes('..')) {
      const cleaned = trimmed.replace(/^\/+/, '');
      const candidates = [
        path.resolve(process.cwd(), cleaned),
        path.resolve(process.cwd(), 'public', cleaned)
      ];
      for (const p of candidates) {
        if (fs.existsSync(p) && fs.statSync(p).isFile()) {
          return fs.readFileSync(p);
        }
      }
    }
  } catch {
    return null;
  }
  return null;
}

interface FontSet {
  serifRegular: string;
  serifBold: string;
  rupeeRegular: string;
  rupeeBold: string;
  hasRupeeGlyph: boolean;
}

function resolveInvoiceFonts(): FontSet {
  const libReg = [
    path.resolve(process.cwd(), 'src/assets/fonts/LiberationSerif-Regular.ttf'),
    '/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf'
  ].find((p) => fs.existsSync(p));
  const libBold = [
    path.resolve(process.cwd(), 'src/assets/fonts/LiberationSerif-Bold.ttf'),
    '/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf'
  ].find((p) => fs.existsSync(p));
  const notoSerifReg = [
    path.resolve(process.cwd(), 'src/assets/fonts/NotoSerif-Regular.ttf'),
    '/usr/share/fonts/truetype/noto/NotoSerif-Regular.ttf'
  ].find((p) => fs.existsSync(p));
  const notoSerifBold = [
    path.resolve(process.cwd(), 'src/assets/fonts/NotoSerif-Bold.ttf'),
    '/usr/share/fonts/truetype/noto/NotoSerif-Bold.ttf'
  ].find((p) => fs.existsSync(p));
  const notoSansReg = [
    path.resolve(process.cwd(), 'src/assets/fonts/NotoSans-Regular.ttf'),
    '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf'
  ].find((p) => fs.existsSync(p));
  const notoSansBold = [
    path.resolve(process.cwd(), 'src/assets/fonts/NotoSans-Bold.ttf'),
    '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf'
  ].find((p) => fs.existsSync(p));

  const rupeeRegPath = notoSerifReg || notoSansReg || '';
  const rupeeBoldPath = notoSerifBold || notoSansBold || '';
  const serifRegPath = libReg || notoSerifReg || '';
  const serifBoldPath = libBold || notoSerifBold || '';

  return {
    serifRegular: serifRegPath,
    serifBold: serifBoldPath,
    rupeeRegular: rupeeRegPath,
    rupeeBold: rupeeBoldPath,
    hasRupeeGlyph: Boolean(rupeeRegPath && rupeeBoldPath)
  };
}

function getDocumentHeading(kind: PdfDocumentKind): {
  title: string;
  isCreditNote: boolean;
  isNonGst: boolean;
  numberLabel: string;
  dateLabel: string;
  footerLabel: string;
} {
  switch (kind) {
    case 'BILL_OF_SUPPLY':
      return {
        title: 'BILL OF SUPPLY',
        isCreditNote: false,
        isNonGst: true,
        numberLabel: 'Bill No',
        dateLabel: 'Date',
        footerLabel: 'This is a computer-generated bill of supply'
      };
    case 'COMMERCIAL_INVOICE':
      return {
        title: 'COMMERCIAL INVOICE',
        isCreditNote: false,
        isNonGst: true,
        numberLabel: 'Invoice No',
        dateLabel: 'Invoice Date',
        footerLabel: 'This is a computer-generated commercial invoice'
      };
    case 'INVOICE_CUM_BILL_OF_SUPPLY':
      return {
        title: 'INVOICE-CUM-BILL OF SUPPLY',
        isCreditNote: false,
        isNonGst: false,
        numberLabel: 'Invoice No',
        dateLabel: 'Invoice Date',
        footerLabel: 'This is a computer-generated invoice'
      };
    case 'CREDIT_NOTE':
      return {
        title: 'CREDIT NOTE',
        isCreditNote: true,
        isNonGst: false,
        numberLabel: 'Credit Note No',
        dateLabel: 'Credit Note Date',
        footerLabel: 'This is a computer-generated credit note'
      };
    case 'COMMERCIAL_CREDIT_NOTE':
      return {
        title: 'COMMERCIAL CREDIT NOTE',
        isCreditNote: true,
        isNonGst: true,
        numberLabel: 'Credit Note No',
        dateLabel: 'Credit Note Date',
        footerLabel: 'This is a computer-generated credit note'
      };
    case 'TAX_INVOICE':
    default:
      return {
        title: 'TAX INVOICE',
        isCreditNote: false,
        isNonGst: false,
        numberLabel: 'Invoice No',
        dateLabel: 'Invoice Date',
        footerLabel: 'This is a computer-generated invoice'
      };
  }
}

interface TableColumn {
  key: string;
  label: string;
  subLabel?: string;
  x: number;
  w: number;
  align: 'left' | 'center' | 'right';
}

function buildColumns(isIntraState: boolean): {
  cols: TableColumn[];
  taxGroups: Array<{ label: string; x: number; w: number }>;
} {
  if (!isIntraState) {
    // Exact X coordinates from N3D_001_2026-27.pdf
    const cols: TableColumn[] = [
      { key: 'sl', label: 'Sl\nNo', x: 28.20, w: 28.20, align: 'center' },
      { key: 'name', label: 'Name of Product / Service', x: 56.40, w: 143.33, align: 'left' },
      { key: 'hsn', label: 'HSN /\nSAC', x: 199.73, w: 54.84, align: 'center' },
      { key: 'qty', label: 'Qty', x: 254.57, w: 30.12, align: 'center' },
      { key: 'rate', label: 'Rate', x: 284.69, w: 59.54, align: 'right' },
      { key: 'taxable', label: 'Taxable\nValue', x: 344.23, w: 72.36, align: 'right' },
      { key: 'igstPct', label: '%', x: 416.59, w: 30.87, align: 'center' },
      { key: 'igstAmt', label: 'Amount', x: 447.46, w: 57.48, align: 'right' },
      { key: 'total', label: 'Total', x: 504.94, w: 61.82, align: 'right' }
    ];
    return {
      cols,
      taxGroups: [{ label: 'IGST', x: 416.59, w: 88.35 }]
    };
  }

  // Intra-state layout matching the exact same 538.56 pt box and grouped header style
  const defs: Array<{ key: string; label: string; w: number; align: 'left' | 'center' | 'right' }> = [
    { key: 'sl', label: 'Sl\nNo', w: 24.00, align: 'center' },
    { key: 'name', label: 'Name of Product / Service', w: 129.56, align: 'left' },
    { key: 'hsn', label: 'HSN /\nSAC', w: 46.00, align: 'center' },
    { key: 'qty', label: 'Qty', w: 24.00, align: 'center' },
    { key: 'rate', label: 'Rate', w: 52.00, align: 'right' },
    { key: 'taxable', label: 'Taxable\nValue', w: 59.00, align: 'right' },
    { key: 'cgstPct', label: '%', w: 24.00, align: 'center' },
    { key: 'cgstAmt', label: 'Amount', w: 49.00, align: 'right' },
    { key: 'sgstPct', label: '%', w: 24.00, align: 'center' },
    { key: 'sgstAmt', label: 'Amount', w: 49.00, align: 'right' },
    { key: 'total', label: 'Total', w: 58.00, align: 'right' }
  ];
  let cx = BOX_LEFT;
  const cols: TableColumn[] = defs.map((d) => {
    const c: TableColumn = { ...d, x: cx };
    cx += d.w;
    return c;
  });
  return {
    cols,
    taxGroups: [
      { label: 'CGST', x: cols[6].x, w: cols[6].w + cols[7].w },
      { label: 'SGST', x: cols[8].x, w: cols[8].w + cols[9].w }
    ]
  };
}

function buildCompanyBannerText(supplier: PdfSupplierInfo): string {
  if (supplier.companyBannerTitle && supplier.companyBannerTitle.trim()) {
    return supplier.companyBannerTitle.trim();
  }
  const trade = String(supplier.tradeName || 'NEXRA 3D').trim();
  const legal = String(supplier.legalName || '').trim();
  if (legal && trade && legal.toUpperCase() !== trade.toUpperCase()) {
    return `${trade.toUpperCase()} (A BRAND OF ${legal.toUpperCase()} )`;
  }
  return (trade || legal || 'NEXRA 3D').toUpperCase();
}

function buildSellerAddressLines(supplier: PdfSupplierInfo): string[] {
  const lines: string[] = [];
  if (supplier.addressLine1) {
    const parts = supplier.addressLine1.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    lines.push(...parts);
  }
  if (supplier.addressLine2 && supplier.addressLine2.trim()) {
    const parts = supplier.addressLine2.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    lines.push(...parts);
  }
  const stateShort =
    supplier.state?.toLowerCase() === 'telangana'
      ? 'TG'
      : supplier.stateCode
      ? supplier.state
      : supplier.state || '';
  const cityPin = `${supplier.city || ''}${supplier.pincode ? ` – ${supplier.pincode}` : ''}${stateShort ? ` (${stateShort})` : ''}`.trim();
  if (cityPin) lines.push(cityPin);
  return lines;
}

function buildBuyerLines(customer: PdfCustomerInfo): Array<{ text: string; bold?: boolean }> {
  const out: Array<{ text: string; bold?: boolean }> = [];
  const primaryName = String(customer.legalName || customer.name || '').trim();
  if (primaryName) out.push({ text: primaryName, bold: true });
  if (customer.legalName && customer.name && customer.legalName.trim() !== customer.name.trim()) {
    out.push({ text: `Attn: ${customer.name.trim()}` });
  }
  if (customer.billingAddress && customer.billingAddress.trim()) {
    out.push({ text: customer.billingAddress.trim() });
  }
  if (customer.billingState && (!customer.billingAddress || !customer.billingAddress.toLowerCase().includes(customer.billingState.toLowerCase()))) {
    out.push({ text: customer.billingState.trim() });
  }
  if (customer.gstin && customer.gstin.trim()) {
    out.push({ text: `GSTIN/UIN: ${customer.gstin.trim()}`, bold: true });
  }
  if (customer.phone && customer.phone.trim()) {
    out.push({ text: `Phone: ${customer.phone.trim()}` });
  }
  if (customer.email && customer.email.trim()) {
    out.push({ text: `Email: ${customer.email.trim()}` });
  }
  if (
    customer.shippingAddress &&
    customer.shippingAddress.trim() &&
    customer.shippingAddress.trim() !== (customer.billingAddress || '').trim()
  ) {
    out.push({ text: `Delivery To: ${customer.shippingAddress.trim()}` });
  }
  return out;
}

function buildTaxSummaryLines(data: GstPdfDocumentData, isNonGst: boolean): Array<{ label: string; amount: number; bold?: boolean; suffix?: string }> {
  const lines: Array<{ label: string; amount: number; bold?: boolean; suffix?: string }> = [];

  lines.push({ label: 'Sub Total', amount: data.taxableAmount, suffix: '/-' });

  if (Number(data.discountAmount || 0) > 0 && Number(data.subtotalAmount || 0) > Number(data.taxableAmount || 0)) {
    // Only show Discount row if items subtotal wasn't already net of discount (keep Sub Total = taxable matching reference)
  }

  if (!isNonGst && Number(data.totalGstAmount || 0) >= 0) {
    // Group by non-zero GST rate to support single-rate (exact reference style) AND multi-rate orders
    const rateMap = new Map<number, { cgst: number; sgst: number; igst: number }>();
    const summaryRows = Array.isArray(data.hsnSummary) && data.hsnSummary.length > 0 ? data.hsnSummary : [];
    if (summaryRows.length > 0) {
      for (const row of summaryRows) {
        const rate = Number(row.gstRate || 0);
        if (rate <= 0 && Number(row.totalTaxAmount || 0) === 0) continue;
        const entry = rateMap.get(rate) || { cgst: 0, sgst: 0, igst: 0 };
        entry.cgst += Number(row.cgstAmount || 0);
        entry.sgst += Number(row.sgstAmount || 0);
        entry.igst += Number(row.igstAmount || 0);
        rateMap.set(rate, entry);
      }
    }
    const sortedRates = Array.from(rateMap.keys()).sort((a, b) => a - b);

    if (sortedRates.length === 0) {
      if (data.isIntraState) {
        if (data.cgstAmount > 0) lines.push({ label: 'CGST', amount: data.cgstAmount, suffix: '/-' });
        if (data.sgstAmount > 0) lines.push({ label: 'SGST', amount: data.sgstAmount, suffix: '/-' });
      } else if (data.igstAmount > 0) {
        lines.push({ label: 'IGST', amount: data.igstAmount, suffix: '/-' });
      }
    } else {
      for (const r of sortedRates) {
        const e = rateMap.get(r)!;
        if (data.isIntraState) {
          lines.push({ label: `CGST ${fmtRate(r / 2)}%`, amount: e.cgst, suffix: '/-' });
          lines.push({ label: `SGST ${fmtRate(r / 2)}%`, amount: e.sgst, suffix: '/-' });
        } else {
          lines.push({ label: `IGST ${fmtRate(r)}%`, amount: e.igst, suffix: '/-' });
        }
      }
    }
  }

  if (Math.abs(Number(data.roundOffAmount || 0)) >= 0.005) {
    lines.push({ label: 'Round Off', amount: Number(data.roundOffAmount || 0) });
  }

  lines.push({ label: 'Total', amount: data.totalAmount, bold: true, suffix: '/-' });
  return lines;
}

export async function generateGstDocumentPdf(
  data: GstPdfDocumentData
): Promise<{ buffer: Buffer; sha256: string; sizeBytes: number }> {
  const heading = getDocumentHeading(data.documentKind);
  const fonts = resolveInvoiceFonts();

  const useLibRegular = Boolean(fonts.serifRegular);
  const useLibBold = Boolean(fonts.serifBold);
  const FONT_REGULAR = useLibRegular ? 'SerifRegular' : 'Times-Roman';
  const FONT_BOLD = useLibBold ? 'SerifBold' : 'Times-Bold';
  const FONT_RUPEE_REG = fonts.hasRupeeGlyph ? 'RupeeRegular' : FONT_REGULAR;
  const FONT_RUPEE_BOLD = fonts.hasRupeeGlyph ? 'RupeeBold' : FONT_BOLD;
  const CURRENCY = fonts.hasRupeeGlyph ? '₹' : 'Rs.';

  const doc = new PDFDocument({
    size: [PAGE_WIDTH, PAGE_HEIGHT],
    margin: 0,
    bufferPages: true,
    info: {
      Title: `${data.isSample ? '[SAMPLE] ' : ''}${heading.title} ${data.documentNumber} - ${data.supplier.legalName}`,
      Author: data.supplier.legalName,
      Subject: `${heading.title} for ${data.customer.legalName || data.customer.name}`
    }
  });

  if (useLibRegular) doc.registerFont('SerifRegular', fonts.serifRegular);
  if (useLibBold) doc.registerFont('SerifBold', fonts.serifBold);
  if (fonts.hasRupeeGlyph) {
    doc.registerFont('RupeeRegular', fonts.rupeeRegular);
    doc.registerFont('RupeeBold', fonts.rupeeBold);
  }

  const chunks: Buffer[] = [];
  const pdfPromise = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const drawHLine = (x1: number, x2: number, y: number, lw = LINE_WIDTH) => {
    doc.save().strokeColor('#000000').lineWidth(lw).moveTo(x1, y).lineTo(x2, y).stroke().restore();
  };
  const drawVLine = (x: number, y1: number, y2: number, lw = LINE_WIDTH) => {
    doc.save().strokeColor('#000000').lineWidth(lw).moveTo(x, y1).lineTo(x, y2).stroke().restore();
  };

  /**
   * Draws an inline rupee currency string with exact Times New Roman digits and NotoSerif ₹ glyph.
   * Aligns cleanly within [x, x + width].
   */
  const drawMoney = (
    numText: string,
    x: number,
    y: number,
    width: number,
    fontSize: number,
    opts: { bold?: boolean; align?: 'left' | 'right' | 'center'; suffix?: string; negative?: boolean } = {}
  ) => {
    const mainFont = opts.bold ? FONT_BOLD : FONT_REGULAR;
    const symFont = opts.bold ? FONT_RUPEE_BOLD : FONT_RUPEE_REG;
    const sign = opts.negative ? '-' : '';
    const spaceAfter = ' ';
    const tail = `${spaceAfter}${numText}${opts.suffix || ''}`;

    doc.font(symFont).fontSize(fontSize);
    const symW = doc.widthOfString(`${sign}${CURRENCY}`);
    doc.font(mainFont).fontSize(fontSize);
    const tailW = doc.widthOfString(tail);
    const totalW = symW + tailW;

    let startX = x;
    if (opts.align === 'right') {
      startX = x + width - totalW;
    } else if (opts.align === 'center') {
      startX = x + (width - totalW) / 2;
    }

    doc.fillColor('#000000');
    doc.font(symFont).fontSize(fontSize).text(`${sign}${CURRENCY}`, startX, y, { lineBreak: false });
    doc.font(mainFont).fontSize(fontSize).text(tail, startX + symW, y, { lineBreak: false });
  };

  // =========================================================================
  // 1. HEADER BOX (y = 34.20 to 179.66)
  // =========================================================================
  drawHLine(BOX_LEFT, BOX_RIGHT, BOX_TOP);
  drawVLine(BOX_LEFT, BOX_TOP, HEADER_BOTTOM);
  drawVLine(BOX_RIGHT, BOX_TOP, HEADER_BOTTOM);
  drawHLine(BOX_LEFT, BOX_RIGHT, HEADER_BOTTOM);

  const logoBuf = resolveLogoBuffer();
  if (logoBuf) {
    try {
      doc.image(logoBuf, 56.40, 36.25, { width: 115.75, height: 106.80 });
    } catch {
      // Fallback text logo
      doc.fillColor('#000000').font(FONT_BOLD).fontSize(20).text(data.supplier.tradeName || 'NEXRA 3D', 56, 72);
    }
  } else {
    doc.fillColor('#000000').font(FONT_BOLD).fontSize(20).text(data.supplier.tradeName || 'NEXRA 3D', 56, 72);
  }

  // Top-right document title ("TAX INVOICE" at 24pt Bold, scaled cleanly only for longer titles)
  const titleSize = heading.title.length > 20 ? 15.5 : heading.title.length > 14 ? 19.5 : 24;
  const titleY = heading.title.length > 20 ? 84 : 78;
  doc
    .fillColor('#000000')
    .font(FONT_BOLD)
    .fontSize(titleSize)
    .text(heading.title, 260, titleY, { width: BOX_RIGHT - 260 - 24, align: 'right', lineBreak: false });

  // Banner company line below logo & title
  const bannerText = buildCompanyBannerText(data.supplier);
  let bannerFontSize = 16.5;
  doc.font(FONT_BOLD).fontSize(bannerFontSize);
  while (bannerFontSize > 11 && doc.widthOfString(bannerText) > BOX_WIDTH - 24) {
    bannerFontSize -= 0.5;
    doc.fontSize(bannerFontSize);
  }
  doc
    .fillColor('#000000')
    .font(FONT_BOLD)
    .fontSize(bannerFontSize)
    .text(bannerText, BOX_LEFT + 8, 151.5, { width: BOX_WIDTH - 16, align: 'center', lineBreak: false });

  // =========================================================================
  // 2. SELLER & BUYER BOX (y = 179.66, min height = 145.47)
  // =========================================================================
  const partyTop = HEADER_BOTTOM;
  const sellerLeftX = BOX_LEFT + 5.64; // 33.84 exact reference text X
  const sellerTextW = PARTY_DIVIDER_X - sellerLeftX - 6;
  const buyerLeftX = PARTY_DIVIDER_X + 5.64; // 308.69 exact reference text X
  const buyerTextW = BOX_RIGHT - buyerLeftX - 6;

  const sellerAddrLines = buildSellerAddressLines(data.supplier);
  const buyerLines = buildBuyerLines(data.customer);

  const sellerInfoFont = 11.4;
  const sellerLeadGap = 5.0;

  let sellerHeightNeeded = 10 + 18 + 18; // top pad + "Sold By" + legalName
  doc.font(FONT_REGULAR).fontSize(sellerInfoFont);
  for (const ln of sellerAddrLines) {
    sellerHeightNeeded += doc.heightOfString(ln, { width: sellerTextW, lineGap: 1.5 }) + 2.5;
  }
  sellerHeightNeeded += 18; // GSTIN / Registration
  if (data.supplier.email) sellerHeightNeeded += 18;
  if (data.supplier.phone && !data.supplier.email) sellerHeightNeeded += 16;
  sellerHeightNeeded += 8;

  let buyerHeightNeeded = 10 + 18 + 6;
  for (const ln of buyerLines) {
    doc.font(ln.bold ? FONT_BOLD : FONT_REGULAR).fontSize(sellerInfoFont);
    buyerHeightNeeded += doc.heightOfString(ln.text, { width: buyerTextW, lineGap: 1.5 }) + 2.5;
  }
  buyerHeightNeeded += 8;

  const partyHeight = Math.max(145.47, Math.ceil(Math.max(sellerHeightNeeded, buyerHeightNeeded)));
  const partyBottom = partyTop + partyHeight;

  drawVLine(BOX_LEFT, partyTop, partyBottom);
  drawVLine(PARTY_DIVIDER_X, partyTop, partyBottom);
  drawVLine(BOX_RIGHT, partyTop, partyBottom);
  drawHLine(BOX_LEFT, BOX_RIGHT, partyBottom);

  // Draw Seller
  let sy = partyTop + 6;
  doc.fillColor('#000000').font(FONT_BOLD).fontSize(12).text('Sold By', sellerLeftX, sy, { width: sellerTextW });
  sy = doc.y + sellerLeadGap;
  doc.font(FONT_BOLD).fontSize(11.6).text(data.supplier.legalName || 'NEXRA 3D', sellerLeftX, sy, { width: sellerTextW });
  sy = doc.y + sellerLeadGap - 1;
  doc.font(FONT_REGULAR).fontSize(sellerInfoFont);
  for (const ln of sellerAddrLines) {
    doc.text(ln, sellerLeftX, sy, { width: sellerTextW, lineGap: 1.2 });
    sy = doc.y + 3.2;
  }
  if (data.supplier.gstin) {
    doc.font(FONT_BOLD).fontSize(sellerInfoFont).text('GSTIN/UIN: ', sellerLeftX, sy, { continued: true, width: sellerTextW });
    doc.font(FONT_REGULAR).text(data.supplier.gstin);
    sy = doc.y + 3.2;
  } else {
    doc.font(FONT_BOLD).fontSize(10.2).text('Registration: ', sellerLeftX, sy, { continued: true, width: sellerTextW });
    doc.font(FONT_REGULAR).text(data.supplier.registrationType || 'Unregistered');
    sy = doc.y + 3.2;
  }
  if (data.supplier.email) {
    doc.font(FONT_BOLD).fontSize(sellerInfoFont).text('Email: ', sellerLeftX, sy, { continued: true, width: sellerTextW });
    doc.font(FONT_REGULAR).text(data.supplier.email);
  } else if (data.supplier.phone) {
    doc.font(FONT_BOLD).fontSize(sellerInfoFont).text('Phone: ', sellerLeftX, sy, { continued: true, width: sellerTextW });
    doc.font(FONT_REGULAR).text(data.supplier.phone);
  }

  // Draw Buyer (Bill To)
  let by = partyTop + 26;
  doc.fillColor('#000000').font(FONT_BOLD).fontSize(12).text('Buyer (Bill To)', buyerLeftX, by, { width: buyerTextW });
  by = doc.y + 5;
  for (const ln of buyerLines) {
    doc.font(ln.bold ? FONT_BOLD : FONT_REGULAR).fontSize(sellerInfoFont).text(ln.text, buyerLeftX, by, {
      width: buyerTextW,
      lineGap: 1.2
    });
    by = doc.y + 2.5;
  }

  // =========================================================================
  // 3. INVOICE INFORMATION ROW (min h = 66.36)
  // =========================================================================
  const infoTop = partyBottom;
  const infoHeight = 66.36;
  const infoBottom = infoTop + infoHeight;

  drawVLine(BOX_LEFT, infoTop, infoBottom);
  drawVLine(PARTY_DIVIDER_X, infoTop, infoBottom);
  drawVLine(BOX_RIGHT, infoTop, infoBottom);
  drawHLine(BOX_LEFT, BOX_RIGHT, infoBottom);

  const infoLabelX = BOX_LEFT + 5.64; // 33.84
  const infoValX = 177.62; // exact reference value alignment
  const infoValW = PARTY_DIVIDER_X - infoValX - 6;

  const drawInfoLine = (label: string, value: string, yPos: number) => {
    doc.fillColor('#000000').font(FONT_BOLD).fontSize(11.6).text(label, infoLabelX, yPos, { width: 140, lineBreak: false });
    doc.font(FONT_REGULAR).fontSize(11.6).text(value, infoValX, yPos, { width: infoValW, lineBreak: false, ellipsis: true });
  };

  const refQuote =
    data.referenceQuotationNo ||
    (data.referenceOrderNumber ? String(data.referenceOrderNumber).slice(0, 20) : '-');

  drawInfoLine(heading.numberLabel, data.documentNumber, infoTop + 6);
  drawInfoLine(heading.dateLabel, fmtDateDdMmYyyy(data.issueDate), infoTop + 26.5);
  drawInfoLine('Reference/Quotation No', refQuote || '-', infoTop + 47);

  // Right side: Place of Supply  : Uttar Pradesh (09)
  const posDisplay = `${data.placeOfSupplyState}${data.placeOfSupplyCode ? ` (${data.placeOfSupplyCode})` : ''}`;
  const posY = heading.isCreditNote ? infoTop + 20 : infoTop + 26.5;
  doc
    .fillColor('#000000')
    .font(FONT_BOLD)
    .fontSize(11.6)
    .text('Place of Supply', buyerLeftX, posY, { width: 112, lineBreak: false });
  doc
    .font(FONT_REGULAR)
    .fontSize(11.6)
    .text(`: ${posDisplay}`, buyerLeftX + 125, posY, {
      width: BOX_RIGHT - (buyerLeftX + 125) - 4,
      lineBreak: false,
      ellipsis: true
    });

  if (heading.isCreditNote) {
    const rightColW = BOX_RIGHT - buyerLeftX - 6;
    doc
      .fillColor('#000000')
      .font(FONT_BOLD)
      .fontSize(9.2)
      .text(
        `Original Invoice: ${data.originalInvoiceNumber || '-'} (${fmtDateDdMmYyyy(data.originalInvoiceDate)})`,
        buyerLeftX,
        infoTop + 38,
        { width: rightColW, lineBreak: false, ellipsis: true }
      );
    if (data.creditNoteReason) {
      doc
        .font(FONT_REGULAR)
        .fontSize(9.2)
        .text(`Reason: ${data.creditNoteReason}`, buyerLeftX, infoTop + 51, {
          width: rightColW,
          lineBreak: false,
          ellipsis: true
        });
    }
  }

  // Blank strip between Invoice Info and Product Table (exact reference gap: 14.28 pt)
  const gapTop = infoBottom;
  const gapBottom = gapTop + GAP_HEIGHT;
  drawVLine(BOX_LEFT, gapTop, gapBottom);
  drawVLine(BOX_RIGHT, gapTop, gapBottom);

  // =========================================================================
  // 4. PRODUCT TABLE (with grouped IGST or CGST/SGST headers & pagination)
  // =========================================================================
  const { cols, taxGroups } = buildColumns(data.isIntraState);

  const drawTableHeader = (topY: number): number => {
    const midY = topY + TABLE_HEADER_ROW1_H;
    const botY = topY + TABLE_HEADER_TOTAL_H;

    drawHLine(BOX_LEFT, BOX_RIGHT, topY);
    drawHLine(BOX_LEFT, BOX_RIGHT, botY);

    // Sub-header split line ONLY across grouped tax columns
    for (const grp of taxGroups) {
      drawHLine(grp.x, grp.x + grp.w, midY);
    }

    // Vertical borders
    for (let i = 0; i < cols.length; i++) {
      const c = cols[i];
      // Skip the vertical divider between % and Amount inside the top half of the grouped header
      const isTaxSubDivider =
        (data.isIntraState && (c.key === 'cgstAmt' || c.key === 'sgstAmt')) ||
        (!data.isIntraState && c.key === 'igstAmt');
      drawVLine(c.x, isTaxSubDivider ? midY : topY, botY);
    }
    drawVLine(BOX_RIGHT, topY, botY);

    // Group titles (IGST / CGST / SGST)
    doc.fillColor('#000000').font(FONT_BOLD).fontSize(data.isIntraState ? 10 : 11);
    for (const grp of taxGroups) {
      doc.text(grp.label, grp.x + 2, topY + 4.5, { width: grp.w - 4, align: 'center', lineBreak: false });
    }

    // Column titles
    const headerFontSize = data.isIntraState ? 9.4 : 10.6;
    doc.font(FONT_BOLD).fontSize(headerFontSize);
    for (const c of cols) {
      if (c.key.endsWith('Pct') || c.key.endsWith('Amt')) {
        doc.text(c.label, c.x + 1, midY + 5, { width: c.w - 2, align: 'center', lineBreak: false });
      } else {
        const lines = c.label.split('\n');
        if (lines.length === 2) {
          doc.text(lines[0], c.x + 2, topY + 6.5, { width: c.w - 4, align: 'center', lineBreak: false });
          doc.text(lines[1], c.x + 2, topY + 22, { width: c.w - 4, align: 'center', lineBreak: false });
        } else {
          doc.text(c.label, c.x + 2, topY + 14.5, { width: c.w - 4, align: 'center', lineBreak: false });
        }
      }
    }

    return botY;
  };

  let tableBodyStartY = drawTableHeader(gapBottom);
  let y = tableBodyStartY;

  const drawVerticalGridForBody = (yStart: number, yEnd: number) => {
    for (const c of cols) {
      drawVLine(c.x, yStart, yEnd);
    }
    drawVLine(BOX_RIGHT, yStart, yEnd);
  };

  const reserveBottomBlockHeight = MIN_SUMMARY_ROW_H + PAY_HEADER_H + PAY_BODY_H;
  const maxYWithBottomBlock = MAX_BODY_BOTTOM_Y - reserveBottomBlockHeight; // ~587.03
  const maxYOverflowPage = PAGE_HEIGHT - 68; // ~773.92

  const isSingleShortItem = data.items.length === 1;
  const itemFontSize = data.isIntraState ? 9.2 : 10.4;
  const descFontSize = data.isIntraState ? 7.8 : 8.5;

  const itemsList = data.items.length > 0 ? data.items : [];

  for (let idx = 0; idx < itemsList.length; idx++) {
    const item = itemsList[idx];
    const nameCol = cols[1];
    const nameText = String(item.name || 'Item').trim();
    const descParts: string[] = [];
    if (item.description && String(item.description).trim()) {
      descParts.push(String(item.description).trim());
    }
    const descText = descParts.join(' • ');

    doc.font(FONT_REGULAR).fontSize(itemFontSize);
    const nameH = doc.heightOfString(nameText, { width: nameCol.w - 10, lineGap: 2 });
    let descH = 0;
    if (descText) {
      doc.font(FONT_REGULAR).fontSize(descFontSize);
      descH = doc.heightOfString(descText, { width: nameCol.w - 10, lineGap: 1.4 }) + 2.5;
    }

    const rowHeight = Math.max(
      isSingleShortItem ? MIN_TABLE_BODY_H : 28,
      Math.ceil(nameH + descH + 14)
    );

    const limitY = idx === itemsList.length - 1 ? maxYWithBottomBlock : maxYOverflowPage;
    if (y + rowHeight > limitY && y > tableBodyStartY) {
      // Close current page table box cleanly
      drawVerticalGridForBody(tableBodyStartY, y);
      drawHLine(BOX_LEFT, BOX_RIGHT, y);
      doc.addPage();
      tableBodyStartY = drawTableHeader(BOX_TOP);
      y = tableBodyStartY;
    }

    // Center text vertically inside the row for spacious single-item layout matching reference PDF
    const innerTextH = nameH + descH;
    const textTopY = isSingleShortItem
      ? y + Math.max(10, (rowHeight - innerTextH) / 2 - 4)
      : y + 7;
    const singleLineY = isSingleShortItem
      ? y + (rowHeight - itemFontSize) / 2 - 2
      : y + 7;

    const unitSuffix = item.unit && item.unit !== 'NOS' && !item.isShipping ? ` ${item.unit}` : '';
    const qtyLabel = `${item.quantity}${unitSuffix}`;

    const padX = data.isIntraState ? 3 : 4;

    // Sl No
    doc
      .fillColor('#000000')
      .font(FONT_REGULAR)
      .fontSize(itemFontSize)
      .text(`${idx + 1}.`, cols[0].x + 2, singleLineY, { width: cols[0].w - 4, align: 'center', lineBreak: false });

    // Product / Service name + optional variation/description
    doc
      .font(FONT_REGULAR)
      .fontSize(itemFontSize)
      .text(nameText, nameCol.x + 5, textTopY, {
        width: nameCol.w - 10,
        align: isSingleShortItem ? 'center' : 'left',
        lineGap: 2
      });
    if (descText) {
      doc
        .fillColor('#333333')
        .font(FONT_REGULAR)
        .fontSize(descFontSize)
        .text(descText, nameCol.x + 5, textTopY + nameH + 2.5, {
          width: nameCol.w - 10,
          align: isSingleShortItem ? 'center' : 'left',
          lineGap: 1.4
        });
    }

    doc.fillColor('#000000');

    // HSN / SAC
    doc.font(FONT_REGULAR).fontSize(itemFontSize - 0.3).text(
      item.hsnSacCode || '-',
      cols[2].x + 2,
      singleLineY,
      { width: cols[2].w - 4, align: 'center', lineBreak: false }
    );

    // Qty
    doc.font(FONT_REGULAR).fontSize(itemFontSize - 0.3).text(
      qtyLabel,
      cols[3].x + 1,
      singleLineY,
      { width: cols[3].w - 2, align: 'center', lineBreak: false }
    );

    // Rate
    drawMoney(fmtNumFixed(item.unitPrice), cols[4].x + padX, singleLineY, cols[4].w - padX * 2, itemFontSize - 0.6, {
      align: 'right'
    });

    // Taxable Value
    drawMoney(fmtNumFixed(item.taxableAmount), cols[5].x + padX, singleLineY, cols[5].w - padX * 2, itemFontSize - 0.6, {
      align: 'right'
    });

    if (!data.isIntraState) {
      // IGST %
      doc.font(FONT_REGULAR).fontSize(itemFontSize - 0.3).text(
        fmtRate(item.igstRate || item.gstRate),
        cols[6].x + 1,
        singleLineY,
        { width: cols[6].w - 2, align: 'center', lineBreak: false }
      );
      // IGST Amount
      drawMoney(fmtNumFixed(item.igstAmount), cols[7].x + padX, singleLineY, cols[7].w - padX * 2, itemFontSize - 0.6, {
        align: 'right'
      });
      // Total
      drawMoney(fmtNumFixed(item.lineTotal), cols[8].x + padX, singleLineY, cols[8].w - padX * 2, itemFontSize - 0.6, {
        align: 'right'
      });
    } else {
      // CGST % & Amt
      doc.font(FONT_REGULAR).fontSize(itemFontSize - 0.4).text(
        fmtRate(item.cgstRate),
        cols[6].x + 1,
        singleLineY,
        { width: cols[6].w - 2, align: 'center', lineBreak: false }
      );
      drawMoney(fmtNumFixed(item.cgstAmount), cols[7].x + 2, singleLineY, cols[7].w - 4, itemFontSize - 0.8, {
        align: 'right'
      });
      // SGST % & Amt
      doc.font(FONT_REGULAR).fontSize(itemFontSize - 0.4).text(
        fmtRate(item.sgstRate),
        cols[8].x + 1,
        singleLineY,
        { width: cols[8].w - 2, align: 'center', lineBreak: false }
      );
      drawMoney(fmtNumFixed(item.sgstAmount), cols[9].x + 2, singleLineY, cols[9].w - 4, itemFontSize - 0.8, {
        align: 'right'
      });
      // Total
      drawMoney(fmtNumFixed(item.lineTotal), cols[10].x + 2, singleLineY, cols[10].w - 4, itemFontSize - 0.8, {
        align: 'right'
      });
    }

    y += rowHeight;

    // Subtle horizontal separator between multiple items
    if (idx < itemsList.length - 1) {
      drawHLine(BOX_LEFT, BOX_RIGHT, y, 0.35);
    }
  }

  // Ensure spacious body height on short invoices matching reference
  const currentBodyHeight = y - tableBodyStartY;
  if (currentBodyHeight < MIN_TABLE_BODY_H && tableBodyStartY + MIN_TABLE_BODY_H <= maxYWithBottomBlock) {
    y = tableBodyStartY + MIN_TABLE_BODY_H;
  }

  // Close product table grid
  drawVerticalGridForBody(tableBodyStartY, y);
  drawHLine(BOX_LEFT, BOX_RIGHT, y);

  const prePaymentEntries: PdfPaymentEntry[] =
    Array.isArray(data.paymentEntries) && data.paymentEntries.length > 0
      ? data.paymentEntries
      : data.paymentStatus === 'UNPAID'
      ? []
      : data.paymentDate || data.paymentMethod
      ? [
          {
            date: data.paymentDate || data.issueDate,
            method: String(data.paymentMethod || 'Cashfree'),
            amount: data.totalAmount,
            reference: data.paymentReference || null
          }
        ]
      : [];
  const showMultiSummary =
    prePaymentEntries.length > 1 ||
    data.paymentStatus === 'PARTIAL' ||
    (typeof data.balanceDueAmount === 'number' && data.balanceDueAmount > 0.005);
  const dynamicPayBodyH = Math.max(
    PAY_BODY_H,
    prePaymentEntries.length > 3 || showMultiSummary
      ? 14 + prePaymentEntries.length * 14 + (showMultiSummary ? 22 : 0)
      : PAY_BODY_H
  );

  // If bottom block doesn't fit on the current page, move it to a new page cleanly
  const summaryLines = buildTaxSummaryLines(data, heading.isNonGst);
  const dynamicSummaryH = Math.max(MIN_SUMMARY_ROW_H, 16 + summaryLines.length * 19.5);
  const totalBottomBlockH = dynamicSummaryH + PAY_HEADER_H + dynamicPayBodyH;

  if (y + totalBottomBlockH > PAGE_HEIGHT - 68) {
    doc.addPage();
    y = BOX_TOP;
    drawHLine(BOX_LEFT, BOX_RIGHT, y);
  }

  // =========================================================================
  // 5. TOTAL IN WORDS / NOTES (left) + SUMMARY (right)
  // =========================================================================
  const wordsRaw = String(data.amountInWords || '').trim().replace(/\.+$/, '');
  const wordsFinal = wordsRaw ? `${wordsRaw}.` : '-';
  const notesText = String(data.notes || 'Thanks for your business.').trim() || 'Thanks for your business.';

  const notesFont = notesText.includes('₹') ? FONT_RUPEE_REG : FONT_REGULAR;
  const wordsFont = wordsFinal.includes('₹') ? FONT_RUPEE_REG : FONT_REGULAR;
  doc.font(wordsFont).fontSize(10.5);
  const wordsH = doc.heightOfString(wordsFinal, { width: SUMMARY_DIVIDER_X - BOX_LEFT - 14, lineGap: 1.5 });
  doc.font(notesFont).fontSize(10.5);
  const notesH = doc.heightOfString(notesText, { width: SUMMARY_DIVIDER_X - BOX_LEFT - 14, lineGap: 1.5 });
  const leftSummaryH = Math.ceil(22 + wordsH + 22 + notesH + 10);
  const summaryRowH = Math.max(dynamicSummaryH, leftSummaryH);

  const summaryTop = y;
  const summaryBottom = summaryTop + summaryRowH;

  drawVLine(BOX_LEFT, summaryTop, summaryBottom);
  drawVLine(SUMMARY_DIVIDER_X, summaryTop, summaryBottom);
  drawVLine(SUMMARY_VAL_X, summaryTop, summaryBottom);
  drawVLine(BOX_RIGHT, summaryTop, summaryBottom);
  drawHLine(BOX_LEFT, BOX_RIGHT, summaryBottom);

  // Left: Total (in words) + Notes
  let ly = summaryTop + 4.5;
  doc.fillColor('#000000').font(FONT_BOLD).fontSize(11.4).text('Total (in words)', BOX_LEFT + 5.6, ly, {
    width: SUMMARY_DIVIDER_X - BOX_LEFT - 11
  });
  ly = doc.y + 5;
  doc.font(wordsFont).fontSize(10.5).text(wordsFinal, BOX_LEFT + 5.6, ly, {
    width: SUMMARY_DIVIDER_X - BOX_LEFT - 12,
    lineGap: 1.5
  });
  ly = doc.y + 7;
  doc.font(FONT_BOLD).fontSize(11.4).text('Notes:', BOX_LEFT + 5.6, ly, {
    width: SUMMARY_DIVIDER_X - BOX_LEFT - 11
  });
  ly = doc.y + 4;
  doc.font(notesFont).fontSize(10.5).text(notesText, BOX_LEFT + 5.6, ly, {
    width: SUMMARY_DIVIDER_X - BOX_LEFT - 12,
    lineGap: 1.5
  });

  // Right: Sub Total, IGST/CGST/SGST, Round Off, Total
  const rowStep = Math.min(21, Math.max(15.5, (summaryRowH - 12) / Math.max(1, summaryLines.length)));
  let ry = summaryTop + 9;
  for (const sLine of summaryLines) {
    doc
      .fillColor('#000000')
      .font(FONT_BOLD)
      .fontSize(11.4)
      .text(sLine.label, SUMMARY_DIVIDER_X + 6, ry, {
        width: SUMMARY_VAL_X - SUMMARY_DIVIDER_X - 13,
        align: 'right',
        lineBreak: false
      });
    drawMoney(
      fmtNumCompact(Math.abs(sLine.amount)),
      SUMMARY_VAL_X + 6,
      ry,
      BOX_RIGHT - SUMMARY_VAL_X - 13,
      11.0,
      {
        align: 'right',
        bold: Boolean(sLine.bold),
        suffix: sLine.suffix || '',
        negative: sLine.amount < 0
      }
    );
    ry += rowStep;
  }

  // =========================================================================
  // 6. PAYMENT DETAILS (left) + AUTHORISED SIGNATORY (right)
  // =========================================================================
  const payHeaderTop = summaryBottom;
  const payHeaderBottom = payHeaderTop + PAY_HEADER_H;
  const payBottom = payHeaderBottom + dynamicPayBodyH;

  drawVLine(BOX_LEFT, payHeaderTop, payBottom);
  drawVLine(SUMMARY_DIVIDER_X, payHeaderTop, payBottom);
  drawVLine(BOX_RIGHT, payHeaderTop, payBottom);
  drawHLine(BOX_LEFT, SUMMARY_DIVIDER_X, payHeaderBottom);
  drawHLine(BOX_LEFT, BOX_RIGHT, payBottom);

  // Left Header: Payment Details
  doc
    .fillColor('#000000')
    .font(FONT_BOLD)
    .fontSize(11.4)
    .text('Payment Details', BOX_LEFT + 5.6, payHeaderTop + 3.5, {
      width: SUMMARY_DIVIDER_X - BOX_LEFT - 11,
      lineBreak: false
    });

  // Left Body: actual verified payments OR unpaid status (never fabricates UPI)
  const paymentEntries: PdfPaymentEntry[] = prePaymentEntries;

  if (paymentEntries.length === 0) {
    doc
      .fillColor('#000000')
      .font(FONT_BOLD)
      .fontSize(10.5)
      .text('Status: UNPAID', BOX_LEFT + 14, payHeaderBottom + 10, { lineBreak: false });
    doc
      .font(FONT_REGULAR)
      .fontSize(10.0)
      .text('Balance Due:', BOX_LEFT + 14, payHeaderBottom + 27, { lineBreak: false });
    drawMoney(fmtNumCompact(data.totalAmount), BOX_LEFT + 72, payHeaderBottom + 27, SUMMARY_DIVIDER_X - (BOX_LEFT + 72) - 10, 10.0, {
      align: 'left',
      suffix: ' /-'
    });
  } else if (paymentEntries.length === 1 && !showMultiSummary) {
    // Exact reference single-payment row layout (pixel-identical to N3D_001_2026-27.pdf)
    const pe = paymentEntries[0];
    const py = payHeaderBottom + 6;
    doc
      .fillColor('#000000')
      .font(FONT_REGULAR)
      .fontSize(10.8)
      .text(fmtDateDdMmYyyy(pe.date), BOX_LEFT + 16, py, { width: 76, lineBreak: false });
    doc
      .font(FONT_REGULAR)
      .fontSize(10.8)
      .text(String(pe.method || 'Cashfree'), BOX_LEFT + 102, py, {
        width: 102,
        align: 'center',
        lineBreak: false,
        ellipsis: true
      });
    drawMoney(fmtNumCompact(pe.amount), BOX_LEFT + 206, py, SUMMARY_DIVIDER_X - (BOX_LEFT + 206) - 10, 10.8, {
      align: 'right',
      suffix: ' /-'
    });
  } else {
    // Multiple verified payments / partial settlement view inside the exact Payment Details box
    let py = payHeaderBottom + 5;
    const pFont = 8.4;
    const pStep = 13.5;
    for (const pe of paymentEntries) {
      doc
        .fillColor('#000000')
        .font(FONT_REGULAR)
        .fontSize(pFont)
        .text(fmtDateDdMmYyyy(pe.date), BOX_LEFT + 8, py, { width: 58, lineBreak: false });
      doc
        .font(FONT_REGULAR)
        .fontSize(pFont)
        .text(String(pe.method || 'Cashfree'), BOX_LEFT + 68, py, {
          width: 146,
          align: 'left',
          lineBreak: false,
          ellipsis: true
        });
      drawMoney(fmtNumCompact(pe.amount), BOX_LEFT + 214, py, SUMMARY_DIVIDER_X - (BOX_LEFT + 214) - 8, pFont, {
        align: 'right',
        suffix: ' /-'
      });
      py += pStep;
    }

    const totalReceived =
      typeof data.totalReceivedAmount === 'number'
        ? data.totalReceivedAmount
        : paymentEntries.reduce((acc, p) => acc + Number(p.amount || 0), 0);
    const balanceDue =
      typeof data.balanceDueAmount === 'number'
        ? Math.max(0, data.balanceDueAmount)
        : Math.max(0, Number(data.totalAmount || 0) - totalReceived);

    const lineY = Math.min(payBottom - 20, py + 2);
    drawHLine(BOX_LEFT + 6, SUMMARY_DIVIDER_X - 6, lineY);
    const footerY = lineY + 4.5;
    doc.fillColor('#000000').font(FONT_BOLD).fontSize(8.4).text('Total Received:', BOX_LEFT + 8, footerY, { width: 70, lineBreak: false });
    drawMoney(fmtNumCompact(totalReceived), BOX_LEFT + 76, footerY, 74, 8.4, { align: 'left', bold: true });
    doc.fillColor('#000000').font(FONT_BOLD).fontSize(8.4).text('Balance Due:', BOX_LEFT + 160, footerY, { width: 58, lineBreak: false });
    drawMoney(fmtNumCompact(balanceDue), BOX_LEFT + 216, footerY, SUMMARY_DIVIDER_X - (BOX_LEFT + 216) - 8, 8.4, {
      align: 'right',
      bold: true
    });
  }

  // Right: Authorised Signatory (matches reference PDF exactly)
  const sigBoxX = SUMMARY_DIVIDER_X + 6;
  const sigBoxW = BOX_RIGHT - SUMMARY_DIVIDER_X - 12;
  const tradeName = String(data.supplier.tradeName || 'NEXRA 3D').trim();
  const legalName = String(data.supplier.legalName || '').trim();
  const sigLine1 =
    data.supplier.signatoryCompanyLine && data.supplier.signatoryCompanyLine.trim()
      ? data.supplier.signatoryCompanyLine.trim()
      : `For ${tradeName || legalName || 'NEXRA 3D'}`;
  const sigLine2 =
    data.supplier.signatoryBrandLine && data.supplier.signatoryBrandLine.trim()
      ? data.supplier.signatoryBrandLine.trim()
      : legalName && tradeName && legalName.toUpperCase() !== tradeName.toUpperCase()
      ? `(A Brand of ${legalName.replace(/PRIVATE LIMITED/i, 'PVT LTD')})`
      : '';

  doc
    .fillColor('#000000')
    .font(FONT_BOLD)
    .fontSize(11.4)
    .text(sigLine1, sigBoxX, payHeaderTop + 3.5, { width: sigBoxW, align: 'center', lineBreak: false });

  if (sigLine2) {
    doc
      .fillColor('#000000')
      .font(FONT_BOLD)
      .fontSize(10.5)
      .text(sigLine2, sigBoxX, payHeaderTop + 21, { width: sigBoxW, align: 'center', lineBreak: false });
  }

  // Optional configured signature image in the blank signature space (never fabricated)
  const sigImgBuf = resolveSignatureBuffer(data.supplier.signatureImageUrl);
  if (sigImgBuf) {
    try {
      doc.image(sigImgBuf, sigBoxX + (sigBoxW - 95) / 2, payHeaderTop + 36, {
        fit: [95, 26],
        align: 'center',
        valign: 'center'
      });
    } catch {
      // Ignore unreadable signature image
    }
  }

  doc
    .fillColor('#000000')
    .font(FONT_BOLD)
    .fontSize(11.4)
    .text(data.supplier.authorizedSignatoryName || 'Authorised Signatory', sigBoxX, payBottom - 18.5, {
      width: sigBoxW,
      align: 'center',
      lineBreak: false
    });

  // Compact statutory notice only when e-invoice is required/pending IRP or commercial non-GST doc
  if (data.eInvoiceStatus === 'REQUIRED_PENDING_IRP') {
    doc
      .fillColor('#000000')
      .font(FONT_REGULAR)
      .fontSize(7.4)
      .text(
        'E-Invoice Status: Applicable for B2B supply — Pending IRN & signed QR code from authorized IRP/GSP.',
        BOX_LEFT,
        payBottom + 5,
        { width: BOX_WIDTH, align: 'center', lineBreak: false }
      );
  }

  // =========================================================================
  // 7. FOOTER + OPTIONAL SAMPLE WATERMARK ON EVERY PAGE
  // =========================================================================
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);

    if (data.isSample) {
      doc.save();
      doc.opacity(0.11);
      doc.rotate(-35, { origin: [PAGE_WIDTH / 2, PAGE_HEIGHT / 2] });
      doc
        .fillColor('#dc2626')
        .font(FONT_BOLD)
        .fontSize(42)
        .text('SAMPLE / NOT A TAX INVOICE', 30, PAGE_HEIGHT / 2 - 20, {
          width: PAGE_WIDTH - 60,
          align: 'center'
        });
      doc.restore();
    }

    // Exact reference footer: "This is a computer-generated invoice" centered at baselineY = 786.70
    doc
      .fillColor('#000000')
      .font(FONT_REGULAR)
      .fontSize(12)
      .text(heading.footerLabel, BOX_LEFT, 775.5, {
        width: BOX_WIDTH,
        align: 'center',
        lineBreak: false
      });

    if (range.count > 1) {
      doc
        .fillColor('#444444')
        .font(FONT_REGULAR)
        .fontSize(8.5)
        .text(`Page ${i + 1} of ${range.count}`, BOX_LEFT, 794, {
          width: BOX_WIDTH,
          align: 'center',
          lineBreak: false
        });
    }
  }

  doc.end();
  const buffer = await pdfPromise;
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  return { buffer, sha256, sizeBytes: buffer.length };
}
