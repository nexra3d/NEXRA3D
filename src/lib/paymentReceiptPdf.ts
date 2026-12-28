/**
 * Official NEXRA 3D Payment Acknowledgement / Advance Receipt PDF Generator
 *
 * Strictly separate from the final GST Tax Invoice (`N3D/XXX/2026-27`):
 * - Uses its own separate receipt numbering sequence (e.g., `RCP/001/2026-27`)
 * - Explicitly titled: `ADVANCE PAYMENT ACKNOWLEDGEMENT – NOT A TAX INVOICE`
 *   (or `PAYMENT ACKNOWLEDGEMENT – NOT A TAX INVOICE` for balance/installment/post-invoice receipts)
 * - Uses the exact same NEXRA 3D brand logo & LiberationSerif/NotoSerif font pairing
 *   so the ₹ glyph renders accurately across Linux/Cloudflare/Node environments.
 */

import PDFDocument from 'pdfkit';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { numberToIndianCurrencyWords } from './gstCompliance.js';

export interface PaymentReceiptPdfData {
  receiptNumber: string;
  receiptDate: Date | string;
  purpose: 'ADVANCE' | 'BALANCE' | 'INSTALLMENT' | 'FULL';
  customOrderId: string;
  orderTitle?: string | null;
  orderDescription?: string | null;
  hsnSacCode?: string | null;
  gstRate?: number | null;
  taxableAmount?: number | null;
  totalGstAmount?: number | null;
  isIntraState?: boolean;
  placeOfSupplyState?: string | null;
  finalInvoiceNumber?: string | null;
  supplier: {
    legalName: string;
    tradeName?: string | null;
    gstin?: string | null;
    addressLine1: string;
    addressLine2?: string | null;
    city: string;
    state: string;
    pincode: string;
    email?: string | null;
    phone?: string | null;
    website?: string | null;
    signatoryCompanyLine?: string | null;
    signatoryBrandLine?: string | null;
  };
  customer: {
    name: string;
    legalName?: string | null;
    billingType?: 'B2B' | 'B2C' | string;
    gstin?: string | null;
    phone?: string | null;
    email?: string | null;
    address?: string | null;
  };
  payment: {
    amountReceived: number;
    paymentMethod: string;
    paymentProvider: string;
    transactionReference?: string | null;
    verifiedAt?: Date | string | null;
    verificationSource?: string | null;
    adminRemarks?: string | null;
  };
  totals: {
    totalOrderAmount: number;
    totalReceivedToDate: number;
    outstandingBalance: number;
  };
  isSample?: boolean;
}

const PAGE_WIDTH = 595.32;
const PAGE_HEIGHT = 841.92;
const BOX_LEFT = 28.0;
const BOX_RIGHT = 567.32;
const BOX_W = BOX_RIGHT - BOX_LEFT;
const BOX_TOP = 28.0;
const BORDER_W = 0.6;

function fmtDateIst(d: Date | string | null | undefined): string {
  if (!d) return '-';
  const dt = d instanceof Date ? d : new Date(d);
  if (isNaN(dt.getTime())) return '-';
  const ist = new Date(dt.getTime() + 5.5 * 60 * 60 * 1000);
  const dd = String(ist.getUTCDate()).padStart(2, '0');
  const mm = String(ist.getUTCMonth() + 1).padStart(2, '0');
  const yyyy = ist.getUTCFullYear();
  return `${dd}-${mm}-${yyyy}`;
}

function fmtInr(amount: number | string | null | undefined): string {
  const n = Number(amount || 0);
  const safe = Number.isFinite(n) ? n : 0;
  return safe.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function resolveLogoBuffer(): Buffer | null {
  const candidates = [
    path.resolve(process.cwd(), 'src/assets/invoice/nexra3d_invoice_logo.png'),
    path.resolve(process.cwd(), 'public/assets/aistudio/Nexra_3D_logo_68e61069.jpeg'),
    path.resolve(process.cwd(), 'dist/assets/aistudio/Nexra_3D_logo_68e61069.jpeg')
  ];
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return fs.readFileSync(p);
    } catch {
      // continue
    }
  }
  return null;
}

function resolveFonts() {
  const find = (paths: string[]) => paths.find((p) => fs.existsSync(p)) || '';
  const serifReg = find([
    path.resolve(process.cwd(), 'src/assets/fonts/LiberationSerif-Regular.ttf'),
    '/usr/share/fonts/truetype/liberation/LiberationSerif-Regular.ttf',
    path.resolve(process.cwd(), 'src/assets/fonts/NotoSerif-Regular.ttf')
  ]);
  const serifBold = find([
    path.resolve(process.cwd(), 'src/assets/fonts/LiberationSerif-Bold.ttf'),
    '/usr/share/fonts/truetype/liberation/LiberationSerif-Bold.ttf',
    path.resolve(process.cwd(), 'src/assets/fonts/NotoSerif-Bold.ttf')
  ]);
  const rupeeReg = find([
    path.resolve(process.cwd(), 'src/assets/fonts/NotoSerif-Regular.ttf'),
    path.resolve(process.cwd(), 'src/assets/fonts/NotoSans-Regular.ttf')
  ]);
  const rupeeBold = find([
    path.resolve(process.cwd(), 'src/assets/fonts/NotoSerif-Bold.ttf'),
    path.resolve(process.cwd(), 'src/assets/fonts/NotoSans-Bold.ttf')
  ]);
  return { serifReg, serifBold, rupeeReg, rupeeBold };
}

export async function generatePaymentReceiptPdf(
  data: PaymentReceiptPdfData
): Promise<{ buffer: Buffer; sha256: string }> {
  const fonts = resolveFonts();
  const logoBuf = resolveLogoBuffer();

  const doc = new PDFDocument({
    size: [PAGE_WIDTH, PAGE_HEIGHT],
    margin: 0,
    info: {
      Title: `${data.receiptNumber} - Payment Acknowledgement`,
      Author: data.supplier.legalName || 'VL AEROSPACE PRIVATE LIMITED',
      Subject: `Payment Acknowledgement for Custom Order ${data.customOrderId} - NOT A TAX INVOICE`,
      Creator: 'NEXRA 3D Billing'
    }
  });

  let FONT_REG = 'Times-Roman';
  let FONT_BOLD = 'Times-Bold';
  let FONT_RUPEE_REG = 'Times-Roman';
  let FONT_RUPEE_BOLD = 'Times-Bold';
  let hasRupeeGlyph = false;

  if (fonts.serifReg) {
    doc.registerFont('ReceiptSerifReg', fonts.serifReg);
    FONT_REG = 'ReceiptSerifReg';
  }
  if (fonts.serifBold) {
    doc.registerFont('ReceiptSerifBold', fonts.serifBold);
    FONT_BOLD = 'ReceiptSerifBold';
  }
  if (fonts.rupeeReg) {
    doc.registerFont('ReceiptRupeeReg', fonts.rupeeReg);
    FONT_RUPEE_REG = 'ReceiptRupeeReg';
    hasRupeeGlyph = true;
  }
  if (fonts.rupeeBold) {
    doc.registerFont('ReceiptRupeeBold', fonts.rupeeBold);
    FONT_RUPEE_BOLD = 'ReceiptRupeeBold';
  }

  const chunks: Buffer[] = [];
  doc.on('data', (chunk: Buffer) => chunks.push(chunk));
  const donePromise = new Promise<Buffer>((resolve, reject) => {
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });

  const drawHLine = (x1: number, x2: number, y: number, lw = BORDER_W) => {
    doc.save().lineWidth(lw).strokeColor('#000000').moveTo(x1, y).lineTo(x2, y).stroke().restore();
  };
  const drawVLine = (x: number, y1: number, y2: number, lw = BORDER_W) => {
    doc.save().lineWidth(lw).strokeColor('#000000').moveTo(x, y1).lineTo(x, y2).stroke().restore();
  };
  const drawMoney = (
    amount: number,
    x: number,
    y: number,
    width: number,
    fontSize: number,
    opts?: { bold?: boolean; align?: 'left' | 'right' }
  ) => {
    const numStr = fmtInr(amount);
    const sym = hasRupeeGlyph ? '₹ ' : 'INR ';
    const fSym = opts?.bold ? FONT_RUPEE_BOLD : FONT_RUPEE_REG;
    const fNum = opts?.bold ? FONT_BOLD : FONT_REG;

    doc.font(fSym).fontSize(fontSize);
    const symW = doc.widthOfString(sym);
    doc.font(fNum).fontSize(fontSize);
    const numW = doc.widthOfString(numStr);
    const totalW = symW + numW;
    const startX = opts?.align === 'right' ? x + width - totalW : x;

    doc.fillColor('#000000').font(fSym).fontSize(fontSize).text(sym, startX, y, { lineBreak: false });
    doc.fillColor('#000000').font(fNum).fontSize(fontSize).text(numStr, startX + symW, y, { lineBreak: false });
  };

  // Watermark for samples
  if (data.isSample) {
    doc.save();
    doc.rotate(-35, { origin: [PAGE_WIDTH / 2, PAGE_HEIGHT / 2] });
    doc
      .fillColor('#DC2626')
      .fillOpacity(0.11)
      .font(FONT_BOLD)
      .fontSize(42)
      .text('SAMPLE — NOT A TAX INVOICE', 40, PAGE_HEIGHT / 2 - 20, { width: 520, align: 'center' });
    doc.restore();
  }

  // Outer Frame
  doc.save().lineWidth(BORDER_W).strokeColor('#000000').rect(BOX_LEFT, BOX_TOP, BOX_W, PAGE_HEIGHT - 90).stroke().restore();

  // Header Band
  const headerBottom = BOX_TOP + 114;
  drawHLine(BOX_LEFT, BOX_RIGHT, headerBottom);

  if (logoBuf) {
    try {
      doc.image(logoBuf, BOX_LEFT + 14, BOX_TOP + 10, { fit: [120, 74], valign: 'center' });
    } catch {
      // text fallback below
    }
  } else {
    doc.fillColor('#000000').font(FONT_BOLD).fontSize(22).text('NEXRA 3D', BOX_LEFT + 18, BOX_TOP + 34);
  }

  const isAdvanceTitle = data.purpose === 'ADVANCE';
  const mainTitle = isAdvanceTitle
    ? 'ADVANCE PAYMENT ACKNOWLEDGEMENT'
    : 'PAYMENT ACKNOWLEDGEMENT';

  doc
    .fillColor('#000000')
    .font(FONT_BOLD)
    .fontSize(15.5)
    .text(mainTitle, BOX_LEFT + 150, BOX_TOP + 24, { width: BOX_W - 166, align: 'right' });

  doc
    .fillColor('#991B1B')
    .font(FONT_BOLD)
    .fontSize(10.5)
    .text('NOT A TAX INVOICE', BOX_LEFT + 150, BOX_TOP + 46, { width: BOX_W - 166, align: 'right' });

  const purposeLabel =
    data.purpose === 'ADVANCE'
      ? 'Purpose: Advance Payment Towards Custom Order'
      : data.purpose === 'BALANCE'
      ? 'Purpose: Balance Payment Towards Custom Order'
      : data.purpose === 'INSTALLMENT'
      ? 'Purpose: Installment / Partial Payment'
      : 'Purpose: Full Payment Acknowledgement';
  doc
    .fillColor('#334155')
    .font(FONT_REG)
    .fontSize(9.2)
    .text(purposeLabel, BOX_LEFT + 150, BOX_TOP + 64, { width: BOX_W - 166, align: 'right' });

  // Company banner strip inside header
  const legalName = String(data.supplier.legalName || 'VL AEROSPACE PRIVATE LIMITED').toUpperCase();
  const tradeName = String(data.supplier.tradeName || 'NEXRA 3D').toUpperCase();
  doc
    .fillColor('#000000')
    .font(FONT_BOLD)
    .fontSize(11.6)
    .text(`${tradeName} (A BRAND OF ${legalName})`, BOX_LEFT + 10, BOX_TOP + 92, {
      width: BOX_W - 20,
      align: 'center'
    });

  // Sold By / Received From Band
  const midX = BOX_LEFT + BOX_W / 2;
  const partyTop = headerBottom;
  const partyBottom = partyTop + 118;
  drawVLine(midX, partyTop, partyBottom);
  drawHLine(BOX_LEFT, BOX_RIGHT, partyBottom);

  doc.fillColor('#000000').font(FONT_BOLD).fontSize(10.5).text('Received By', BOX_LEFT + 10, partyTop + 8);
  let sy = partyTop + 24;
  doc.font(FONT_BOLD).fontSize(9.8).text(data.supplier.legalName, BOX_LEFT + 10, sy, { width: midX - BOX_LEFT - 18 });
  sy = doc.y + 3;
  const supAddr = [
    data.supplier.addressLine1,
    data.supplier.addressLine2,
    `${data.supplier.city} – ${data.supplier.pincode} (${data.supplier.state})`
  ]
    .filter(Boolean)
    .join('\n');
  doc.font(FONT_REG).fontSize(9.2).text(supAddr, BOX_LEFT + 10, sy, { width: midX - BOX_LEFT - 18, lineGap: 1.8 });
  sy = doc.y + 4;
  if (data.supplier.gstin) {
    doc.font(FONT_BOLD).fontSize(9.1).text(`GSTIN/UIN: ${data.supplier.gstin}`, BOX_LEFT + 10, sy);
    sy = doc.y + 2;
  }
  if (data.supplier.email) {
    doc.font(FONT_REG).fontSize(9.0).text(`Email: ${data.supplier.email}`, BOX_LEFT + 10, sy);
  }

  doc.fillColor('#000000').font(FONT_BOLD).fontSize(10.5).text('Received From (Customer)', midX + 10, partyTop + 8);
  let cy = partyTop + 24;
  const custHeading = data.customer.legalName || data.customer.name || 'Customer';
  doc.font(FONT_BOLD).fontSize(9.8).text(custHeading, midX + 10, cy, { width: BOX_RIGHT - midX - 18 });
  cy = doc.y + 3;
  if (data.customer.legalName && data.customer.name && data.customer.legalName !== data.customer.name) {
    doc.font(FONT_REG).fontSize(9.0).text(`Attn: ${data.customer.name}`, midX + 10, cy);
    cy = doc.y + 2;
  }
  if (data.customer.address) {
    doc.font(FONT_REG).fontSize(9.0).text(data.customer.address, midX + 10, cy, { width: BOX_RIGHT - midX - 18, lineGap: 1.5 });
    cy = doc.y + 2;
  }
  if (data.customer.gstin) {
    doc.font(FONT_BOLD).fontSize(9.0).text(`GSTIN: ${data.customer.gstin}`, midX + 10, cy);
    cy = doc.y + 2;
  }
  if (data.customer.phone) {
    doc.font(FONT_REG).fontSize(9.0).text(`Phone: ${data.customer.phone}`, midX + 10, cy);
    cy = doc.y + 2;
  }
  if (data.customer.email) {
    doc.font(FONT_REG).fontSize(9.0).text(`Email: ${data.customer.email}`, midX + 10, cy);
  }

  // Receipt Metadata Strip
  const metaTop = partyBottom;
  const metaBottom = metaTop + 74;
  drawVLine(midX, metaTop, metaBottom);
  drawHLine(BOX_LEFT, BOX_RIGHT, metaBottom);

  const metaLeft = (label: string, val: string, y: number) => {
    doc.font(FONT_BOLD).fontSize(9.4).fillColor('#000000').text(label, BOX_LEFT + 10, y, { width: 112 });
    doc.font(FONT_REG).fontSize(9.4).fillColor('#000000').text(`:  ${val}`, BOX_LEFT + 122, y, { width: midX - BOX_LEFT - 130 });
  };
  metaLeft('Receipt No', data.receiptNumber, metaTop + 10);
  metaLeft('Receipt Date', fmtDateIst(data.receiptDate), metaTop + 29);
  metaLeft('Custom Order ID', data.customOrderId, metaTop + 48);

  const metaRight = (label: string, val: string, y: number) => {
    doc.font(FONT_BOLD).fontSize(9.4).fillColor('#000000').text(label, midX + 10, y, { width: 118 });
    doc.font(FONT_REG).fontSize(9.4).fillColor('#000000').text(`:  ${val}`, midX + 128, y, { width: BOX_RIGHT - midX - 136, ellipsis: true });
  };
  metaRight('Payment Method', data.payment.paymentMethod || data.payment.paymentProvider, metaTop + 10);
  metaRight('Transaction Ref', data.payment.transactionReference || '-', metaTop + 29);
  metaRight('Place of Supply', data.placeOfSupplyState || data.supplier.state || '-', metaTop + 48);

  // Payment Summary Table
  const tblTop = metaBottom;
  const tblHeaderH = 26;
  const tblHeaderBottom = tblTop + tblHeaderH;
  drawHLine(BOX_LEFT, BOX_RIGHT, tblHeaderBottom);

  const descColW = BOX_W - 160;
  drawVLine(BOX_LEFT + descColW, tblTop, tblTop + 132);

  doc.font(FONT_BOLD).fontSize(10.0).text('Particulars', BOX_LEFT + 12, tblTop + 7.5);
  doc.font(FONT_BOLD).fontSize(10.0).text('Amount (INR)', BOX_LEFT + descColW + 10, tblTop + 7.5, {
    width: 140,
    align: 'right'
  });

  const orderDescLines = [
    data.orderTitle || 'Custom 3D Printed Order',
    data.hsnSacCode ? `HSN/SAC: ${data.hsnSacCode}` : null,
    data.gstRate != null && data.gstRate > 0
      ? `Applicable GST Rate on Final Order: ${data.gstRate}% (${data.isIntraState ? 'CGST + SGST' : 'IGST'})`
      : null,
    data.orderDescription ? String(data.orderDescription).slice(0, 140) : null,
    `Payment Date: ${fmtDateIst(data.payment.verifiedAt || data.receiptDate)} | Verification: ${data.payment.verificationSource || 'VERIFIED'}`
  ].filter(Boolean) as string[];

  doc.font(FONT_BOLD).fontSize(10.2).text(`${mainTitle} (${data.purpose})`, BOX_LEFT + 12, tblHeaderBottom + 10, {
    width: descColW - 24
  });
  let dy = doc.y + 4;
  for (const line of orderDescLines) {
    doc.font(FONT_REG).fontSize(8.9).fillColor('#334155').text(line, BOX_LEFT + 12, dy, { width: descColW - 24 });
    dy = doc.y + 2.5;
  }

  doc.fillColor('#000000');
  drawMoney(data.payment.amountReceived, BOX_LEFT + descColW + 10, tblHeaderBottom + 12, 140, 11.5, {
    bold: true,
    align: 'right'
  });

  const tblBottom = tblTop + 132;
  drawHLine(BOX_LEFT, BOX_RIGHT, tblBottom);

  // Order Financial Balance Breakdown
  const balTop = tblBottom;
  const balBottom = balTop + 106;
  drawVLine(BOX_LEFT + descColW, balTop, balBottom);
  drawHLine(BOX_LEFT, BOX_RIGHT, balBottom);

  const words = numberToIndianCurrencyWords(data.payment.amountReceived).replace(/\.+$/, '');
  doc.font(FONT_BOLD).fontSize(9.8).text('Amount Received (in words)', BOX_LEFT + 12, balTop + 10);
  doc.font(FONT_REG).fontSize(9.6).text(`${words}.`, BOX_LEFT + 12, balTop + 26, { width: descColW - 24 });

  if (data.payment.adminRemarks) {
    doc.font(FONT_BOLD).fontSize(9.2).text('Remarks:', BOX_LEFT + 12, balTop + 56);
    doc.font(FONT_REG).fontSize(8.9).text(String(data.payment.adminRemarks).slice(0, 180), BOX_LEFT + 12, balTop + 70, {
      width: descColW - 24
    });
  }

  const drawBalRow = (label: string, val: number, y: number, bold = false) => {
    doc.font(bold ? FONT_BOLD : FONT_REG).fontSize(9.4).fillColor('#000000').text(label, BOX_LEFT + descColW - 116, y, {
      width: 108,
      align: 'right'
    });
    drawMoney(val, BOX_LEFT + descColW + 10, y, 140, 9.6, { bold, align: 'right' });
  };
  drawBalRow('Total Order Value', data.totals.totalOrderAmount, balTop + 12);
  drawBalRow('This Payment', data.payment.amountReceived, balTop + 34, true);
  drawBalRow('Total Received', data.totals.totalReceivedToDate, balTop + 56);
  drawBalRow('Outstanding Bal.', data.totals.outstandingBalance, balTop + 78, true);

  // Tax Disclosure Note
  const discTop = balBottom;
  const discBottom = discTop + 88;
  drawHLine(BOX_LEFT, BOX_RIGHT, discBottom);

  doc.font(FONT_BOLD).fontSize(9.6).fillColor('#991B1B').text('Important Statutory Notice', BOX_LEFT + 12, discTop + 10);
  const disclosureLines = [
    '• This document is solely a payment acknowledgement confirming receipt of money towards the referenced Custom Order.',
    '• IT IS NOT A GST TAX INVOICE. A final GST Tax Invoice (or applicable statutory document) will be issued under the single Custom Order ID after full payable settlement, or as per applicable statutory issuance rules.',
    data.finalInvoiceNumber
      ? `• Reference Final Invoice Already Issued: ${data.finalInvoiceNumber}. This acknowledgement records a subsequent payment without altering the issued invoice.`
      : '• Do not claim Input Tax Credit (ITC) on the basis of this payment acknowledgement alone.'
  ];
  let ny = discTop + 26;
  doc.fillColor('#1E293B').font(FONT_REG).fontSize(8.5);
  for (const dl of disclosureLines) {
    doc.text(dl, BOX_LEFT + 12, ny, { width: BOX_W - 24, lineGap: 1.5 });
    ny = doc.y + 3;
  }

  // Authorised Signatory Band
  const sigTop = discBottom;
  const sigBottom = PAGE_HEIGHT - 62;
  drawVLine(midX, sigTop, sigBottom);

  doc.fillColor('#000000').font(FONT_BOLD).fontSize(9.6).text('Receipt Verification', BOX_LEFT + 12, sigTop + 14);
  doc.font(FONT_REG).fontSize(8.8).fillColor('#334155').text(
    `Order ID: ${data.customOrderId}\nProvider: ${data.payment.paymentProvider}\nStatus: VERIFIED\nIssued: ${fmtDateIst(data.receiptDate)}`,
    BOX_LEFT + 12,
    sigTop + 32,
    { lineGap: 3 }
  );

  const sigLine1 =
    data.supplier.signatoryCompanyLine?.trim() || `For ${data.supplier.tradeName || 'NEXRA 3D'}`;
  const sigLine2 =
    data.supplier.signatoryBrandLine?.trim() ||
    `(A Brand of ${legalName.replace(/PRIVATE LIMITED/i, 'PVT LTD')})`;

  doc.fillColor('#000000').font(FONT_BOLD).fontSize(10.8).text(sigLine1, midX + 10, sigTop + 14, {
    width: BOX_RIGHT - midX - 20,
    align: 'center'
  });
  doc.font(FONT_BOLD).fontSize(9.8).text(sigLine2, midX + 10, sigTop + 31, {
    width: BOX_RIGHT - midX - 20,
    align: 'center'
  });
  doc.font(FONT_BOLD).fontSize(10.2).text('Authorised Signatory', midX + 10, sigBottom - 26, {
    width: BOX_RIGHT - midX - 20,
    align: 'center'
  });

  // Footer
  doc
    .fillColor('#000000')
    .font(FONT_REG)
    .fontSize(9.2)
    .text('This is a computer-generated payment acknowledgement — NOT A TAX INVOICE', BOX_LEFT, PAGE_HEIGHT - 44, {
      width: BOX_W,
      align: 'center'
    });

  doc.end();
  const buffer = await donePromise;
  const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
  return { buffer, sha256 };
}
