/**
 * Branded A4 GST Invoice, Bill of Supply, Commercial Invoice & Credit Note PDF Generator (NEXRA 3D)
 *
 * Uses pure Node.js PDFKit with embedded NotoSans fonts for genuine ₹ (U+20B9) rendering.
 * Supports:
 * - TAX_INVOICE, BILL_OF_SUPPLY, COMMERCIAL_INVOICE, INVOICE_CUM_BILL_OF_SUPPLY,
 *   CREDIT_NOTE (GST Credit Note), COMMERCIAL_CREDIT_NOTE
 * - Sample watermark (`SAMPLE / NOT A TAX INVOICE`) for non-statutory preview/test PDFs
 * - Dynamic wrapping heights for long descriptions & addresses (zero overlap/clipping)
 * - Clean multi-page pagination with repeating table headers and `Page X of Y` footers
 * - Explicit e-invoice/IRN status notice (never fabricates IRN or government QR codes)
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
  paymentReference?: string | null;
  paymentMethod?: string | null;
  paymentVerificationSource?: string | null;
  paymentDate?: Date | string | null;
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

function fmtNum(n: number | string | null | undefined): string {
  const v = Number(n || 0);
  const safe = Number.isFinite(v) ? v : 0;
  return safe.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fmtDate(d: Date | string | null | undefined): string {
  if (!d) return '—';
  const dt = d instanceof Date ? d : new Date(d);
  if (isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'Asia/Kolkata'
  });
}

function resolveLogoBuffer(): Buffer | null {
  try {
    const candidates = [
      path.resolve(process.cwd(), 'public/assets/aistudio/Nexra_3D_logo_68e61069.jpeg'),
      path.resolve(process.cwd(), 'dist/assets/aistudio/Nexra_3D_logo_68e61069.jpeg')
    ];
    for (const p of candidates) {
      if (fs.existsSync(p)) return fs.readFileSync(p);
    }
  } catch {
    // Graceful text-only brand header fallback
  }
  return null;
}

function resolveUnicodeFonts(): { regularPath: string | null; boldPath: string | null } {
  const candidatesRegular = [
    path.resolve(process.cwd(), 'src/assets/fonts/NotoSans-Regular.ttf'),
    '/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf'
  ];
  const candidatesBold = [
    path.resolve(process.cwd(), 'src/assets/fonts/NotoSans-Bold.ttf'),
    '/usr/share/fonts/truetype/noto/NotoSans-Bold.ttf'
  ];
  const regularPath = candidatesRegular.find((p) => fs.existsSync(p)) || null;
  const boldPath = candidatesBold.find((p) => fs.existsSync(p)) || null;
  return { regularPath, boldPath };
}

function getDocumentMeta(kind: PdfDocumentKind): {
  titleLabel: string;
  subtitleLabel: string;
  primaryColor: string;
  accentColor: string;
  isCreditNote: boolean;
  isNonGst: boolean;
} {
  switch (kind) {
    case 'CREDIT_NOTE':
      return {
        titleLabel: 'GST CREDIT NOTE',
        subtitleLabel: 'ORIGINAL FOR RECIPIENT',
        primaryColor: '#9f1239',
        accentColor: '#be123c',
        isCreditNote: true,
        isNonGst: false
      };
    case 'COMMERCIAL_CREDIT_NOTE':
      return {
        titleLabel: 'COMMERCIAL CREDIT NOTE',
        subtitleLabel: 'NO GST TAX REVERSAL',
        primaryColor: '#9a3412',
        accentColor: '#c2410c',
        isCreditNote: true,
        isNonGst: true
      };
    case 'BILL_OF_SUPPLY':
      return {
        titleLabel: 'BILL OF SUPPLY',
        subtitleLabel: 'UNDER SEC. 31(3)(c) CGST ACT',
        primaryColor: '#0f172a',
        accentColor: '#0284c7',
        isCreditNote: false,
        isNonGst: true
      };
    case 'COMMERCIAL_INVOICE':
      return {
        titleLabel: 'COMMERCIAL INVOICE',
        subtitleLabel: 'SALES RECEIPT / NOT A TAX INVOICE',
        primaryColor: '#1e293b',
        accentColor: '#64748b',
        isCreditNote: false,
        isNonGst: true
      };
    case 'INVOICE_CUM_BILL_OF_SUPPLY':
      return {
        titleLabel: 'INVOICE-CUM-BILL OF SUPPLY',
        subtitleLabel: 'UNDER RULE 46A CGST RULES',
        primaryColor: '#0f172a',
        accentColor: '#4f46e5',
        isCreditNote: false,
        isNonGst: false
      };
    case 'TAX_INVOICE':
    default:
      return {
        titleLabel: 'TAX INVOICE',
        subtitleLabel: 'ORIGINAL FOR RECIPIENT',
        primaryColor: '#0f172a',
        accentColor: '#4f46e5',
        isCreditNote: false,
        isNonGst: false
      };
  }
}

export async function generateGstDocumentPdf(
  data: GstPdfDocumentData
): Promise<{ buffer: Buffer; sha256: string; sizeBytes: number }> {
  const meta = getDocumentMeta(data.documentKind);
  const { regularPath, boldPath } = resolveUnicodeFonts();
  const hasUnicodeFont = Boolean(regularPath && boldPath);
  const FONT_REGULAR = hasUnicodeFont ? 'NotoSans' : 'Helvetica';
  const FONT_BOLD = hasUnicodeFont ? 'NotoSans-Bold' : 'Helvetica-Bold';
  const CURRENCY = hasUnicodeFont ? '₹' : 'Rs. ';

  const fmtMoney = (n: number | string | null | undefined): string => `${CURRENCY}${fmtNum(n)}`;

  const doc = new PDFDocument({
    size: 'A4',
    margin: 34,
    bufferPages: true,
    info: {
      Title: `${data.isSample ? '[SAMPLE] ' : ''}${meta.titleLabel} ${data.documentNumber} - ${data.supplier.legalName}`,
      Author: data.supplier.legalName,
      Subject: `${meta.titleLabel} for ${data.customer.legalName || data.customer.name}`
    }
  });

  if (hasUnicodeFont && regularPath && boldPath) {
    doc.registerFont('NotoSans', regularPath);
    doc.registerFont('NotoSans-Bold', boldPath);
  }

  const chunks: Buffer[] = [];
  const pdfPromise = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const pageWidth = doc.page.width; // 595.28
  const pageHeight = doc.page.height; // 841.89
  const margin = 34;
  const contentWidth = pageWidth - margin * 2; // 527.28
  const bottomSafeY = pageHeight - 48;

  // Top brand header bar
  doc.rect(0, 0, pageWidth, 88).fill(meta.primaryColor);
  doc.rect(0, 88, pageWidth, 4).fill(meta.accentColor);

  const logoBuf = resolveLogoBuffer();
  let brandTextX = margin;
  if (logoBuf) {
    try {
      doc.roundedRect(margin, 16, 56, 56, 6).fill('#ffffff');
      doc.image(logoBuf, margin + 3, 19, { fit: [50, 50], align: 'center', valign: 'center' });
      brandTextX = margin + 68;
    } catch {
      brandTextX = margin;
    }
  }

  doc
    .fillColor('#ffffff')
    .font(FONT_BOLD)
    .fontSize(16)
    .text(data.supplier.tradeName || data.supplier.legalName || 'NEXRA 3D', brandTextX, 16, {
      width: 265,
      lineBreak: false,
      ellipsis: true
    });

  const supplierSubtitleLines = [
    data.supplier.legalName !== data.supplier.tradeName ? data.supplier.legalName : null,
    [data.supplier.addressLine1, data.supplier.addressLine2].filter(Boolean).join(', '),
    `${data.supplier.city}, ${data.supplier.state} - ${data.supplier.pincode}`,
    data.supplier.gstin
      ? `GSTIN: ${data.supplier.gstin}${data.supplier.pan ? `  |  PAN: ${data.supplier.pan}` : ''}`
      : `Registration: ${data.supplier.registrationType || 'Unregistered'}${data.supplier.pan ? `  |  PAN: ${data.supplier.pan}` : ''}`
  ].filter(Boolean) as string[];

  doc
    .fillColor('#cbd5e1')
    .font(FONT_REGULAR)
    .fontSize(7.6)
    .text(supplierSubtitleLines.join('\n'), brandTextX, 37, { width: 280, lineGap: 1.4 });

  // Right document title badge in header
  doc
    .fillColor('#ffffff')
    .font(FONT_BOLD)
    .fontSize(meta.titleLabel.length > 18 ? 11.5 : 14.5)
    .text(meta.titleLabel, pageWidth - margin - 210, 20, { width: 210, align: 'right' });

  doc
    .fillColor('#e2e8f0')
    .font(FONT_BOLD)
    .fontSize(9.5)
    .text(data.documentNumber, pageWidth - margin - 210, 42, { width: 210, align: 'right' });

  doc
    .fillColor('#cbd5e1')
    .font(FONT_REGULAR)
    .fontSize(6.8)
    .text(meta.subtitleLabel, pageWidth - margin - 210, 58, { width: 210, align: 'right' });

  let y = 102;

  // Optional Sample Banner (for non-statutory preview/verification PDFs)
  if (data.isSample) {
    doc.roundedRect(margin, y, contentWidth, 20, 4).fillAndStroke('#fef3c7', '#f59e0b');
    doc
      .fillColor('#92400e')
      .font(FONT_BOLD)
      .fontSize(7.6)
      .text(
        'SAMPLE / NOT A TAX INVOICE — Generated with synthetic test data for layout & compliance verification only.',
        margin + 8,
        y + 5.5,
        { width: contentWidth - 16, align: 'center' }
      );
    y += 26;
  }

  // Metadata strip (2 rows + optional credit note reference row)
  const metaHeight = meta.isCreditNote ? 58 : 44;
  doc.roundedRect(margin, y, contentWidth, metaHeight, 5).fillAndStroke('#f8fafc', '#cbd5e1');

  const colW = contentWidth / 4;
  const drawMeta = (colIdx: number, rowIdx: number, label: string, value: string) => {
    const mx = margin + colIdx * colW + 8;
    const my = y + 7 + rowIdx * 19;
    doc.fillColor('#64748b').font(FONT_REGULAR).fontSize(6.4).text(label.toUpperCase(), mx, my, {
      width: colW - 14,
      lineBreak: false
    });
    doc.fillColor('#0f172a').font(FONT_BOLD).fontSize(7.8).text(value || '—', mx, my + 8, {
      width: colW - 14,
      lineBreak: false,
      ellipsis: true
    });
  };

  drawMeta(0, 0, meta.isCreditNote ? 'Credit Note Date' : 'Document Date', fmtDate(data.issueDate));
  drawMeta(1, 0, 'Financial Year', `FY ${data.financialYear}`);
  drawMeta(2, 0, 'Place of Supply', `${data.placeOfSupplyState}${data.placeOfSupplyCode ? ` (${data.placeOfSupplyCode})` : ''}`);
  drawMeta(3, 0, 'Supply / Tax Type', `${data.supplyType} • ${data.isIntraState ? 'Intra-State' : 'Inter-State'}`);

  const verificationLabel =
    data.paymentVerificationSource === 'MANUAL_OFFLINE'
      ? `${data.paymentMethod || 'OFFLINE'} (Manual)`
      : data.paymentMethod || 'CASHFREE';

  drawMeta(0, 1, 'Order Reference', data.referenceOrderNumber || '—');
  drawMeta(1, 1, 'Payment / Refund Ref', data.paymentReference || '—');
  drawMeta(2, 1, 'Payment Mode', verificationLabel);
  drawMeta(3, 1, 'Reverse Charge', data.reverseCharge ? 'YES' : 'NO');

  if (meta.isCreditNote) {
    doc
      .fillColor(meta.primaryColor)
      .font(FONT_BOLD)
      .fontSize(7.1)
      .text(
        `Original Invoice: ${data.originalInvoiceNumber || '—'} (${fmtDate(data.originalInvoiceDate)})   |   Reason: ${data.creditNoteReason || '—'}${data.refundReference ? `   |   Refund Ref: ${data.refundReference}` : ''}`,
        margin + 8,
        y + 45,
        { width: contentWidth - 16, lineBreak: false, ellipsis: true }
      );
  }

  y += metaHeight + 10;

  // Dynamic-height Bill To & Ship To boxes (prevents clipping/overflow on long addresses)
  const partyGap = 10;
  const partyWidth = (contentWidth - partyGap) / 2;

  const billLines = [
    { text: data.customer.legalName || data.customer.name, bold: true },
    ...(data.customer.legalName && data.customer.legalName !== data.customer.name
      ? [{ text: `Attn: ${data.customer.name}`, bold: false }]
      : []),
    { text: data.customer.billingAddress || '—', bold: false },
    ...(data.customer.billingState ? [{ text: `State: ${data.customer.billingState}`, bold: false }] : []),
    { text: data.customer.gstin ? `GSTIN: ${data.customer.gstin}` : 'GSTIN: Unregistered / B2C', bold: false },
    ...([data.customer.phone, data.customer.email].filter(Boolean).length
      ? [{ text: [data.customer.phone, data.customer.email].filter(Boolean).join('  |  '), bold: false }]
      : [])
  ];

  const shipLines = [
    { text: data.customer.name, bold: true },
    { text: data.customer.shippingAddress || data.customer.billingAddress || 'Store Pickup — Studio Address', bold: false },
    { text: `State: ${data.customer.shippingState || data.placeOfSupplyState}`, bold: false },
    { text: `Contact: ${data.customer.phone || '—'}`, bold: false },
    ...(data.placeOfSupplyRule ? [{ text: `PoS Basis: ${data.placeOfSupplyRule.replace(/_/g, ' ')}`, bold: false }] : [])
  ];

  const measurePartyHeight = (lines: Array<{ text: string; bold: boolean }>): number => {
    let h = 24;
    for (const line of lines) {
      doc.font(line.bold ? FONT_BOLD : FONT_REGULAR).fontSize(line.bold ? 8.3 : 7.3);
      h += doc.heightOfString(line.text, { width: partyWidth - 16, lineGap: 1.1 }) + 2;
    }
    return Math.max(76, Math.ceil(h + 6));
  };

  const partyHeight = Math.max(measurePartyHeight(billLines), measurePartyHeight(shipLines));

  const drawPartyBox = (x: number, heading: string, lines: Array<{ text: string; bold: boolean }>) => {
    doc.roundedRect(x, y, partyWidth, partyHeight, 5).fillAndStroke('#ffffff', '#e2e8f0');
    doc.rect(x + 0.5, y + 0.5, partyWidth - 1, 17).fill('#f1f5f9');
    doc.fillColor('#334155').font(FONT_BOLD).fontSize(6.9).text(heading, x + 8, y + 5, {
      width: partyWidth - 16,
      lineBreak: false
    });
    let py = y + 23;
    for (const line of lines) {
      doc
        .fillColor(line.bold ? '#0f172a' : '#475569')
        .font(line.bold ? FONT_BOLD : FONT_REGULAR)
        .fontSize(line.bold ? 8.3 : 7.3)
        .text(line.text, x + 8, py, { width: partyWidth - 16, lineGap: 1.1 });
      py = doc.y + 2;
    }
  };

  drawPartyBox(margin, `BILL TO (${data.customer.billingType})`, billLines);
  drawPartyBox(margin + partyWidth + partyGap, 'SHIP TO / DELIVERY DETAILS', shipLines);

  y += partyHeight + 12;

  // Itemized Table columns
  const cols = data.isIntraState
    ? [
        { label: '#', w: 20, align: 'center' as const },
        { label: 'ITEM DESCRIPTION', w: 146, align: 'left' as const },
        { label: 'HSN/SAC', w: 46, align: 'center' as const },
        { label: 'QTY', w: 28, align: 'center' as const },
        { label: 'RATE', w: 50, align: 'right' as const },
        { label: 'TAXABLE', w: 56, align: 'right' as const },
        { label: 'GST %', w: 32, align: 'center' as const },
        { label: 'CGST', w: 44, align: 'right' as const },
        { label: 'SGST', w: 44, align: 'right' as const },
        { label: 'TOTAL', w: 61.28, align: 'right' as const }
      ]
    : [
        { label: '#', w: 20, align: 'center' as const },
        { label: 'ITEM DESCRIPTION', w: 170, align: 'left' as const },
        { label: 'HSN/SAC', w: 50, align: 'center' as const },
        { label: 'QTY', w: 30, align: 'center' as const },
        { label: 'RATE', w: 54, align: 'right' as const },
        { label: 'TAXABLE', w: 62, align: 'right' as const },
        { label: 'GST %', w: 34, align: 'center' as const },
        { label: 'IGST', w: 46, align: 'right' as const },
        { label: 'TOTAL', w: 61.28, align: 'right' as const }
      ];

  const drawTableHeader = (topY: number) => {
    doc.rect(margin, topY, contentWidth, 21).fill(meta.primaryColor);
    let cx = margin;
    doc.fillColor('#ffffff').font(FONT_BOLD).fontSize(6.5);
    for (const c of cols) {
      doc.text(c.label, cx + 3, topY + 6.5, { width: c.w - 6, align: c.align, lineBreak: false });
      cx += c.w;
    }
    return topY + 21;
  };

  y = drawTableHeader(y);

  const ensureSpace = (needed: number) => {
    if (y + needed > bottomSafeY) {
      doc.addPage();
      y = margin;
    }
  };

  data.items.forEach((item, idx) => {
    const descColW = cols[1].w - 6;
    doc.font(FONT_BOLD).fontSize(7.1);
    const nameHeight = doc.heightOfString(String(item.name || 'Item'), { width: descColW, lineGap: 1 });
    let descHeight = 0;
    const descText = item.description ? String(item.description).trim() : '';
    if (descText) {
      doc.font(FONT_REGULAR).fontSize(6.1);
      descHeight = doc.heightOfString(descText, { width: descColW, lineGap: 0.9 }) + 1.5;
    }
    const rowHeight = Math.max(22, Math.ceil(nameHeight + descHeight + 10));

    if (y + rowHeight > bottomSafeY - 12) {
      doc.addPage();
      y = drawTableHeader(margin);
    }

    if (idx % 2 === 1) {
      doc.rect(margin, y, contentWidth, rowHeight).fill('#f8fafc');
    }
    doc
      .moveTo(margin, y + rowHeight)
      .lineTo(margin + contentWidth, y + rowHeight)
      .strokeColor('#e2e8f0')
      .lineWidth(0.5)
      .stroke();

    const values = data.isIntraState
      ? [
          String(idx + 1),
          String(item.name || 'Item'),
          item.hsnSacCode || '—',
          `${item.quantity}${item.unit && item.unit !== 'NOS' ? ` ${item.unit}` : ''}`,
          fmtNum(item.unitPrice),
          fmtNum(item.taxableAmount),
          `${Number(item.gstRate || 0)}%`,
          fmtNum(item.cgstAmount),
          fmtNum(item.sgstAmount),
          fmtNum(item.lineTotal)
        ]
      : [
          String(idx + 1),
          String(item.name || 'Item'),
          item.hsnSacCode || '—',
          `${item.quantity}${item.unit && item.unit !== 'NOS' ? ` ${item.unit}` : ''}`,
          fmtNum(item.unitPrice),
          fmtNum(item.taxableAmount),
          `${Number(item.gstRate || 0)}%`,
          fmtNum(item.igstAmount),
          fmtNum(item.lineTotal)
        ];

    let cx = margin;
    values.forEach((val, ci) => {
      const col = cols[ci];
      if (ci === 1) {
        doc
          .fillColor('#0f172a')
          .font(FONT_BOLD)
          .fontSize(7.1)
          .text(val, cx + 3, y + 4.5, { width: col.w - 6, align: col.align, lineGap: 1 });
        if (descText) {
          doc
            .fillColor('#64748b')
            .font(FONT_REGULAR)
            .fontSize(6.1)
            .text(descText, cx + 3, y + 4.5 + nameHeight + 1.5, {
              width: col.w - 6,
              align: 'left',
              lineGap: 0.9
            });
        }
      } else {
        doc
          .fillColor(ci === values.length - 1 ? '#0f172a' : '#334155')
          .font(ci === values.length - 1 ? FONT_BOLD : FONT_REGULAR)
          .fontSize(6.9)
          .text(val, cx + 3, y + 5, { width: col.w - 6, align: col.align, lineBreak: false });
      }
      cx += col.w;
    });

    y += rowHeight;
  });

  y += 12;

  // HSN/SAC Summary Table (left) + Grand Totals Box (right)
  const hsnBlockNeeded = Math.max(122, 34 + data.hsnSummary.length * 16);
  ensureSpace(hsnBlockNeeded);

  const summaryWidth = 315;
  const totalsWidth = contentWidth - summaryWidth - 12;
  const totalsX = margin + summaryWidth + 12;
  const blockStartY = y;

  doc.fillColor('#0f172a').font(FONT_BOLD).fontSize(7.8).text('HSN / SAC Tax Summary', margin, y);
  let hy = y + 13;
  const hsnCols = data.isIntraState
    ? [
        { label: 'HSN/SAC', w: 56, align: 'left' as const },
        { label: 'TAXABLE', w: 64, align: 'right' as const },
        { label: 'RATE', w: 36, align: 'center' as const },
        { label: 'CGST', w: 52, align: 'right' as const },
        { label: 'SGST', w: 52, align: 'right' as const },
        { label: 'TAX', w: 55, align: 'right' as const }
      ]
    : [
        { label: 'HSN/SAC', w: 68, align: 'left' as const },
        { label: 'TAXABLE', w: 80, align: 'right' as const },
        { label: 'RATE', w: 42, align: 'center' as const },
        { label: 'IGST', w: 62, align: 'right' as const },
        { label: 'TAX', w: 63, align: 'right' as const }
      ];

  doc.rect(margin, hy, summaryWidth, 16).fill('#e2e8f0');
  let hx = margin;
  doc.fillColor('#334155').font(FONT_BOLD).fontSize(6.3);
  for (const hc of hsnCols) {
    doc.text(hc.label, hx + 3, hy + 4.5, { width: hc.w - 6, align: hc.align, lineBreak: false });
    hx += hc.w;
  }
  hy += 16;

  for (const row of data.hsnSummary) {
    if (hy + 16 > bottomSafeY) {
      doc.addPage();
      hy = margin;
    }
    doc.rect(margin, hy, summaryWidth, 15.5).fillAndStroke('#ffffff', '#e2e8f0');
    const rowVals = data.isIntraState
      ? [
          row.hsnSacCode || 'UNASSIGNED',
          fmtNum(row.taxableAmount),
          `${Number(row.gstRate || 0)}%`,
          fmtNum(row.cgstAmount),
          fmtNum(row.sgstAmount),
          fmtNum(row.totalTaxAmount)
        ]
      : [
          row.hsnSacCode || 'UNASSIGNED',
          fmtNum(row.taxableAmount),
          `${Number(row.gstRate || 0)}%`,
          fmtNum(row.igstAmount),
          fmtNum(row.totalTaxAmount)
        ];
    hx = margin;
    rowVals.forEach((v, idx) => {
      doc
        .fillColor('#1e293b')
        .font(idx === 0 || idx === rowVals.length - 1 ? FONT_BOLD : FONT_REGULAR)
        .fontSize(6.5)
        .text(v, hx + 3, hy + 4, { width: hsnCols[idx].w - 6, align: hsnCols[idx].align, lineBreak: false });
      hx += hsnCols[idx].w;
    });
    hy += 15.5;
  }

  // Totals Box
  doc.roundedRect(totalsX, blockStartY, totalsWidth, 118, 5).fillAndStroke('#f8fafc', '#cbd5e1');
  let ty = blockStartY + 8;
  const drawTotalRow = (label: string, val: string, bold = false, highlight = false) => {
    if (highlight) {
      doc.rect(totalsX + 1, ty - 2, totalsWidth - 2, 24).fill(meta.primaryColor);
      doc.fillColor('#ffffff').font(FONT_BOLD).fontSize(7.8).text(label, totalsX + 8, ty + 4.5, {
        width: 82,
        lineBreak: false
      });
      doc.fillColor('#ffffff').font(FONT_BOLD).fontSize(9).text(val, totalsX + 84, ty + 3.5, {
        width: totalsWidth - 92,
        align: 'right',
        lineBreak: false
      });
      ty += 25;
      return;
    }
    doc
      .fillColor(bold ? '#0f172a' : '#475569')
      .font(bold ? FONT_BOLD : FONT_REGULAR)
      .fontSize(7.1)
      .text(label, totalsX + 8, ty, { width: 92, lineBreak: false });
    doc
      .fillColor(bold ? '#0f172a' : '#1e293b')
      .font(bold ? FONT_BOLD : FONT_REGULAR)
      .fontSize(7.2)
      .text(val, totalsX + 94, ty, { width: totalsWidth - 102, align: 'right', lineBreak: false });
    ty += 12.5;
  };

  drawTotalRow('Subtotal:', fmtMoney(data.subtotalAmount));
  if (data.discountAmount > 0) drawTotalRow('Discount:', `- ${fmtMoney(data.discountAmount)}`);
  if (data.deliveryCharges > 0) drawTotalRow('Delivery / Freight:', fmtMoney(data.deliveryCharges));
  drawTotalRow('Taxable Value:', fmtMoney(data.taxableAmount), true);
  if (data.isIntraState) {
    drawTotalRow('CGST Total:', fmtMoney(data.cgstAmount));
    drawTotalRow('SGST Total:', fmtMoney(data.sgstAmount));
  } else {
    drawTotalRow('IGST Total:', fmtMoney(data.igstAmount));
  }
  if ((data.roundOffAmount || 0) !== 0) {
    drawTotalRow('Round Off:', fmtMoney(data.roundOffAmount || 0));
  }
  ty = Math.max(ty + 2, blockStartY + 92);
  drawTotalRow(meta.isCreditNote ? 'Credit Total:' : 'Grand Total:', fmtMoney(data.totalAmount), true, true);

  y = Math.max(hy, blockStartY + 122) + 10;

  // Amount in words strip
  ensureSpace(38);
  doc.font(FONT_BOLD).fontSize(7.9);
  const wordsH = Math.max(28, Math.ceil(doc.heightOfString(data.amountInWords, { width: contentWidth - 16 }) + 18));
  doc.roundedRect(margin, y, contentWidth, wordsH, 4).fillAndStroke('#eef2ff', '#c7d2fe');
  doc.fillColor('#4338ca').font(FONT_BOLD).fontSize(6.6).text('AMOUNT IN WORDS', margin + 8, y + 4.5);
  doc.fillColor('#0f172a').font(FONT_BOLD).fontSize(7.9).text(data.amountInWords, margin + 8, y + 13.5, {
    width: contentWidth - 16
  });
  y += wordsH + 10;

  // E-invoice / IRN & Compliance status notice (never fabricates IRN or QR codes)
  const eInvNotice =
    data.eInvoiceStatus === 'REQUIRED_PENDING_IRP'
      ? 'E-Invoice Status: Applicable for B2B supply — Pending IRN & signed QR code generation from an authorized IRP/GSP.'
      : data.documentKind === 'COMMERCIAL_INVOICE' || data.documentKind === 'COMMERCIAL_CREDIT_NOTE'
      ? 'Compliance Notice: Commercial document issued without GST collection. Not eligible for Input Tax Credit (ITC).'
      : data.documentKind === 'BILL_OF_SUPPLY'
      ? 'Compliance Notice: Bill of Supply issued under Section 31(3)(c) CGST Act. No GST charged on exempt/composition supply.'
      : 'E-Invoice / IRN Status: Not applicable under configured turnover threshold. No IRN or IRP QR code is embedded.';

  ensureSpace(22);
  doc.roundedRect(margin, y, contentWidth, 18, 3).fillAndStroke('#f8fafc', '#e2e8f0');
  doc.fillColor('#475569').font(FONT_REGULAR).fontSize(6.5).text(eInvNotice, margin + 8, y + 5, {
    width: contentWidth - 16
  });
  y += 26;

  // Bank details + Terms & Signatory
  ensureSpace(110);
  const footColW = (contentWidth - 12) / 2;
  doc.roundedRect(margin, y, footColW, 88, 5).fillAndStroke('#ffffff', '#e2e8f0');
  doc.fillColor('#0f172a').font(FONT_BOLD).fontSize(7.5).text('Bank & Payment Details', margin + 8, y + 7);
  const bankLines = [
    data.supplier.bankName ? `Bank: ${data.supplier.bankName}` : 'Bank details not configured yet',
    data.supplier.bankAccountNumber ? `A/C No: ${data.supplier.bankAccountNumber}` : null,
    data.supplier.bankIfsc ? `IFSC: ${data.supplier.bankIfsc}${data.supplier.bankBranch ? ` (${data.supplier.bankBranch})` : ''}` : null,
    data.supplier.upiId ? `UPI ID: ${data.supplier.upiId}` : null,
    data.supplier.email ? `Email: ${data.supplier.email}` : null,
    data.supplier.phone ? `Phone: ${data.supplier.phone}` : null
  ].filter(Boolean);
  doc.fillColor('#475569').font(FONT_REGULAR).fontSize(6.9).text(bankLines.join('\n'), margin + 8, y + 20, {
    width: footColW - 16,
    lineGap: 1.7
  });

  const sigX = margin + footColW + 12;
  doc.roundedRect(sigX, y, footColW, 88, 5).fillAndStroke('#ffffff', '#e2e8f0');
  doc.fillColor('#0f172a').font(FONT_BOLD).fontSize(7.4).text(`For ${data.supplier.legalName}`, sigX + 8, y + 7, {
    width: footColW - 16,
    align: 'right'
  });
  doc.moveTo(sigX + footColW - 140, y + 58).lineTo(sigX + footColW - 10, y + 58).strokeColor('#94a3b8').lineWidth(0.7).stroke();
  doc
    .fillColor('#334155')
    .font(FONT_BOLD)
    .fontSize(7.2)
    .text(data.supplier.authorizedSignatoryName || 'Authorized Signatory', sigX + 8, y + 62, {
      width: footColW - 16,
      align: 'right'
    });
  doc
    .fillColor('#64748b')
    .font(FONT_REGULAR)
    .fontSize(6.4)
    .text(data.supplier.signatoryDesignation || 'Computer Generated Document', sigX + 8, y + 73, {
      width: footColW - 16,
      align: 'right'
    });

  y += 96;

  // Declaration & Terms
  const terms =
    data.supplier.termsAndConditions ||
    'Goods once sold will be subject to NEXRA 3D return/cancellation policy. Subject to Hyderabad jurisdiction.';
  const declaration =
    data.supplier.declarationText ||
    'We declare that this document shows the actual price of the goods/services described and that all particulars are true and correct.';
  const declText = `Declaration: ${declaration}\nTerms: ${terms}${data.notes ? `\nNotes: ${data.notes}` : ''}`;
  doc.font(FONT_REGULAR).fontSize(6.3);
  const declH = doc.heightOfString(declText, { width: contentWidth, lineGap: 1.4 });
  ensureSpace(declH + 8);
  doc.fillColor('#64748b').font(FONT_REGULAR).fontSize(6.3).text(declText, margin, y, {
    width: contentWidth,
    lineGap: 1.4
  });

  // Page footer + optional diagonal watermark on every page
  const range = doc.bufferedPageRange();
  for (let i = range.start; i < range.start + range.count; i++) {
    doc.switchToPage(i);

    if (data.isSample) {
      doc.save();
      doc.opacity(0.09);
      doc.rotate(-35, { origin: [pageWidth / 2, pageHeight / 2] });
      doc
        .fillColor('#dc2626')
        .font(FONT_BOLD)
        .fontSize(44)
        .text('SAMPLE / NOT A TAX INVOICE', 40, pageHeight / 2 - 22, {
          width: pageWidth - 80,
          align: 'center'
        });
      doc.restore();
    }

    doc
      .fillColor('#94a3b8')
      .font(FONT_REGULAR)
      .fontSize(6.3)
      .text(
        `${data.supplier.legalName} • ${meta.titleLabel} ${data.documentNumber} • ${data.supplier.website || 'https://nexra3d.in'} • Page ${i + 1} of ${range.count}`,
        margin,
        pageHeight - 24,
        { width: contentWidth, align: 'center', lineBreak: false }
      );
  }

  doc.end();
  const buffer = await pdfPromise;
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  return { buffer, sha256, sizeBytes: buffer.length };
}
