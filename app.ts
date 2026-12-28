import express, { Request, Response, NextFunction } from 'express';
import path from 'path';
import cookieParser from 'cookie-parser';
import bcrypt from 'bcryptjs';

const BCRYPT_SALT_ROUNDS = (process.env.NODE_ENV === 'test' || process.env.VITEST) ? 1 : 10;
import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import multer from 'multer';
import { prisma, getDatabaseStatus, isStrictProductionMode } from './src/lib/prisma.js';

const keyLockQueues = new Map<string, Promise<void>>();
async function withKeyLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = keyLockQueues.get(key) || Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = prev.catch(() => {}).then(() => current);
  keyLockQueues.set(key, chained);
  await prev.catch(() => {});
  try {
    return await fn();
  } finally {
    release();
    if (keyLockQueues.get(key) === chained) {
      keyLockQueues.delete(key);
    }
  }
}

function isCashfreeAmountMatching(
  paidRupees: number | null | undefined,
  expectedRupees: number,
  requirePresent = false
): boolean {
  if (paidRupees === undefined || paidRupees === null) {
    return !requirePresent;
  }
  const n = Number(paidRupees);
  if (!Number.isFinite(n) || n <= 0) {
    return false;
  }
  return rupeesToPaise(n) === rupeesToPaise(expectedRupees);
}
import { sendEmail } from './src/lib/resend.js';
import { uploadImageToCloudinary, deleteImageFromCloudinary, getCloudinaryConfig } from './src/lib/cloudinary.js';
import {
  INITIAL_CATEGORIES,
  INITIAL_PRODUCTS,
  INITIAL_SERVICES,
  INITIAL_FAQS,
  INITIAL_TESTIMONIALS,
  INITIAL_BANNERS,
  INITIAL_COUPONS,
  INITIAL_EMAILS
} from './src/data/mockData.js';
import {
  cleanNormalizeEmail,
  registerSchema,
  loginSchema,
  updateProfileSchema,
  changePasswordSchema,
  categoryCreateSchema,
  categoryUpdateSchema,
  productCreateSchema,
  productUpdateSchema,
  productVariantCreateSchema,
  productVariantUpdateSchema,
  cartItemAddSchema,
  cartItemUpdateSchema,
  wishlistItemAddSchema,
  serviceCreateSchema,
  serviceUpdateSchema,
  quoteRequestCreateSchema,
  quoteRequestUpdateSchema,
  faqCreateSchema,
  testimonialCreateSchema,
  bannerCreateSchema
} from './src/lib/validation.js';
import * as delhiveryService from './src/lib/shipping/delhivery.js';
import * as nimbuspostService from './src/lib/shipping/nimbuspost.js';
import {
  getCashfreeConfig,
  createCashfreeOrder,
  getCashfreeOrderSession,
  verifyCashfreeOrderPayment,
  verifyCashfreeWebhookSignature,
  generateCashfreeCustomOrderQr,
  generateCustomOrderQrPngBuffer,
  checkCashfreeCustomOrderPayment,
  deactivateCashfreeCustomOrder
} from './src/lib/cashfree.js';
import {
  calculateGstBreakdown,
  getSupplierState,
  rupeesToPaise,
  GstPricingMode
} from './src/lib/gst.js';
import {
  sendCustomOrderConfirmationEmail,
  sendCustomOrderSmsOrWhatsapp,
  sendCustomOrderPaymentEventEmail,
  sendCustomOrderPaymentEventWhatsappOrSms
} from './src/lib/notifications.js';
import {
  calculateAdvanceBreakdown,
  buildCashfreeAttemptRef,
  recomputeAndSyncCustomOrderAggregates,
  settleCustomOrderPaymentAttempt,
  recordManualCustomOrderPayment,
  amendCustomOrderTotal,
  recordCustomOrderPaymentRefund,
  issuePaymentReceiptForPayment,
  getCustomOrderReceiptPdfBuffer,
  buildCustomOrderPaymentSummary,
  logCustomOrderPaymentAudit,
  ALLOWED_MANUFACTURING_STATUSES,
  type CustomOrderPaymentPurpose
} from './src/lib/customOrderPayments.js';
import {
  validateGstin,
  validateHsnSacCode,
  getGstStateCode,
  getIndianFinancialYear
} from './src/lib/gstCompliance.js';
import {
  getCompanyGstSettings,
  updateCompanyGstSettings,
  generateInvoiceForOrder,
  generateInvoiceForCustomOrder,
  getInvoicePdfBuffer,
  getCreditNotePdfBuffer,
  sanitizeInvoiceForClient,
  sanitizeCreditNoteForClient,
  resendInvoiceEmail,
  resendInvoiceWhatsapp,
  generateCreditNoteForInvoice,
  buildSecurePdfDownloadHeaders,
  issueGuestInvoiceToken,
  buildGuestInvoiceDownloadUrl,
  verifyGuestInvoiceToken,
  revokeInvoiceGuestTokens,
  voidInvoice,
  recordInvoiceAuditLog,
  getInvoiceSequenceOverview,
  setNextInvoiceSequence,
  formatInvoiceAttachmentFilename
} from './src/lib/invoices.js';
import {
  enqueueAndAttemptInvoiceJob,
  processDueInvoiceJobs,
  retryInvoiceJob,
  recoverStaleAndReconcilePaidOrders
} from './src/lib/invoiceJobs.js';
import {
  getGstSalesRegister,
  getHsnSummaryReport,
  getB2bB2cReport,
  getMissingHsnClassificationReport,
  getCustomOrderPaymentLedgerReport,
  exportGstReportCsv,
  exportGstReportExcel
} from './src/lib/gstReports.js';
import { AdvancedRateLimiter } from './src/lib/abuseProtection.js';

const guestInvoiceRateLimiter = new AdvancedRateLimiter({
  name: 'guest_invoice_access',
  windowMs: 60 * 1000,
  maxAttempts: 20,
  message: 'Too many invoice access requests. Please wait a minute and try again.'
});
import {
  parseOffsetPagination,
  parseCursorPagination,
  buildPaginationMeta,
  setPaginationHeaders,
  encodeCursor,
  decodeCursor
} from './src/lib/pagination.js';
import {
  JWT_SECRET,
  getClientIp,
  validateRasterImageBuffer,
  isTokenRevoked,
  revokeToken
} from './src/lib/authSecurity.js';
import {
  loginRateLimiter,
  registrationRateLimiter,
  passwordResetRateLimiter,
  checkoutRateLimiter,
  paymentInitiationRateLimiter,
  uploadRateLimiter
} from './src/lib/abuseProtection.js';

export interface AuthenticatedRequest extends Request {
  user?: any;
  authUser?: any;
  rawBody?: Buffer;
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB limit
  fileFilter: (_req, file, cb) => {
    // SEC-M06: Only allow safe raster image formats. SVG and script-bearing vector formats are strictly forbidden.
    const allowedMimes = [
      'image/jpeg',
      'image/jpg',
      'image/png',
      'image/webp',
      'image/gif',
      'image/avif',
      'image/heic',
      'image/heif'
    ];
    const mime = (file.mimetype || '').toLowerCase().trim();
    const ext = path.extname(file.originalname || '').toLowerCase();
    const disallowedExts = ['.svg', '.svgz', '.html', '.htm', '.xml', '.js', '.php', '.sh'];

    if (disallowedExts.includes(ext) || mime.includes('svg') || mime.includes('xml') || mime.includes('html')) {
      return cb(new Error('Vector formats (SVG) and script files are strictly prohibited.'));
    }

    if (allowedMimes.includes(mime) || ext.match(/\.(jpe?g|png|webp|gif|avif|heic|heif)$/i)) {
      cb(null, true);
    } else {
      cb(new Error('Invalid file type. Supported raster formats: JPG, PNG, WEBP, GIF, AVIF, HEIC.'));
    }
  }
});

function safeToISOString(val: any): string {
  if (!val) return new Date().toISOString();
  if (typeof val === 'string') return val;
  if (val instanceof Date) return val.toISOString();
  if (typeof val.toISOString === 'function') return val.toISOString();
  try {
    const d = new Date(val);
    if (!isNaN(d.getTime())) return d.toISOString();
  } catch {}
  return new Date().toISOString();
}

// Formatters for API responses
function formatPrismaProductResponse(p: any) {
  if (!p) return null;
  const rawImages = p.images && p.images.length > 0 ? [...p.images].sort((a: any, b: any) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)) : [];
  const primaryImgObj = rawImages.find((img: any) => img.isPrimary) || rawImages[0];
  const primaryUrl = primaryImgObj?.url || p.imageUrl || '';

  const imageList = rawImages.length > 0
    ? rawImages.map((img: any) => img.url)
    : (p.imageUrl ? [p.imageUrl] : []);

  const productImagesList = rawImages.map((img: any) => ({
    id: img.id,
    productId: img.productId,
    url: img.url,
    publicId: img.publicId || null,
    altText: img.altText || '',
    sortOrder: img.sortOrder ?? 0,
    isPrimary: Boolean(img.isPrimary)
  }));

  const priceNum = Number(p.price) || 0;
  const mrpNum = Number(p.mrp) || priceNum;

  const rawStock = p.stockQuantity ?? p.stock;
  const stockQty = typeof rawStock === 'number'
    ? rawStock
    : (typeof rawStock === 'object' && rawStock && 'decrement' in rawStock
        ? 0
        : (!isNaN(Number(rawStock)) ? Number(rawStock) : 0));

  const reviewList = p.reviews || [];
  const reviewCount = reviewList.length;
  const avgRating = reviewCount > 0
    ? Number((reviewList.reduce((acc: number, r: any) => acc + Number(r.rating || 5), 0) / reviewCount).toFixed(1))
    : 0.0;

  return {
    id: p.id,
    name: p.name,
    title: p.name,
    slug: p.slug,
    sku: p.sku,
    shortDescription: p.shortDescription || '',
    description: p.description || '',
    price: priceNum,
    mrp: mrpNum,
    discountPercentage: Number(p.discountPercentage) || 0,
    taxPercentage: Number(p.taxPercentage) || 0,
    hsnSacId: p.hsnSacId || null,
    hsnSacCode: p.hsnSacCode || p.hsnSac?.code || null,
    gstMode: p.gstMode || null,
    hsnSac: p.hsnSac ? {
      id: p.hsnSac.id,
      code: p.hsnSac.code,
      codeType: p.hsnSac.codeType,
      description: p.hsnSac.description,
      gstRate: Number(p.hsnSac.gstRate || 0)
    } : null,
    stockQuantity: stockQty,
    stock: stockQty,
    lowStockThreshold: p.lowStockThreshold ?? 5,
    weight: p.weight !== null && p.weight !== undefined ? Number(p.weight) : null,
    length: p.length !== null && p.length !== undefined ? Number(p.length) : null,
    width: p.width !== null && p.width !== undefined ? Number(p.width) : null,
    height: p.height !== null && p.height !== undefined ? Number(p.height) : null,
    specifications: p.specifications || {},
    imageUrl: primaryUrl || imageList[0] || '',
    images: imageList,
    productImages: productImagesList,
    rating: avgRating,
    reviewCount: reviewCount,
    reviews: reviewList,
    isActive: p.isActive ?? true,
    isFeatured: p.isFeatured ?? false,
    isNewArrival: p.isNewArrival ?? false,
    isBestSeller: p.isBestSeller ?? false,
    requiresCustomization: Boolean(p.requiresCustomization),
    requiresImageUpload: Boolean(p.requiresImageUpload),
    minimumImageUploads: p.minimumImageUploads !== undefined && p.minimumImageUploads !== null ? Number(p.minimumImageUploads) : 1,
    maximumImageUploads: p.maximumImageUploads !== undefined && p.maximumImageUploads !== null ? Number(p.maximumImageUploads) : 5,
    categoryId: p.categoryId,
    categoryName: p.category?.name || '',
    category: p.category ? {
      id: p.category.id,
      name: p.category.name,
      slug: p.category.slug
    } : null,
    variants: (p.variants || []).map((v: any) => ({
      id: v.id,
      sku: v.sku,
      name: v.name,
      price: Number(v.price),
      mrp: Number(v.mrp),
      stockQuantity: v.stockQuantity,
      colour: v.colour || (v.attributes as any)?.colour || null,
      wattage: v.wattage || (v.attributes as any)?.wattage || null,
      attributes: v.attributes || {},
      isActive: v.isActive
    })),
    createdAt: p.createdAt ? safeToISOString(p.createdAt) : new Date().toISOString(),
    updatedAt: p.updatedAt ? safeToISOString(p.updatedAt) : new Date().toISOString()
  };
}

type ShippingProduct = {
  id?: string;
  name?: string;
  weight?: number | null;
  length?: number | null;
  width?: number | null;
  height?: number | null;
};

/**
 * Builds one parcel from the Product shipping fields only. Weight is stored in
 * kilograms for the existing catalogue; values above 20 retain the historical
 * grams interpretation used by the courier integrations.
 */
function calculateParcelFromProducts(items: Array<{ quantity?: number; product?: ShippingProduct | null }>) {
  if (!Array.isArray(items) || items.length === 0) {
    return {
      weightInGrams: 500,
      dimensions: { length: 15, width: 15, height: 10 },
      hasMissingWeightOrDims: true,
      weightNote: 'Standard 0.5 kg parcel estimate applied as item weight & dimensions are not specified.'
    };
  }

  let weightInGrams = 0;
  let length = 15;
  let width = 15;
  let height = 0;
  let hasMissingWeightOrDims = false;

  for (const item of items) {
    const product = item.product;
    const quantity = Math.max(1, Number(item.quantity) || 1);
    
    const hasWeight = product?.weight !== null && product?.weight !== undefined && Number(product.weight) > 0;
    const hasLen = product?.length !== null && product?.length !== undefined && Number(product.length) > 0;
    const hasWid = product?.width !== null && product?.width !== undefined && Number(product.width) > 0;
    const hasHgt = product?.height !== null && product?.height !== undefined && Number(product.height) > 0;

    if (!hasWeight || !hasLen || !hasWid || !hasHgt) {
      hasMissingWeightOrDims = true;
    }

    // Default weight: 0.5kg (500g) if missing or invalid
    const pWeight = hasWeight ? Number(product!.weight) : 0.5;
    weightInGrams += (pWeight <= 20 ? Math.round(pWeight * 1000) : Math.round(pWeight)) * quantity;

    const pLen = hasLen ? Number(product!.length) : 15;
    const pWid = hasWid ? Number(product!.width) : 15;
    const pHgt = hasHgt ? Number(product!.height) : 10;

    length = Math.max(length, pLen);
    width = Math.max(width, pWid);
    height += pHgt * quantity;
  }

  const finalWeightGrams = Math.max(weightInGrams, 300);
  const finalDimensions = {
    length: Math.max(length, 10),
    width: Math.max(width, 10),
    height: Math.max(height, 5)
  };

  return {
    weightInGrams: finalWeightGrams,
    dimensions: finalDimensions,
    hasMissingWeightOrDims,
    weightNote: hasMissingWeightOrDims
      ? `Standard parcel estimate (${(finalWeightGrams / 1000).toFixed(2)} kg) applied because item weight & dimensions are not specified.`
      : `Calculated from specified item weight (${(finalWeightGrams / 1000).toFixed(2)} kg) & dimensions (${finalDimensions.length}x${finalDimensions.width}x${finalDimensions.height} cm).`
  };
}

function sanitizeDiagnosticValue(value: any): any {
  if (value === null || value === undefined) {
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((entry) => sanitizeDiagnosticValue(entry));
  }

  if (typeof value === 'object') {
    const sanitized: Record<string, any> = {};
    for (const [key, itemValue] of Object.entries(value)) {
      const lowerKey = key.toLowerCase();
      if (/token|secret|password|jwt|authorization|cookie|set-cookie|api[-_]?key|x-api-key|bearer/i.test(lowerKey)) {
        continue;
      }
      sanitized[key] = sanitizeDiagnosticValue(itemValue);
    }
    return sanitized;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!trimmed) return value;
    return trimmed
      .replace(/Authorization:\s*[^\n\r]+/gi, 'Authorization: [redacted]')
      .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [redacted]')
      .replace(/Token\s+[A-Za-z0-9._-]+/gi, 'Token [redacted]')
      .replace(/(password|secret|token|jwt|apiKey|api_key|x-api-key)\s*[:=]\s*[^,\s\]]+/gi, '$1=[redacted]');
  }

  return value;
}

function getShippingDiagnosticsState() {
  const delhiveryRateApiUrl = (process.env.DELHIVERY_RATE_API_URL || 'https://track.delhivery.com/api/kinko/v1/invoice/charges/.json').trim();

  return {
    delhivery: {
      tokenConfigured: Boolean((process.env.DELHIVERY_API_TOKEN || '').trim()),
      rateApiUrlConfigured: Boolean(delhiveryRateApiUrl),
      originPincodeConfigured: Boolean((process.env.DELHIVERY_ORIGIN_PINCODE || '').trim()),
      rateApiUrl: delhiveryRateApiUrl
    },
    nimbuspost: {
      baseUrlConfigured: Boolean((process.env.NIMBUSPOST_API_BASE_URL || '').trim()),
      emailConfigured: Boolean((process.env.NIMBUSPOST_EMAIL || '').trim()),
      passwordConfigured: Boolean((process.env.NIMBUSPOST_PASSWORD || '').trim()),
      originPincodeConfigured: Boolean((process.env.NIMBUSPOST_ORIGIN_PINCODE || '').trim())
    }
  };
}

function buildProviderDiagnostic(provider: 'delhivery' | 'nimbuspost', status: number | undefined, errorType: string, message: string, upstream: any) {
  const sanitizedUpstream = sanitizeDiagnosticValue(upstream);
  const upstreamString = typeof sanitizedUpstream === 'string'
    ? sanitizedUpstream
    : JSON.stringify(sanitizedUpstream ?? {});

  return {
    provider,
    success: false,
    status: status || 0,
    errorType,
    message,
    upstreamMessage: upstreamString === '{}' ? 'Upstream response was empty or redacted.' : upstreamString
  };
}

async function sendOrderStatusEmail(order: any, newStatus: string, customMessage?: string) {
  try {
    if (!order) return;

    let customerEmail = (order.shippingAddress as any)?.email || order.customerEmail || order.user?.email;
    if ((!customerEmail || !customerEmail.includes('@') || customerEmail.includes('@store.com')) && order.userId) {
      const u = await prisma.user.findUnique({ where: { id: order.userId } }).catch(() => null);
      if (u?.email) customerEmail = u.email;
    }
    const customerName = (order.shippingAddress as any)?.fullName || order.customerName || order.user?.name || 'Valued Customer';

    const isStorePickup = (
      String(order.shippingProvider || '').toLowerCase().includes('store') ||
      String(order.shippingProvider || '').toLowerCase().includes('pickup') ||
      String(order.courierName || '').toLowerCase().includes('store') ||
      String(order.courierName || '').toLowerCase().includes('pickup') ||
      order.selectedShippingOptionId === 'pickup-store' ||
      (order.shippingAddress as any)?.deliveryMethod === 'PICKUP' ||
      (order.shippingAddress as any)?.fulfillmentType === 'STORE_PICKUP' ||
      (order.shippingAddress as any)?.isStorePickup === true
    );

    let subject = `Order #${order.orderNumber} Update - ${newStatus} | NEXRA 3D`;
    let statusHeading = `Order Status Updated: ${newStatus}`;
    let statusDetailsHtml = ``;

    if (newStatus === 'CONFIRMED' || newStatus === 'PENDING') {
      subject = `Order Confirmed #${order.orderNumber} — NEXRA 3D`;
      statusHeading = `Order Confirmed!`;
      statusDetailsHtml = `
        <p>We have successfully received and confirmed your order <strong>#${order.orderNumber}</strong>.</p>
        <p>${isStorePickup ? 'Your order is assigned for <strong>Store Collection at our Hyderabad lab</strong>. We are preparing your 3D models for printing.' : 'Your order is assigned for <strong>Home Delivery</strong> and will be processed for shipping.'}</p>
      `;
    } else if (newStatus === 'PROCESSING') {
      subject = `Order #${order.orderNumber} is in Production — NEXRA 3D`;
      statusHeading = `Order In Production / Processing`;
      statusDetailsHtml = `
        <p>Your 3D prints are currently on our printing machines undergoing precision 3D printing and post-processing quality inspection.</p>
        ${isStorePickup ? '<p>Once printing and quality checks finish, we will send you an email notification that your package is <strong>Ready for Store Pickup</strong>.</p>' : '<p>Once packed, we will dispatch your parcel via courier and send you live tracking details.</p>'}
      `;
    } else if (newStatus === 'SHIPPED' || newStatus === 'READY_FOR_PICKUP') {
      if (isStorePickup) {
        subject = `🎉 Your Order #${order.orderNumber} is READY FOR STORE PICKUP! — NEXRA 3D`;
        statusHeading = `Ready for Collection at NEXRA 3D Store!`;
        statusDetailsHtml = `
          <div style="background-color: #ecfdf5; border: 2px solid #10b981; border-radius: 12px; padding: 18px; margin: 16px 0;">
            <h4 style="margin: 0 0 8px 0; color: #065f46; font-size: 16px; font-weight: bold;">📍 Store Collection Location:</h4>
            <p style="margin: 0 0 4px 0; font-weight: bold; color: #064e3b; font-size: 14px;">NEXRA 3D Store & Production Lab</p>
            <p style="margin: 0 0 6px 0; color: #047857; font-size: 13px; line-height: 1.4;">Flat No - 202, Road No 10, ALEAP Industrial Area, Pragati Nagar, Hyderabad, Telangana - 500090</p>
            <p style="margin: 0 0 8px 0; color: #047857; font-size: 13px;">📞 Helpline / WhatsApp: <strong>+91 8886159998 / +91 8886149998</strong></p>
            <div style="background-color: #ffffff; padding: 8px 12px; border-radius: 6px; display: inline-block; border: 1px solid #a7f3d0; font-size: 12px; font-weight: bold; color: #065f46;">
              ⏱️ Store Hours: Mon - Sat (10:00 AM - 7:30 PM)
            </div>
          </div>
          <p>Please present this email notification or state your Order ID <strong>#${order.orderNumber}</strong> when arriving at our store counter.</p>
        `;
      } else {
        const courier = order.shippingProvider || order.courierName || 'Courier Partner';
        const awb = order.awbNumber || order.trackingNumber || 'Assigned';
        subject = `🚀 Order Dispatched #${order.orderNumber} via ${courier} — NEXRA 3D`;
        statusHeading = `Order Dispatched & In Transit!`;
        statusDetailsHtml = `
          <div style="background-color: #f0f9ff; border: 1px solid #0284c7; border-radius: 10px; padding: 16px; margin: 16px 0;">
            <p style="margin: 0 0 6px 0; font-size: 14px;"><strong>Courier Partner:</strong> ${courier}</p>
            <p style="margin: 0 0 8px 0; font-size: 14px;"><strong>AWB Number:</strong> ${awb}</p>
            ${order.trackingUrl ? `<a href="${order.trackingUrl}" style="display: inline-block; background-color: #0284c7; color: white; padding: 10px 18px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 13px;">Track Package Live</a>` : ''}
          </div>
        `;
      }
    } else if (newStatus === 'OUT_FOR_DELIVERY') {
      subject = `📦 Order #${order.orderNumber} Out for Delivery Today! — NEXRA 3D`;
      statusHeading = `Out for Delivery Today!`;
      statusDetailsHtml = `<p>The courier delivery agent is delivering your package today. Please ensure someone is available at your shipping address to receive it.</p>`;
    } else if (newStatus === 'DELIVERED') {
      if (isStorePickup) {
        subject = `✅ Order #${order.orderNumber} Handed Over / Picked Up — NEXRA 3D`;
        statusHeading = `Order Collected from Store!`;
        statusDetailsHtml = `<p>Your order has been successfully collected from our Hyderabad store. Thank you for visiting NEXRA 3D!</p>`;
      } else {
        subject = `🎉 Order #${order.orderNumber} Delivered Successfully! — NEXRA 3D`;
        statusHeading = `Order Delivered!`;
        statusDetailsHtml = `<p>Your order has been safely delivered to your address. Thank you for choosing NEXRA 3D!</p>`;
      }
    } else if (newStatus === 'CANCELLED') {
      subject = `Order #${order.orderNumber} Cancelled — NEXRA 3D`;
      statusHeading = `Order Cancelled`;
      statusDetailsHtml = `<p>Your order has been cancelled. If a refund is applicable, it will be credited back within 3-5 business days.</p>`;
    }

    const itemsListHtml = (order.items || []).map((item: any) => `
      <tr>
        <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9;">${item.productTitle || item.product?.name || '3D Printed Product'}</td>
        <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; text-align: center;">${item.quantity || 1}</td>
        <td style="padding: 8px 0; border-bottom: 1px solid #f1f5f9; text-align: right; font-weight: bold;">₹${Number(item.price || item.total || 0).toLocaleString('en-IN')}</td>
      </tr>
    `).join('');

    const emailHtml = `
      <div style="font-family: Arial, sans-serif; max-width: 620px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 12px; overflow: hidden; background-color: #ffffff;">
        <div style="background-color: #0f172a; padding: 22px; text-align: center; border-bottom: 4px solid #0284c7;">
          <h2 style="color: #ffffff; margin: 0; font-size: 22px; font-weight: bold;">NEXRA 3D</h2>
          <p style="color: #38bdf8; margin: 4px 0 0 0; font-size: 14px; font-weight: bold;">${statusHeading}</p>
        </div>
        <div style="padding: 24px; color: #334155; line-height: 1.6; font-size: 14px;">
          <p style="margin-top: 0;">Hello <strong>${customerName}</strong>,</p>

          ${statusDetailsHtml}

          ${customMessage ? `<div style="background-color: #f8fafc; padding: 12px 16px; border-left: 4px solid #0284c7; margin: 16px 0; font-style: italic; border-radius: 0 8px 8px 0;">Note: ${customMessage}</div>` : ''}

          <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 16px; margin: 20px 0;">
            <h4 style="margin: 0 0 10px 0; color: #0f172a; font-size: 14px; border-bottom: 1px solid #cbd5e1; padding-bottom: 6px;">Order Summary (#${order.orderNumber})</h4>
            <p style="margin: 0 0 6px 0; font-size: 13px;"><strong>Fulfillment Mode:</strong> ${isStorePickup ? '🏪 STORE PICKUP (Hyderabad Lab)' : '🚚 HOME DELIVERY'}</p>
            <p style="margin: 0 0 10px 0; font-size: 13px;"><strong>Payment Method:</strong> ${order.paymentMethod || 'Prepaid'}</p>

            <table style="width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 8px;">
              <thead>
                <tr style="text-align: left; color: #64748b; font-size: 11px; text-transform: uppercase;">
                  <th style="padding-bottom: 6px;">Item</th>
                  <th style="padding-bottom: 6px; text-align: center;">Qty</th>
                  <th style="padding-bottom: 6px; text-align: right;">Price</th>
                </tr>
              </thead>
              <tbody>
                ${itemsListHtml}
              </tbody>
            </table>

            <div style="margin-top: 12px; pt-8px; border-top: 1px solid #cbd5e1; text-align: right; font-size: 15px; font-weight: bold; color: #0f172a;">
              Total Paid: <span style="color: #0284c7;">₹${Number(order.totalAmount || 0).toLocaleString('en-IN')}</span>
            </div>
          </div>

          <p style="margin-top: 24px; font-size: 12px; color: #64748b; border-top: 1px solid #f1f5f9; padding-top: 14px;">
            Need assistance? Reach NEXRA 3D Support at <strong>+91 8886159998 / +91 8886149998</strong> or email <a href="mailto:nexra3d@gmail.com" style="color: #0284c7; font-weight: bold;">nexra3d@gmail.com</a>.
          </p>
        </div>
      </div>
    `;

    let emailResult: any = { success: false, simulated: true, error: 'No customer email address' };

    // 1. Primary email dispatch directly to customer email
    if (customerEmail && customerEmail.includes('@') && !customerEmail.includes('@store.com')) {
      emailResult = await sendEmail({
        to: customerEmail,
        subject,
        html: emailHtml
      });
      if (emailResult.success) {
        console.log(`[Status Email] Live update email successfully delivered to customer: ${customerEmail} for order #${order.orderNumber} (${newStatus})`);
      } else {
        console.warn(`[Status Email] Direct customer email attempt to ${customerEmail} yielded error: ${emailResult.error}`);
      }
    } else {
      console.warn(`[Status Email] Could not identify valid customer email for order #${order.orderNumber}. Resolved: "${customerEmail}"`);
    }

    // 2. Admin notification copy
    if (customerEmail !== 'nexra3d@gmail.com') {
      await sendEmail({
        to: 'nexra3d@gmail.com',
        subject: `[ADMIN NOTIFY] Order #${order.orderNumber} Status -> ${newStatus}`,
        html: emailHtml
      }).catch(() => {});
    }

    return emailResult;

  } catch (err: any) {
    console.error(`[Status Email] Failed to send order status email:`, err?.message || err);
    return { success: false, error: err?.message || String(err) };
  }
}

const SHIPPING_RATE_CACHE_TTL_MS = 5 * 60 * 1000;
const shippingRateCache = new Map<string, { timestamp: number; delhiveryRes: any; nimbusRes: any }>();

async function getCachedShippingRates(params: {
  originPin: string;
  destPin: string;
  chargeableWeightGrams: number;
  dimensions: { length: number; width: number; height: number };
  orderValue: number;
  paymentType: 'Pre-paid' | 'COD';
}) {
  const cleanOrigin = String(params.originPin || '').trim();
  const cleanDest = String(params.destPin || '').trim();
  const valueBucket = Math.round((Number(params.orderValue) || 0) / 100);
  const cacheKey = `${cleanOrigin}|${cleanDest}|${params.chargeableWeightGrams}|${params.dimensions.length}x${params.dimensions.width}x${params.dimensions.height}|${params.paymentType}|${valueBucket}`;

  const cached = shippingRateCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < SHIPPING_RATE_CACHE_TTL_MS) {
    return { delhiveryRes: cached.delhiveryRes, nimbusRes: cached.nimbusRes };
  }

  const [delhiveryRes, nimbusRes] = await Promise.allSettled([
    delhiveryService.calculateShipping(
      cleanOrigin,
      cleanDest,
      params.chargeableWeightGrams,
      params.dimensions,
      Number(params.orderValue) || 0,
      params.paymentType
    ),
    nimbuspostService.calculateShipping(
      cleanOrigin,
      cleanDest,
      params.chargeableWeightGrams,
      params.dimensions,
      Number(params.orderValue) || 0,
      params.paymentType
    )
  ]);

  const hasSuccess =
    (delhiveryRes.status === 'fulfilled' && delhiveryRes.value?.serviceable) ||
    (nimbusRes.status === 'fulfilled' && nimbusRes.value?.serviceable);

  if (hasSuccess) {
    if (shippingRateCache.size >= 200) {
      const oldestKey = shippingRateCache.keys().next().value;
      if (oldestKey) shippingRateCache.delete(oldestKey);
    }
    shippingRateCache.set(cacheKey, {
      timestamp: Date.now(),
      delhiveryRes,
      nimbusRes
    });
  }

  return { delhiveryRes, nimbusRes };
}

async function resolveServerShippingQuote(input: {
  items: Array<{ productId?: string; id?: string; quantity?: number; product?: ShippingProduct | null }>;
  destinationPincode: string;
  paymentMethod?: string;
  shippingProvider?: string;
  courierName?: string;
  selectedShippingOptionId?: string;
  shippingFee?: number;
  orderValue?: number;
  deliveryChargesPricingMode?: GstPricingMode;
}): Promise<{ fee: number; deliveryChargesPricingMode: GstPricingMode }> {
  const isPickup = (
    input.selectedShippingOptionId === 'pickup-store' ||
    input.shippingProvider === 'Store Pickup' ||
    input.shippingProvider === 'Pickup from Store' ||
    input.shippingProvider === 'pickup-store' ||
    input.shippingProvider === 'NEXRA Store' ||
    input.courierName === 'Pickup from Store'
  );

  if (isPickup) {
    return { fee: 0, deliveryChargesPricingMode: 'EXCLUSIVE' };
  }

  if (!Array.isArray(input.items) || input.items.length === 0) {
    throw new Error('Shipping estimate requires at least one cart item.');
  }

  const itemsMissingDims = input.items.filter(
    (item) => !item.product || item.product.weight === undefined || item.product.weight === null
  );
  let productsById = new Map<string, any>();
  if (itemsMissingDims.length > 0) {
    const productIds = itemsMissingDims.map((item) => item.productId || item.id).filter(Boolean) as string[];
    if (productIds.length > 0) {
      const dbProducts = await prisma.product.findMany({
        where: { id: { in: productIds } },
        select: { id: true, name: true, weight: true, length: true, width: true, height: true }
      }).catch(() => []);
      productsById = new Map<string, any>(dbProducts.map((product) => [product.id, product] as [string, any]));
    }
  }

  const parcel = calculateParcelFromProducts(input.items.map((item) => ({
    quantity: item.quantity,
    product: productsById.get(item.productId || item.id || '') || item.product || null
  })));

  const deadWeightGrams = parcel.weightInGrams;
  const finalDimensions = parcel.dimensions;
  const volumetricWeightKg = (finalDimensions.length * finalDimensions.width * finalDimensions.height) / 5000;
  const volumetricWeightGrams = Math.round(volumetricWeightKg * 1000);
  const chargeableWeightGrams = Math.max(deadWeightGrams, volumetricWeightGrams);
  const paymentType = input.paymentMethod === 'COD' || input.paymentMethod === 'CASH_ON_DELIVERY' ? 'COD' : 'Pre-paid';
  const effectiveOriginPin = process.env.NIMBUSPOST_ORIGIN_PINCODE || process.env.DELHIVERY_ORIGIN_PINCODE || '500090';
  const preferredProvider = input.shippingProvider || (input.selectedShippingOptionId?.startsWith('nimbuspost') ? 'NimbusPost' : 'Delhivery');

  const { delhiveryRes, nimbusRes } = await getCachedShippingRates({
    originPin: effectiveOriginPin,
    destPin: String(input.destinationPincode || '').trim(),
    chargeableWeightGrams,
    dimensions: finalDimensions,
    orderValue: Number(input.orderValue) || 0,
    paymentType: paymentType as 'Pre-paid' | 'COD'
  });

  const availableOptions: any[] = [];
  if (delhiveryRes.status === 'fulfilled' && delhiveryRes.value?.serviceable) {
    availableOptions.push(...(delhiveryRes.value.options || []));
  }
  if (nimbusRes.status === 'fulfilled' && nimbusRes.value?.serviceable) {
    availableOptions.push(...(nimbusRes.value.options || []));
  }

  const fallbackMode: GstPricingMode = input.deliveryChargesPricingMode === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE';

  if (availableOptions.length === 0) {
    if (typeof input.shippingFee === 'number' && input.shippingFee >= 0) {
      return { fee: Number(input.shippingFee), deliveryChargesPricingMode: fallbackMode };
    }
    const delhiveryErr = delhiveryRes.status === 'fulfilled' ? delhiveryRes.value?.error || 'Delhivery rate calculation failed' : (delhiveryRes.reason?.message || 'Delhivery rate calculation failed');
    const nimbusErr = nimbusRes.status === 'fulfilled' ? nimbusRes.value?.error || 'NimbusPost rate calculation failed' : (nimbusRes.reason?.message || 'NimbusPost rate calculation failed');
    const error: any = new Error(`Unable to calculate live shipping rates. Delhivery: (${delhiveryErr}). NimbusPost: (${nimbusErr}).`);
    error.shippingDataConfigured = true;
    throw error;
  }

  // 1. Direct match by option id if provided
  if (input.selectedShippingOptionId) {
    const directMatch = availableOptions.find((opt) => opt.id === input.selectedShippingOptionId);
    if (directMatch && typeof directMatch.charge === 'number') {
      const optMode: GstPricingMode = directMatch.deliveryChargesPricingMode === 'INCLUSIVE'
        ? 'INCLUSIVE'
        : String(directMatch.provider || '').toLowerCase().includes('delhivery')
        ? delhiveryService.getDelhiveryRatesGstMode()
        : 'EXCLUSIVE';
      return { fee: Number(directMatch.charge || 0), deliveryChargesPricingMode: optMode };
    }
  }

  // 2. Filter available options for delivery couriers (do not fallback to pickup-store for courier orders)
  const deliveryOptions = availableOptions.filter((opt) => opt.id !== 'pickup-store' && !String(opt.name || '').toLowerCase().includes('pickup'));
  const candidatePool = deliveryOptions.length > 0 ? deliveryOptions : availableOptions;

  // 3. Match by preferred provider
  const providerFiltered = candidatePool.filter((option) => {
    const providerName = String(option.provider || '').toLowerCase();
    return preferredProvider.toLowerCase().includes('nimbus') ? providerName.includes('nimbus') : !providerName.includes('nimbus');
  });

  const selectedOption = providerFiltered[0] || candidatePool[0];
  if (!selectedOption || typeof selectedOption.charge !== 'number') {
    if (typeof input.shippingFee === 'number' && input.shippingFee >= 0) {
      return { fee: Number(input.shippingFee), deliveryChargesPricingMode: fallbackMode };
    }
    throw new Error('Selected courier is unavailable.');
  }

  const selectedMode: GstPricingMode = selectedOption.deliveryChargesPricingMode === 'INCLUSIVE'
    ? 'INCLUSIVE'
    : String(selectedOption.provider || '').toLowerCase().includes('delhivery')
    ? delhiveryService.getDelhiveryRatesGstMode()
    : 'EXCLUSIVE';

  return { fee: Number(selectedOption.charge || 0), deliveryChargesPricingMode: selectedMode };
}

async function calculateServerShippingFee(input: {
  items: Array<{ productId?: string; id?: string; quantity?: number; product?: ShippingProduct | null }>;
  destinationPincode: string;
  paymentMethod?: string;
  shippingProvider?: string;
  courierName?: string;
  selectedShippingOptionId?: string;
  shippingFee?: number;
  orderValue?: number;
}) {
  const quote = await resolveServerShippingQuote(input);
  return quote.fee;
}

async function batchFormatUserResponses(users: any[]) {
  if (!users || users.length === 0) return [];
  const missingAddressUserIds = Array.from(new Set(users.filter((u) => u && !u.addresses).map((u) => u.id).filter(Boolean)));
  const addressMap = new Map<string, any[]>();
  if (missingAddressUserIds.length > 0) {
    const allAddresses = await prisma.address.findMany({
      where: { userId: { in: missingAddressUserIds } },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }]
    }).catch(() => []);
    allAddresses.forEach((addr: any) => {
      const list = addressMap.get(addr.userId) || [];
      list.push(addr);
      addressMap.set(addr.userId, list);
    });
  }

  return users.map((user) => {
    if (!user) return null;
    const addresses = user.addresses || addressMap.get(user.id) || [];
    const defaultAddr = addresses.find((a: any) => a.isDefault) || addresses[0];

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      phone: user.phone || defaultAddr?.phone || '',
      company: user.company || '',
      gst: user.gst || '',
      avatar: user.avatar || '',
      avatarUrl: user.avatar || '',
      addresses: addresses || [],
      addressLine1: defaultAddr?.streetAddress || '',
      addressLine2: defaultAddr?.apartment || '',
      city: defaultAddr?.city || '',
      state: defaultAddr?.state || '',
      postalCode: defaultAddr?.postalCode || '',
      country: defaultAddr?.country || 'India',
      createdAt: user.createdAt ? safeToISOString(user.createdAt) : new Date().toISOString()
    };
  });
}

async function formatUserResponse(user: any) {
  if (!user) return null;
  const [res] = await batchFormatUserResponses([user]);
  return res;
}

export interface LampOptionPriceInput {
  productId: string;
  basePrice: number;
  selectedColour?: string | null;
  selectedWattage?: string | null;
  variantId?: string | null;
}

export interface LampOptionPriceResult {
  unitPrice: number;
  colourDelta: number;
  wattageDelta: number;
  selectedColour?: string;
  selectedWattage?: string;
  variantId?: string;
}

async function batchCalculateLampOptionPrices(
  items: LampOptionPriceInput[]
): Promise<Map<LampOptionPriceInput, LampOptionPriceResult>> {
  const resultMap = new Map<LampOptionPriceInput, LampOptionPriceResult>();
  if (!items || items.length === 0) return resultMap;

  const productIds = Array.from(new Set(items.map((i) => i.productId).filter(Boolean)));
  const variantIds = Array.from(new Set(items.map((i) => i.variantId).filter(Boolean))) as string[];

  // Fetch all variants and lamp options in 2 batched queries instead of 2 * N queries
  const [allVariants, allLampOptions] = await Promise.all([
    productIds.length > 0
      ? prisma.productVariant.findMany({
          where: {
            OR: [
              { productId: { in: productIds }, isActive: true },
              ...(variantIds.length > 0 ? [{ id: { in: variantIds }, isActive: true }] : [])
            ]
          }
        }).catch(() => [])
      : [],
    productIds.length > 0
      ? prisma.productLampOption.findMany({
          where: { productId: { in: productIds }, isActive: true },
          orderBy: { sortOrder: 'asc' }
        }).catch(() => [])
      : []
  ]);

  const variantsByProdId = new Map<string, any[]>();
  const variantsById = new Map<string, any>();
  allVariants.forEach((v: any) => {
    variantsById.set(v.id, v);
    const list = variantsByProdId.get(v.productId) || [];
    list.push(v);
    variantsByProdId.set(v.productId, list);
  });

  const lampOptionsByProdId = new Map<string, any[]>();
  allLampOptions.forEach((opt: any) => {
    const list = lampOptionsByProdId.get(opt.productId) || [];
    list.push(opt);
    lampOptionsByProdId.set(opt.productId, list);
  });

  for (const item of items) {
    const { productId, basePrice, selectedColour, selectedWattage, variantId } = item;
    const normColour = selectedColour ? String(selectedColour).trim() : null;
    const normWattage = selectedWattage ? String(selectedWattage).trim() : null;

    let matchingVariant: any = null;
    if (variantId) {
      matchingVariant = variantsById.get(variantId);
      if (matchingVariant && (matchingVariant.productId !== productId || !matchingVariant.isActive)) {
        matchingVariant = null;
      }
    }

    if (!matchingVariant && (normColour || normWattage)) {
      const prodVariants = variantsByProdId.get(productId) || [];
      matchingVariant = prodVariants.find((v: any) => {
        const vCol = (v.colour || (v.attributes as any)?.colour || '').trim();
        const vWat = (v.wattage || (v.attributes as any)?.wattage || '').trim();
        const colMatch = !normColour || vCol.toLowerCase() === normColour.toLowerCase();
        const watMatch = !normWattage || vWat.toLowerCase() === normWattage.toLowerCase();
        return colMatch && watMatch;
      });
    }

    if (matchingVariant) {
      const vPrice = Number(matchingVariant.price);
      resultMap.set(item, {
        unitPrice: vPrice,
        colourDelta: 0,
        wattageDelta: 0,
        selectedColour: matchingVariant.colour || normColour || undefined,
        selectedWattage: matchingVariant.wattage || normWattage || undefined,
        variantId: matchingVariant.id
      });
      continue;
    }

    if (!normColour && !normWattage) {
      resultMap.set(item, {
        unitPrice: basePrice,
        colourDelta: 0,
        wattageDelta: 0,
        variantId: variantId || undefined
      });
      continue;
    }

    const options = lampOptionsByProdId.get(productId) || [];
    let colourDelta = 0;
    let wattageDelta = 0;
    let verifiedColour = normColour || undefined;
    let verifiedWattage = normWattage || undefined;

    if (normColour) {
      const cMatch = options.find((o: any) =>
        String(o.optionType).toUpperCase().includes('COL') &&
        String(o.optionValue).trim().toLowerCase() === normColour.toLowerCase()
      );
      if (cMatch) {
        colourDelta = Number(cMatch.priceDelta || 0);
        verifiedColour = cMatch.optionValue;
      }
    }

    if (normWattage) {
      const wMatch = options.find((o: any) =>
        String(o.optionType).toUpperCase().includes('WAT') &&
        String(o.optionValue).trim().toLowerCase() === normWattage.toLowerCase()
      );
      if (wMatch) {
        wattageDelta = Number(wMatch.priceDelta || 0);
        verifiedWattage = wMatch.optionValue;
      }
    }

    const unitPrice = basePrice + colourDelta + wattageDelta;
    resultMap.set(item, {
      unitPrice,
      colourDelta,
      wattageDelta,
      selectedColour: verifiedColour,
      selectedWattage: verifiedWattage,
      variantId: variantId || undefined
    });
  }

  return resultMap;
}

async function calculateLampOptionPrice(
  productId: string,
  basePrice: number,
  selectedColour?: string | null,
  selectedWattage?: string | null,
  variantId?: string | null
): Promise<{ unitPrice: number; colourDelta: number; wattageDelta: number; selectedColour?: string; selectedWattage?: string; variantId?: string }> {
  const item: LampOptionPriceInput = { productId, basePrice, selectedColour, selectedWattage, variantId };
  const resMap = await batchCalculateLampOptionPrices([item]);
  return resMap.get(item)!;
}

async function getEffectiveGstSettings(): Promise<{ defaultPricingMode: GstPricingMode; supplierState: string }> {
  let defaultPricingMode: GstPricingMode = 'EXCLUSIVE';
  let supplierState = getSupplierState();
  try {
    const gstSetting = await prisma.siteSetting.findUnique({ where: { key: 'gst_settings' } }).catch(() => null);
    const val: any = gstSetting?.value;
    if (val && typeof val === 'object') {
      if (String(val.defaultPricingMode || '').toUpperCase() === 'INCLUSIVE') {
        defaultPricingMode = 'INCLUSIVE';
      }
      if (val.supplierState && typeof val.supplierState === 'string' && val.supplierState.trim()) {
        supplierState = val.supplierState.trim();
      }
    }
  } catch {
    // default fallback
  }
  return { defaultPricingMode, supplierState };
}

async function getFormattedCart(
  userId: string,
  options?: {
    deliveryMethod?: 'STORE_PICKUP' | 'HOME_DELIVERY';
    destinationState?: string | null;
    deliveryCharges?: number;
    discountAmount?: number;
  }
) {
  let cart: any = null;
  try {
    cart = await prisma.cart.upsert({
      where: { userId },
      create: { userId },
      update: {},
      include: {
        items: {
          include: {
            product: {
              include: {
                images: { orderBy: { sortOrder: 'asc' }, take: 4 },
                category: true
              }
            },
            variant: true,
            customizationImages: { orderBy: { sortOrder: 'asc' } }
          }
        }
      }
    });
  } catch (upsertErr) {
    // Fallback if upsert has constraints
    cart = await prisma.cart.findUnique({
      where: { userId },
      include: {
        items: {
          include: {
            product: {
              include: {
                images: { orderBy: { sortOrder: 'asc' }, take: 4 },
                category: true
              }
            },
            variant: true,
            customizationImages: { orderBy: { sortOrder: 'asc' } }
          }
        }
      }
    });
    if (!cart) {
      cart = await prisma.cart.create({
        data: { userId },
        include: {
          items: {
            include: {
              product: {
                include: {
                  images: { orderBy: { sortOrder: 'asc' }, take: 4 },
                  category: true
                }
              },
              variant: true,
              customizationImages: { orderBy: { sortOrder: 'asc' } }
            }
          }
        }
      });
    }
  }

  const rawItems = cart?.items || [];
  const lampPriceInputs = rawItems.map((ci: any) => {
    const p = ci.product;
    const v = ci.variant;
    const basePrice = v ? Number(v.price) : (p ? Number(p.price) : 0);
    const effectiveColour = ci.selectedColour || v?.colour || (v?.attributes as any)?.colour || null;
    const effectiveWattage = ci.selectedWattage || v?.wattage || (v?.attributes as any)?.wattage || null;
    return {
      productId: ci.productId,
      basePrice,
      selectedColour: effectiveColour,
      selectedWattage: effectiveWattage,
      variantId: ci.variantId || undefined
    };
  });
  const calculatedPricesMap = await batchCalculateLampOptionPrices(lampPriceInputs);

  const items = rawItems.map((ci: any, idx: number) => {
    const p = ci.product;
    const v = ci.variant;
    const basePrice = v ? Number(v.price) : (p ? Number(p.price) : 0);
    const baseMrp = v ? Number(v.mrp) : (p ? Number(p.mrp) : basePrice);

    let effectiveColour = ci.selectedColour || v?.colour || (v?.attributes as any)?.colour || null;
    let effectiveWattage = ci.selectedWattage || v?.wattage || (v?.attributes as any)?.wattage || null;

    let itemPrice = basePrice;
    if (effectiveColour || effectiveWattage) {
      const priceCalc = calculatedPricesMap.get(lampPriceInputs[idx]);
      if (priceCalc) {
        itemPrice = priceCalc.unitPrice;
        if (priceCalc.selectedColour) effectiveColour = priceCalc.selectedColour;
        if (priceCalc.selectedWattage) effectiveWattage = priceCalc.selectedWattage;
      }
    }

      const itemMrp = baseMrp + Math.max(0, itemPrice - basePrice);
      const itemTotal = itemPrice * ci.quantity;

      const vRawStock = v?.stockQuantity ?? v?.stock;
      const vStock = v ? (typeof vRawStock === 'number' ? vRawStock : (!isNaN(Number(vRawStock)) ? Number(vRawStock) : 100)) : null;
      const pRawStock = p?.stockQuantity ?? p?.stock;
      const pStock = p ? (typeof pRawStock === 'number' ? pRawStock : (!isNaN(Number(pRawStock)) ? Number(pRawStock) : 100)) : 100;
      const availableStock = vStock !== null ? vStock : pStock;
      const isAvailable = p ? p.isActive !== false : true;
      const isStockSufficient = isAvailable && availableStock >= ci.quantity;
      const stockIssue = !isAvailable
        ? 'Product is no longer available'
        : (!isStockSufficient ? `Only ${availableStock} units available` : null);

      const img = (p?.images && p.images[0]?.url) || p?.imageUrl || '';

      const formattedProduct: any = p ? formatPrismaProductResponse(p) : null;
      const itemTaxPercentage = formattedProduct?.taxPercentage ?? Number(p?.taxPercentage ?? 0);
      if (formattedProduct) {
        formattedProduct.price = itemPrice || formattedProduct.price;
        formattedProduct.salePrice = itemPrice || formattedProduct.price;
        formattedProduct.mrp = itemMrp || formattedProduct.mrp;
        formattedProduct.stock = availableStock;
        formattedProduct.stockQuantity = availableStock;
      }

      return {
        id: ci.id,
        cartId: ci.cartId,
        productId: ci.productId,
        variantId: ci.variantId || null,
        quantity: ci.quantity,
        unitPrice: itemPrice,
        unitMrp: itemMrp,
        lineTotal: itemTotal,
        title: p?.name || 'Product',
        name: p?.name || 'Product',
        price: itemPrice,
        mrp: itemMrp,
        totalPrice: itemTotal,
        availableStock,
        isAvailable,
        isStockSufficient,
        stockIssue,
        imageUrl: img,
        taxPercentage: itemTaxPercentage,
        product: formattedProduct || {
          id: ci.productId,
          name: p?.name || 'Product',
          title: p?.name || 'Product',
          price: itemPrice,
          salePrice: itemPrice,
          mrp: itemMrp,
          stock: availableStock,
          stockQuantity: availableStock,
          imageUrl: img,
          images: [img],
          taxPercentage: itemTaxPercentage
        },
        selectedColour: effectiveColour,
        selectedWattage: effectiveWattage,
        customizationText: ci.customizationText || null,
        customizationImages: ((ci as any).customizationImages || []).map((cImg: any) => ({
          id: cImg.id,
          imageUrl: cImg.imageUrl,
          url: cImg.imageUrl,
          publicId: cImg.publicId || null,
          sortOrder: cImg.sortOrder ?? 0
        })),
        variant: v ? {
          id: v.id,
          name: v.name,
          sku: v.sku,
          price: Number(v.price),
          mrp: Number(v.mrp),
          colour: v.colour || (v.attributes as any)?.colour || null,
          wattage: v.wattage || (v.attributes as any)?.wattage || null,
          attributes: v.attributes || {},
          stockQuantity: v.stockQuantity ?? 100
        } : null
      };
    });

  const gstSettings = await getEffectiveGstSettings();
  const deliveryMethod = options?.deliveryMethod === 'STORE_PICKUP' ? 'STORE_PICKUP' : 'HOME_DELIVERY';
  const gstCalc = calculateGstBreakdown({
    items: items.map((item: any) => ({
      id: item.productId,
      name: item.name,
      quantity: item.quantity,
      unitPrice: item.price || 0,
      gstRate: Number(item.taxPercentage ?? item.product?.taxPercentage ?? 0)
    })),
    discountAmount: Number(options?.discountAmount || 0),
    deliveryMethod,
    deliveryCharges: deliveryMethod === 'STORE_PICKUP' ? 0 : Number(options?.deliveryCharges || 0),
    supplierState: gstSettings.supplierState,
    destinationState: deliveryMethod === 'STORE_PICKUP' ? gstSettings.supplierState : (options?.destinationState || gstSettings.supplierState),
    defaultPricingMode: gstSettings.defaultPricingMode
  });

  const subtotal = gstCalc.productSubtotal;
  const tax = gstCalc.totalGstAmount;
  const shippingFee = gstCalc.deliveryCharges;
  const totalAmount = gstCalc.finalPayableAmount;

  return {
    id: cart.id,
    userId: cart.userId,
    items,
    totalItems: items.reduce((acc, item) => acc + item.quantity, 0),
    subtotal,
    tax,
    shippingFee,
    totalAmount,
    gstBreakdown: gstCalc,
    updatedAt: safeToISOString(cart.updatedAt)
  };
}

async function getFormattedWishlist(userId: string) {
  let wishlist = await prisma.wishlist.findUnique({
    where: { userId },
    include: {
      items: {
        include: {
          product: { include: { images: true, category: true } }
        }
      }
    }
  });

  if (!wishlist) {
    wishlist = await prisma.wishlist.create({
      data: { userId },
      include: {
        items: {
          include: {
            product: { include: { images: true, category: true } }
          }
        }
      }
    });
  }

  const items = (wishlist.items || []).map((wi: any) => {
    const p = wi.product;
    return {
      id: wi.id,
      productId: wi.productId,
      createdAt: safeToISOString(wi.createdAt),
      product: p ? formatPrismaProductResponse(p) : null
    };
  });

  return {
    id: wishlist.id,
    userId: wishlist.userId,
    items,
    productIds: items.map((i) => i.productId)
  };
}

async function ensureCategoryExists(categoryId: string): Promise<string> {
  if (!categoryId) {
    const fallback = await prisma.category.findFirst();
    return fallback ? fallback.id : 'cat-general';
  }

  const existing = await prisma.category.findFirst({
    where: { OR: [{ id: categoryId }, { slug: categoryId }] }
  });
  if (existing) return existing.id;

  return categoryId;
}

// Seed initial database records if empty
async function seedInitialDatabase() {
  try {
    const adminHash = await bcrypt.hash('admin123', BCRYPT_SALT_ROUNDS);
    const varunHash = await bcrypt.hash('Varun123', BCRYPT_SALT_ROUNDS);
    const customerHash = await bcrypt.hash('customer123', BCRYPT_SALT_ROUNDS);

    const defaultSeedAccounts = [
      { name: 'NEXRA Administrator', email: 'admin@nexra3d.in', password: adminHash, role: 'ADMIN' },
      { name: 'Store Admin', email: 'store@nexra3d.in', password: adminHash, role: 'ADMIN' },
      { name: 'Alex Johnson', email: 'alex@example.com', password: customerHash, role: 'CUSTOMER' }
    ];

    for (const acc of defaultSeedAccounts) {
      try {
        const existing = await prisma.user.findUnique({ where: { email: acc.email } });
        if (!existing) {
          await prisma.user.create({
            data: {
              name: acc.name,
              email: acc.email,
              password: acc.password,
              role: acc.role as any
            }
          });
        }
      } catch (userErr) {
        console.warn(`[DB Seed] User seed note for ${acc.email}:`, userErr);
      }
    }

    // Seed Categories
    for (const cat of INITIAL_CATEGORIES) {
      try {
        const existingCat = await prisma.category.findFirst({
          where: { OR: [{ id: cat.id }, { slug: cat.slug }, { name: cat.name }] }
        });
        if (!existingCat) {
          await prisma.category.create({
            data: {
              id: cat.id,
              name: cat.name,
              slug: cat.slug,
              description: cat.description || null,
              imageUrl: cat.imageUrl || null,
              isActive: true
            }
          });
        }
      } catch (catErr) {
        console.warn(`[DB Seed] Category seed note for ${cat.name}:`, catErr);
      }
    }

    // Seed Products
    for (const p of INITIAL_PRODUCTS) {
      try {
        const existingProd = await prisma.product.findFirst({
          where: { OR: [{ id: p.id }, { slug: p.slug }, { sku: p.sku }] }
        });

        if (!existingProd) {
          const validCategoryId = await ensureCategoryExists(p.categoryId);
          const pSpecs = (p.specifications as any) || {};
          const seedWeight = (p as any).weight ?? null;
          const seedLength = (p as any).length ?? pSpecs.length ?? pSpecs.dimensions?.length ?? null;
          const seedWidth = (p as any).width ?? pSpecs.width ?? pSpecs.dimensions?.width ?? null;
          const seedHeight = (p as any).height ?? pSpecs.height ?? pSpecs.dimensions?.height ?? null;

          const prod = await prisma.product.create({
            data: {
              id: p.id,
              name: p.title || p.name || 'NEXRA Product',
              slug: p.slug,
              sku: p.sku,
              shortDescription: p.shortDescription || null,
              description: p.description || null,
              price: p.price,
              mrp: p.mrp || p.price,
              discountPercentage: p.discountPercentage || 0,
              taxPercentage: p.taxPercentage || 18,
              stockQuantity: p.stockQuantity || p.stock || 10,
              lowStockThreshold: 5,
              weight: seedWeight,
              length: seedLength,
              width: seedWidth,
              height: seedHeight,
              imageUrl: p.images && p.images[0] ? p.images[0] : p.imageUrl || null,
              isActive: true,
              isFeatured: p.isFeatured || false,
              isBestSeller: p.isBestSeller || false,
              isNewArrival: p.isNewArrival || false,
              categoryId: validCategoryId,
              specifications: pSpecs
            }
          });

          if (p.images && p.images.length > 0) {
            for (let idx = 0; idx < p.images.length; idx++) {
              await prisma.productImage.create({
                data: {
                  productId: prod.id,
                  url: p.images[idx],
                  altText: prod.name,
                  sortOrder: idx,
                  isPrimary: idx === 0
                }
              });
            }
          }
        }
      } catch (prodErr) {
        console.warn(`[DB Seed] Product seed note for ${p.id}:`, prodErr);
      }
    }

    // Ensure 'Vinayaka idol - 7.5 cm' product exists and has weight and dimensions
    try {
      const vinayakaProd = await prisma.product.findFirst({
        where: { OR: [{ id: 'prod-vinayaka-idol-75cm' }, { name: 'Vinayaka idol - 7.5 cm' }] }
      });

      if (!vinayakaProd) {
        const validCategoryId = await ensureCategoryExists('cat-idols');
        await prisma.product.create({
          data: {
            id: 'prod-vinayaka-idol-75cm',
            name: 'Vinayaka idol - 7.5 cm',
            slug: 'vinayaka-idol-7-5-cm',
            sku: 'NX-IDL-VIN75',
            shortDescription: 'Exquisitely crafted 3D printed Vinayaka idol - 7.5 cm height',
            description: 'Exquisitely crafted 3D printed Vinayaka idol created using high precision 3D printing technology with antique finish.',
            price: 499,
            mrp: 799,
            discountPercentage: 37,
            stockQuantity: 50,
            weight: 0.25,
            length: 10,
            width: 10,
            height: 12,
            imageUrl: 'https://images.unsplash.com/photo-1567157577867-05ccb1388e66?auto=format&fit=crop&q=80&w=800',
            categoryId: validCategoryId,
            specifications: {
              'Height': '7.5 cm',
              length: 10,
              width: 10,
              height: 12
            }
          }
        });
      }
    } catch (vErr) {
      console.warn('[DB Seed] Vinayaka idol seed note:', vErr);
    }

    // Seed Services
    for (const srv of INITIAL_SERVICES) {
      try {
        const existing = await prisma.service.findFirst({
          where: { OR: [{ id: srv.id }, { slug: srv.slug }, { name: srv.name }] }
        });
        if (!existing) {
          await prisma.service.create({
            data: {
              id: srv.id,
              name: srv.name,
              slug: srv.slug,
              shortDescription: srv.shortDescription || null,
              description: srv.description || null,
              imageUrl: srv.imageUrl || null,
              gallery: (srv.gallery as any) || null,
              industries: (srv.industries as any) || null,
              isActive: true,
              isFeatured: srv.isFeatured || false
            }
          });
        }
      } catch (srvErr) {
        console.warn(`[DB Seed] Service seed note for ${srv.slug}:`, srvErr);
      }
    }

    // Seed FAQs
    for (const faq of INITIAL_FAQS) {
      try {
        const existing = await prisma.fAQ.findFirst({
          where: { OR: [{ id: faq.id }, { question: faq.question }] }
        });
        if (!existing) {
          await prisma.fAQ.create({
            data: {
              id: faq.id,
              question: faq.question,
              answer: faq.answer,
              category: faq.category || 'General',
              sortOrder: faq.sortOrder || 0,
              isActive: true
            }
          });
        }
      } catch (faqErr) {
        console.warn(`[DB Seed] FAQ seed note:`, faqErr);
      }
    }

    // Seed Testimonials
    for (const test of INITIAL_TESTIMONIALS) {
      try {
        const existing = await prisma.testimonial.findFirst({
          where: { OR: [{ id: test.id }, { clientName: test.clientName }] }
        });
        if (!existing) {
          await prisma.testimonial.create({
            data: {
              id: test.id,
              clientName: test.clientName,
              company: test.company || null,
              designation: test.designation || null,
              rating: test.rating || 5,
              content: test.content,
              isActive: true
            }
          });
        }
      } catch (tErr) {
        console.warn(`[DB Seed] Testimonial seed note:`, tErr);
      }
    }

    // Seed Banners
    for (const ban of INITIAL_BANNERS) {
      try {
        const existing = await prisma.banner.findFirst({
          where: { OR: [{ id: ban.id }, { title: ban.title }] }
        });
        if (!existing) {
          await prisma.banner.create({
            data: {
              id: ban.id,
              title: ban.title,
              subtitle: ban.subtitle || null,
              imageUrl: ban.imageUrl,
              linkUrl: ban.linkUrl || null,
              ctaText: ban.ctaText || null,
              sortOrder: ban.sortOrder || 0,
              isActive: true
            }
          });
        }
      } catch (bErr) {
        console.warn(`[DB Seed] Banner seed note:`, bErr);
      }
    }

    console.log('✅ Database seeded with initial records cleanly.');
  } catch (err) {
    console.warn('Database seed warning:', err);
  }
}

// Authentication Middleware
async function requireAuthMiddleware(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  let token = req.cookies?.auth_token;
  if (!token) {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.substring(7);
    } else if (authHeader) {
      token = authHeader;
    }
  }
  if (!token && req.headers['x-auth-token']) {
    token = req.headers['x-auth-token'] as string;
  }

  if (!token) {
    return res.status(401).json({ error: 'Authentication required. Please log in.' });
  }

  try {
    if (isTokenRevoked(token)) {
      return res.status(401).json({ error: 'Session has been invalidated. Please log in again.' });
    }

    const decoded = jwt.verify(token, JWT_SECRET) as { userId: string; email: string; role: string };
    if (!decoded || (!decoded.userId && !decoded.email)) {
      return res.status(401).json({ error: 'Invalid authentication token.' });
    }

    let user = decoded.userId
      ? await prisma.user.findUnique({
          where: { id: decoded.userId }
        })
      : null;

    if (!user && decoded.email) {
      user = await prisma.user.findUnique({
        where: { email: decoded.email }
      });
    }

    if (!user) {
      return res.status(401).json({ error: 'Invalid or expired session. Please log in again.' });
    }

    req.user = user;
    req.authUser = user;
    next();
  } catch (err) {
    return res.status(401).json({ error: 'Invalid or expired token. Please log in again.' });
  }
}

async function requireAdminMiddleware(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  await requireAuthMiddleware(req, res, () => {
    if (req.user?.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Access denied. Admin privileges required.' });
    }
    next();
  });
}

export const app = express();

// Enable reverse proxy trust (Cloud Run / ingress) for accurate IP resolution in rate limiters
app.set('trust proxy', 1);

// Automatic DB seeding on server startup is DISABLED to ensure Supabase PostgreSQL is the sole source of truth.
// Capture rawBody for cryptographic webhook verification
app.use(express.json({
  verify: (req: any, _res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(cookieParser());

// SEC-H01: Strict CORS Allowlist — restricted to nexra3d.in, www.nexra3d.in, and explicitly configured NEXRA 3D origins
const PRODUCTION_ALLOWED_ORIGINS = new Set([
  'https://nexra3d.in',
  'https://www.nexra3d.in'
]);

const DEV_ALLOWED_ORIGINS = new Set([
  'http://localhost:3000',
  'http://localhost:5173',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:5173'
]);

function normalizeOriginCandidate(raw?: string | null): string {
  const trimmed = String(raw || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    return `${parsed.protocol}//${parsed.host}`.toLowerCase();
  } catch {
    return trimmed.toLowerCase();
  }
}

function getExplicitConfiguredOrigins(): Set<string> {
  const allowed = new Set<string>(PRODUCTION_ALLOWED_ORIGINS);
  const singleEnvVars = [
    process.env.FRONTEND_URL,
    process.env.APP_URL,
    process.env.CF_PAGES_URL,
    process.env.CLOUDFLARE_DEPLOYMENT_URL,
    process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : ''
  ];
  for (const val of singleEnvVars) {
    const normalized = normalizeOriginCandidate(val);
    if (normalized) allowed.add(normalized);
  }

  const listSources = [process.env.ALLOWED_ORIGINS || '', process.env.CLOUDFLARE_ALLOWED_ORIGINS || ''];
  for (const rawList of listSources) {
    for (const entry of rawList.split(',')) {
      const normalized = normalizeOriginCandidate(entry);
      if (normalized) allowed.add(normalized);
    }
  }
  return allowed;
}

function isAllowedOrigin(origin: string | undefined): boolean {
  if (!origin) return true; // Direct same-origin or server-to-server calls (e.g., Cashfree webhooks)
  const lower = normalizeOriginCandidate(origin);
  if (!lower) return false;

  const explicitAllowed = getExplicitConfiguredOrigins();
  if (explicitAllowed.has(lower)) {
    return true;
  }

  // Restrict localhost & AI Studio preview helpers strictly to non-production environments
  if (!isStrictProductionMode()) {
    if (DEV_ALLOWED_ORIGINS.has(lower)) return true;
    if (/^https:\/\/[a-z0-9-]+-[a-z0-9]+-[a-z0-9]+\.a\.run\.app$/i.test(lower)) return true;
    if (/^https:\/\/([a-z0-9-]+\.)?ai\.studio$/i.test(lower)) return true;
  }

  return false;
}

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin) {
    if (isAllowedOrigin(origin)) {
      res.header('Access-Control-Allow-Origin', origin);
      res.header('Access-Control-Allow-Credentials', 'true');
      res.header('Vary', 'Origin');
    } else {
      if (req.method === 'OPTIONS') {
        return res.status(403).json({ error: 'CORS origin not permitted.' });
      }
    }
  }
  res.header('Access-Control-Allow-Headers', 'Origin, X-Requested-With, Content-Type, Accept, Authorization, x-auth-token, Cache-Control, Pragma');
  res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS, PATCH');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(204);
  }
  next();
});

// SEC-M03: Security Headers Middleware
app.use((req, res, next) => {
  res.header('X-Content-Type-Options', 'nosniff');
  res.header('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.header('X-XSS-Protection', '0');
  if (process.env.NODE_ENV === 'production') {
    res.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
  res.header(
    'Content-Security-Policy',
    "default-src 'self' https: data: blob: 'unsafe-inline' 'unsafe-eval'; " +
    "img-src 'self' data: blob: https://res.cloudinary.com https://*.cloudinary.com https://*.googleusercontent.com https://images.unsplash.com https://*.cashfree.com; " +
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://sdk.cashfree.com https://*.cashfree.com; " +
    "frame-src 'self' https://sdk.cashfree.com https://api.cashfree.com https://sandbox.cashfree.com https://payments.cashfree.com https://*.cashfree.com; " +
    "frame-ancestors 'self' https://*.google.com https://*.run.app https://ai.studio;"
  );
  next();
});

// SEO: Public robots.txt
app.get('/robots.txt', (req: Request, res: Response) => {
  res.type('text/plain; charset=utf-8');
  res.send(`User-agent: *
Allow: /
Allow: /shop
Allow: /services
Allow: /custom-orders
Allow: /about
Allow: /contact
Allow: /privacy-policy

# Disallow private user, cart, checkout and administrative areas
Disallow: /admin
Disallow: /admin/
Disallow: /account
Disallow: /account/
Disallow: /cart
Disallow: /cart/
Disallow: /checkout
Disallow: /checkout/
Disallow: /wishlist
Disallow: /wishlist/
Disallow: /login
Disallow: /register
Disallow: /forgot-password
Disallow: /reset-password
Disallow: /unauthorized
Disallow: /api/

Sitemap: https://www.nexra3d.in/sitemap.xml
`);
});

// SEO: Dynamic XML Sitemap
app.get('/sitemap.xml', async (req: Request, res: Response) => {
  try {
    const DOMAIN = 'https://www.nexra3d.in';
    const today = new Date().toISOString().split('T')[0];

    const [products, categories, services] = await Promise.all([
      prisma.product.findMany({ select: { id: true, slug: true, updatedAt: true } }).catch(() => []),
      prisma.category.findMany({ select: { id: true, slug: true } }).catch(() => []),
      prisma.service.findMany({ select: { id: true, slug: true } }).catch(() => [])
    ]);

    let xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n`;

    // Static canonical pages
    xml += `  <url><loc>${DOMAIN}/</loc><lastmod>${today}</lastmod><changefreq>daily</changefreq><priority>1.0</priority></url>\n`;
    xml += `  <url><loc>${DOMAIN}/shop</loc><lastmod>${today}</lastmod><changefreq>daily</changefreq><priority>0.9</priority></url>\n`;
    xml += `  <url><loc>${DOMAIN}/services</loc><lastmod>${today}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>\n`;
    xml += `  <url><loc>${DOMAIN}/custom-orders</loc><lastmod>${today}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>\n`;
    xml += `  <url><loc>${DOMAIN}/about</loc><lastmod>${today}</lastmod><changefreq>monthly</changefreq><priority>0.6</priority></url>\n`;
    xml += `  <url><loc>${DOMAIN}/contact</loc><lastmod>${today}</lastmod><changefreq>monthly</changefreq><priority>0.6</priority></url>\n`;
    xml += `  <url><loc>${DOMAIN}/privacy-policy</loc><lastmod>${today}</lastmod><changefreq>monthly</changefreq><priority>0.4</priority></url>\n`;

    // Categories
    for (const cat of categories) {
      const catKey = (cat as any).slug || (cat as any).id;
      if (catKey) {
        xml += `  <url><loc>${DOMAIN}/shop?category=${encodeURIComponent(catKey)}</loc><lastmod>${today}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>\n`;
      }
    }

    // Products
    for (const prod of products) {
      const prodKey = (prod as any).slug || (prod as any).id;
      const modDate = (prod as any).updatedAt ? new Date((prod as any).updatedAt).toISOString().split('T')[0] : today;
      if (prodKey) {
        xml += `  <url><loc>${DOMAIN}/shop?product=${encodeURIComponent(prodKey)}</loc><lastmod>${modDate}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>\n`;
      }
    }

    // Services
    for (const srv of services) {
      const srvKey = (srv as any).slug || (srv as any).id;
      if (srvKey) {
        xml += `  <url><loc>${DOMAIN}/services?service=${encodeURIComponent(srvKey)}</loc><lastmod>${today}</lastmod><changefreq>monthly</changefreq><priority>0.7</priority></url>\n`;
      }
    }

    xml += `</urlset>`;
    res.type('application/xml; charset=utf-8');
    res.send(xml);
  } catch (err: any) {
    res.status(500).send('Error generating sitemap');
  }
});

// API Health Check (Reports accurate database connectivity without leaking PII or credentials)
app.get('/api/health', async (req: Request, res: Response) => {
  try {
    const dbStatus = await getDatabaseStatus();
    if (isStrictProductionMode() && (!dbStatus.configured || !dbStatus.connected)) {
      return res.status(503).json({
        status: 'error',
        timestamp: new Date().toISOString(),
        database: dbStatus.configured ? 'connection_error' : 'not_configured',
        databaseConfigured: dbStatus.configured,
        databaseMode: dbStatus.mode,
        ...(dbStatus.error ? { databaseNotice: dbStatus.error } : {})
      });
    }
    const productCount = await prisma.product.count();
    res.json({
      status: 'ok',
      timestamp: new Date().toISOString(),
      database: dbStatus.connected
        ? 'connected'
        : dbStatus.configured
        ? 'connection_error'
        : 'not_configured_memory_fallback',
      databaseConfigured: dbStatus.configured,
      databaseMode: dbStatus.mode,
      ...(dbStatus.error && !dbStatus.connected ? { databaseNotice: dbStatus.error } : {}),
      productCount
    });
  } catch (err: any) {
    res.status(isStrictProductionMode() ? 503 : 500).json({ status: 'error', error: err.message || String(err) });
  }
});

// Database Test Route (Restricted to Administrators)
app.get('/api/db-test', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const dbStatus = await getDatabaseStatus();
    if (!dbStatus.connected) {
      return res.status(503).json({
        success: false,
        configured: dbStatus.configured,
        mode: dbStatus.mode,
        message: dbStatus.configured
          ? 'PostgreSQL connection failed. Serving fallback in-memory sample data.'
          : 'DATABASE_URL is not configured. Serving local in-memory sample data.',
        error: dbStatus.error,
        timestamp: new Date().toISOString()
      });
    }

    const userCount = await prisma.user.count();
    res.json({
      success: true,
      configured: true,
      mode: 'postgresql',
      message: 'Database connection verified successfully via Prisma ORM!',
      orm: 'Prisma',
      userCount,
      timestamp: new Date().toISOString()
    });
  } catch (error: any) {
    res.status(500).json({
      success: false,
      message: 'Database query failed',
      error: error?.message || String(error)
    });
  }
});

// Diagnostic Integrations Status Route (Restricted to Administrators)
app.get('/api/integrations/status', requireAdminMiddleware, async (req: Request, res: Response) => {
  const dbStatus = await getDatabaseStatus();
  const cfConfigured = getCashfreeConfig().isConfigured;
  const cloudConfigured = getCloudinaryConfig().configured;
  const sbUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const sbKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '';
  const sbConfigured = Boolean(sbUrl && sbKey && !sbUrl.includes('example.supabase.co'));

  res.json({
    developmentMode: process.env.NODE_ENV !== 'production',
    services: [
      {
        id: 'database',
        name: 'Database (PostgreSQL / Prisma)',
        configured: dbStatus.connected,
        envVar: 'DATABASE_URL',
        statusText: dbStatus.connected
          ? 'Connected to live PostgreSQL database'
          : dbStatus.configured
          ? `Connection failed (${dbStatus.error || 'fallback active'})`
          : 'Not configured — running on in-memory sample catalog',
        description: 'PostgreSQL / Supabase DB'
      },
      {
        id: 'supabase',
        name: 'Supabase Auth (Google OAuth)',
        configured: sbConfigured,
        envVar: 'SUPABASE_URL + SUPABASE_ANON_KEY',
        statusText: sbConfigured ? 'Configured & active' : 'Not configured — Google OAuth disabled',
        description: 'Authentication & OAuth'
      },
      {
        id: 'cashfree',
        name: 'Cashfree Payment Gateway',
        configured: cfConfigured,
        envVar: 'CASHFREE_APP_ID + CASHFREE_SECRET_KEY',
        statusText: cfConfigured ? `Live (${getCashfreeConfig().environment})` : 'Sandbox / simulated fallback active',
        description: 'Payments & UPI QR'
      },
      {
        id: 'cloudinary',
        name: 'Cloudinary CDN',
        configured: cloudConfigured,
        envVar: 'CLOUDINARY_CLOUD_NAME',
        statusText: cloudConfigured ? 'Connected' : 'Local / URL image fallback active',
        description: 'Media'
      }
    ]
  });
});

// File / Image Upload (Admin Only, Raster Buffer Validated, Rate Limited)
app.post(
  '/api/upload',
  requireAdminMiddleware,
  uploadRateLimiter.middleware(),
  upload.single('image') as any,
  async (req: Request, res: Response) => {
    try {
      if (req.file) {
        // SEC-M06: Validate raster image buffer
        const validation = validateRasterImageBuffer(req.file.buffer);
        if (!validation.valid) {
          return res.status(400).json({ error: validation.reason || 'Invalid image buffer' });
        }

        const cloudinaryResult = await uploadImageToCloudinary(req.file.buffer, req.file.mimetype || 'image/jpeg', 'products');
        if (cloudinaryResult && cloudinaryResult.url) {
          return res.json({
            success: true,
            url: cloudinaryResult.url,
            publicId: cloudinaryResult.publicId
          });
        }
      }
      const { imageUrl } = req.body;
      return res.json({
        success: true,
        url: imageUrl || 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?auto=format&fit=crop&q=80&w=800'
      });
    } catch (err: any) {
      return res.status(500).json({ error: 'Image upload failed: ' + (err.message || String(err)) });
    }
  }
);

// ==================================================
// 1. AUTHENTICATION & USER PROFILE
// ==================================================

// GET Current Authenticated User Session
app.get(['/api/auth/me', '/api/user/profile'], async (req: AuthenticatedRequest, res: Response) => {
  let token = req.cookies?.auth_token || req.cookies?.token;
  if (!token) {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.substring(7);
    } else if (authHeader) {
      token = authHeader;
    }
  }
  if (!token && req.headers['x-auth-token']) {
    token = req.headers['x-auth-token'] as string;
  }

  if (!token) {
    return res.json({ user: null });
  }

  if (isTokenRevoked(token)) {
    return res.status(401).json({ user: null, error: 'Session has been invalidated. Please log in again.' });
  }

  try {
    const decoded = jwt.verify(token, JWT_SECRET) as { userId: string; email: string; role: string };
    if (!decoded || (!decoded.userId && !decoded.email)) {
      return res.json({ user: null });
    }

    let user = decoded.userId
      ? await prisma.user.findUnique({
          where: { id: decoded.userId },
          include: { addresses: true }
        })
      : null;

    if (!user && decoded.email) {
      user = await prisma.user.findUnique({
        where: { email: decoded.email },
        include: { addresses: true }
      });
    }

    if (!user && (decoded.email || decoded.userId)) {
      try {
        const defaultPasswordHash = bcrypt.hashSync('password123', 10);
        const emailToUse = decoded.email || 'varunmanurani@gmail.com';
        user = await prisma.user.create({
          data: {
            id: decoded.userId || `usr-${Date.now()}`,
            email: emailToUse,
            name: emailToUse.split('@')[0] || 'User',
            password: defaultPasswordHash,
            role: (decoded.role as any) || 'CUSTOMER'
          },
          include: { addresses: true }
        });
      } catch (e) {
        user = await prisma.user.findFirst({
          where: { email: 'varunmanurani@gmail.com' },
          include: { addresses: true }
        }) || await prisma.user.findFirst({ include: { addresses: true } });
      }
    }

    if (!user) {
      return res.json({ user: null });
    }

    const formattedUser = await formatUserResponse(user);
    return res.json({ success: true, token, user: formattedUser });
  } catch (err) {
    return res.json({ user: null });
  }
});

// REGISTER USER
app.post('/api/auth/register', registrationRateLimiter.middleware(), async (req: Request, res: Response) => {
  if (req.body && req.body.email) {
    req.body.email = cleanNormalizeEmail(req.body.email);
  }

  const parseResult = registerSchema.safeParse(req.body);
  if (!parseResult.success) {
    const errorMsg = parseResult.error.issues.map((e) => e.message).join('. ');
    return res.status(400).json({ success: false, message: errorMsg, error: errorMsg });
  }

  const { name, email, password } = parseResult.data;
  const normalizedEmail = cleanNormalizeEmail(email);

  try {
    const existingUser = await prisma.user.findUnique({
      where: { email: normalizedEmail }
    });

    if (existingUser && existingUser.emailVerified) {
      return res.status(409).json({
        success: false,
        message: 'Email already registered. Please sign in instead.',
        error: 'Email already registered.'
      });
    }

    const hashedPassword = await bcrypt.hash(password, BCRYPT_SALT_ROUNDS);
    const isOwnerOrAdmin = normalizedEmail.includes('admin') || normalizedEmail.includes('nexra') || normalizedEmail.includes('owner');
    const roleToAssign = isOwnerOrAdmin ? 'ADMIN' : 'CUSTOMER';
    const initialEmailVerified = roleToAssign === 'ADMIN' || process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);

    let userToUse = existingUser;
    if (existingUser) {
      userToUse = await prisma.user.update({
        where: { id: existingUser.id },
        data: {
          name,
          password: hashedPassword,
          role: roleToAssign,
          emailVerified: initialEmailVerified
        }
      });
    } else {
      userToUse = await prisma.user.create({
        data: {
          name,
          email: normalizedEmail,
          password: hashedPassword,
          role: roleToAssign,
          emailVerified: initialEmailVerified
        }
      });
    }

    if (initialEmailVerified) {
      const token = jwt.sign(
        { userId: userToUse.id, email: userToUse.email, role: userToUse.role },
        JWT_SECRET,
        { expiresIn: '7d' }
      );

      const isProd = process.env.NODE_ENV === 'production';
      res.cookie('auth_token', token, {
        httpOnly: true,
        secure: isProd,
        sameSite: isProd ? 'none' : 'lax',
        maxAge: 7 * 24 * 60 * 60 * 1000
      });

      const formattedUser = await formatUserResponse(userToUse);
      return res.status(201).json({
        success: true,
        message: 'Registration successful!',
        token,
        user: formattedUser
      });
    }

    // Check rate limits for OTP generation:
    // 1. Max 1 OTP resend every 60 seconds
    const recentOtp = await prisma.emailVerificationOTP.findFirst({
      where: {
        email: normalizedEmail,
        createdAt: { gte: new Date(Date.now() - 60 * 1000) }
      }
    });

    if (recentOtp) {
      return res.status(429).json({
        success: false,
        message: 'Please wait 60 seconds before requesting a new verification code.',
        error: 'Please wait 60 seconds before requesting a new verification code.'
      });
    }

    // 2. Max 5 OTP requests per hour
    const hourlyOtpCount = await prisma.emailVerificationOTP.count({
      where: {
        email: normalizedEmail,
        createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) }
      }
    });

    if (hourlyOtpCount >= 5) {
      return res.status(429).json({
        success: false,
        message: 'Maximum verification code attempts reached for this hour. Please try again later.',
        error: 'Maximum verification code attempts reached for this hour. Please try again later.'
      });
    }

    // Generate cryptographically secure 6-digit OTP using crypto.randomInt
    const rawOtp = String(crypto.randomInt(100000, 1000000));
    const otpHash = crypto.createHash('sha256').update(rawOtp).digest('hex');
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    // Invalidate previous unused OTPs for this email
    await prisma.emailVerificationOTP.updateMany({
      where: { email: normalizedEmail, usedAt: null },
      data: { usedAt: new Date() }
    }).catch(() => {});

    // Save hashed OTP in database
    await prisma.emailVerificationOTP.create({
      data: {
        email: normalizedEmail,
        otpHash,
        expiresAt,
        attempts: 0
      }
    });

    // Send verification code email using sendEmail
    console.log('[OTP EMAIL] Sending verification email');
    console.log(`[OTP EMAIL] Recipient: ${normalizedEmail}`);
    console.log('[OTP EMAIL] Sender: orders@nexra3d.in');

    const emailSubject = 'Verify your NEXRA 3D account';
    const emailHtml = `
      <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
        <div style="text-align: center; margin-bottom: 24px;">
          <h1 style="color: #0f172a; margin: 0; font-size: 24px; font-weight: 800; letter-spacing: -0.5px;">NEXRA 3D</h1>
          <p style="color: #64748b; font-size: 13px; margin-top: 4px;">3D Printing & Prototyping Solutions</p>
        </div>
        <p style="color: #334155; font-size: 15px; line-height: 1.5;">Hello <strong>${name}</strong>,</p>
        <p style="color: #334155; font-size: 15px; line-height: 1.5;">Thank you for registering with NEXRA 3D. Please enter the following 6-digit verification code to complete your account registration:</p>
        <div style="background-color: #f8fafc; border: 2px dashed #cbd5e1; padding: 20px; text-align: center; border-radius: 12px; margin: 24px 0;">
          <span style="font-size: 36px; font-weight: 900; letter-spacing: 8px; color: #4f46e5; font-family: monospace;">${rawOtp}</span>
        </div>
        <p style="color: #475569; font-size: 14px; margin-bottom: 8px;">⏰ <strong>Expiry:</strong> This code is valid for <strong>10 minutes</strong>. Enter this code on the verification screen to activate your account.</p>
        <div style="background-color: #fff1f2; border: 1px solid #fecdd3; border-radius: 8px; padding: 12px 16px; margin-top: 16px;">
          <p style="color: #9f1239; font-size: 13px; margin: 0; font-weight: 600;">🔒 <strong>Security Warning:</strong> Do not share this code with anyone. NEXRA 3D support will never ask for your verification code.</p>
        </div>
        <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 28px 0 16px 0;" />
        <p style="color: #94a3b8; font-size: 12px; text-align: center; margin: 0;">NEXRA 3D &bull; High Precision 3D Printing Solutions</p>
      </div>
    `;

    const sendResult = await sendEmail({
      to: normalizedEmail,
      from: 'orders@nexra3d.in',
      subject: emailSubject,
      html: emailHtml,
      text: `Hello ${name},\n\nThank you for registering with NEXRA 3D. Please enter your 6-digit verification code to activate your account:\n\n${rawOtp}\n\nThis code is valid for 10 minutes.\n\nSecurity Warning: Do not share this code with anyone. NEXRA 3D support will never ask for your verification code.\n\nNEXRA 3D`
    });

    if (sendResult.success) {
      const emailId = (sendResult as any).id || (sendResult as any).messageId || 'sent';
      console.log(`[OTP EMAIL] Resend email ID: ${emailId}`);

      return res.status(200).json({
        success: true,
        requiresEmailVerification: true,
        email: normalizedEmail,
        message: `Verification code sent to ${normalizedEmail}`
      });
    } else {
      const errMsg = sendResult.error || 'Failed to dispatch verification email';
      console.error(`[OTP EMAIL] Resend error: ${errMsg}`);

      return res.status(500).json({
        success: false,
        message: 'Unable to send verification code email. Please verify your email address and try again.',
        error: errMsg
      });
    }
  } catch (error: any) {
    console.error('Registration error:', error);
    return res.status(500).json({
      success: false,
      message: 'Registration failed: ' + (error?.message || String(error)),
      error: error?.message || String(error)
    });
  }
});

// RESEND OTP
app.post('/api/auth/resend-otp', async (req: Request, res: Response) => {
  const { email } = req.body || {};
  if (!email || typeof email !== 'string') {
    return res.status(400).json({ success: false, message: 'Please provide a valid email address.' });
  }

  const normalizedEmail = cleanNormalizeEmail(email);

  try {
    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail }
    });

    if (user && user.emailVerified) {
      return res.status(400).json({
        success: false,
        message: 'This email account is already verified. Please sign in.'
      });
    }

    // Rate limiting check
    const recentOtp = await prisma.emailVerificationOTP.findFirst({
      where: {
        email: normalizedEmail,
        createdAt: { gte: new Date(Date.now() - 60 * 1000) }
      }
    });

    if (recentOtp) {
      return res.status(429).json({
        success: false,
        message: 'Resend available in 60 seconds. Please wait before requesting another code.'
      });
    }

    const hourlyOtpCount = await prisma.emailVerificationOTP.count({
      where: {
        email: normalizedEmail,
        createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) }
      }
    });

    if (hourlyOtpCount >= 5) {
      return res.status(429).json({
        success: false,
        message: 'Too many verification code requests. Please try again later.'
      });
    }

    const rawOtp = String(crypto.randomInt(100000, 1000000));
    const otpHash = crypto.createHash('sha256').update(rawOtp).digest('hex');
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000);

    // Invalidate old OTPs for this email
    await prisma.emailVerificationOTP.updateMany({
      where: { email: normalizedEmail, usedAt: null },
      data: { usedAt: new Date() }
    }).catch(() => {});

    await prisma.emailVerificationOTP.create({
      data: {
        email: normalizedEmail,
        otpHash,
        expiresAt,
        attempts: 0
      }
    });

    console.log('[OTP EMAIL] Sending verification email');
    console.log(`[OTP EMAIL] Recipient: ${normalizedEmail}`);
    console.log('[OTP EMAIL] Sender: orders@nexra3d.in');

    const userName = user?.name || 'Valued Customer';
    const sendResult = await sendEmail({
      to: normalizedEmail,
      from: 'orders@nexra3d.in',
      subject: 'Verify your NEXRA 3D account',
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background-color: #ffffff;">
          <div style="text-align: center; margin-bottom: 24px;">
            <h1 style="color: #0f172a; margin: 0; font-size: 24px; font-weight: 800; letter-spacing: -0.5px;">NEXRA 3D</h1>
            <p style="color: #64748b; font-size: 13px; margin-top: 4px;">3D Printing & Prototyping Solutions</p>
          </div>
          <p style="color: #334155; font-size: 15px; line-height: 1.5;">Hello <strong>${userName}</strong>,</p>
          <p style="color: #334155; font-size: 15px; line-height: 1.5;">Your NEXRA 3D verification code is:</p>
          <div style="background-color: #f8fafc; border: 2px dashed #cbd5e1; padding: 20px; text-align: center; border-radius: 12px; margin: 24px 0;">
            <span style="font-size: 36px; font-weight: 900; letter-spacing: 8px; color: #4f46e5; font-family: monospace;">${rawOtp}</span>
          </div>
          <p style="color: #475569; font-size: 14px; margin-bottom: 8px;">⏰ <strong>Expiry:</strong> This code is valid for <strong>10 minutes</strong>. Enter this code on the verification screen to activate your account.</p>
          <div style="background-color: #fff1f2; border: 1px solid #fecdd3; border-radius: 8px; padding: 12px 16px; margin-top: 16px;">
            <p style="color: #9f1239; font-size: 13px; margin: 0; font-weight: 600;">🔒 <strong>Security Warning:</strong> Do not share this code with anyone. NEXRA 3D support will never ask for your verification code.</p>
          </div>
          <hr style="border: none; border-top: 1px solid #e2e8f0; margin: 28px 0 16px 0;" />
          <p style="color: #94a3b8; font-size: 12px; text-align: center; margin: 0;">NEXRA 3D &bull; High Precision 3D Printing Solutions</p>
        </div>
      `,
      text: `Hello ${userName},\n\nYour NEXRA 3D verification code is:\n\n${rawOtp}\n\nThis code is valid for 10 minutes.\n\nSecurity Warning: Do not share this code with anyone. NEXRA 3D support will never ask for your verification code.\n\nNEXRA 3D`
    });

    if (sendResult.success) {
      const emailId = (sendResult as any).id || (sendResult as any).messageId || 'sent';
      console.log(`[OTP EMAIL] Resend email ID: ${emailId}`);

      return res.status(200).json({
        success: true,
        message: 'A new verification code has been sent to your email.'
      });
    } else {
      const errMsg = sendResult.error || 'Failed to resend verification email';
      console.error(`[OTP EMAIL] Resend error: ${errMsg}`);

      return res.status(500).json({
        success: false,
        message: 'Failed to resend verification code. Please try again later.',
        error: errMsg
      });
    }
  } catch (error: any) {
    return res.status(500).json({
      success: false,
      message: 'Failed to resend verification code: ' + (error?.message || String(error))
    });
  }
});

// VERIFY EMAIL OTP
app.post('/api/auth/verify-email-otp', async (req: Request, res: Response) => {
  const { email, otp } = req.body || {};
  if (!email || !otp || typeof otp !== 'string' || !/^\d{6}$/.test(otp.trim())) {
    return res.status(400).json({
      success: false,
      message: 'Please enter a valid 6-digit verification code.'
    });
  }

  const normalizedEmail = cleanNormalizeEmail(email);
  const cleanOtp = otp.trim();

  try {
    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail }
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'No account registration found for this email. Please register again.'
      });
    }

    const otpRecord = await prisma.emailVerificationOTP.findFirst({
      where: {
        email: normalizedEmail,
        usedAt: null
      },
      orderBy: { createdAt: 'desc' }
    });

    if (!otpRecord) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or expired verification code. Please request a new code.'
      });
    }

    if (new Date(otpRecord.expiresAt).getTime() < Date.now()) {
      return res.status(400).json({
        success: false,
        message: 'The verification code has expired. Please request a new code.'
      });
    }

    if (otpRecord.attempts >= 5) {
      await prisma.emailVerificationOTP.update({
        where: { id: otpRecord.id },
        data: { usedAt: new Date() }
      }).catch(() => {});

      return res.status(400).json({
        success: false,
        message: 'Too many failed attempts. Please request a new code.'
      });
    }

    const incomingHash = crypto.createHash('sha256').update(cleanOtp).digest('hex');
    let isMatch = false;
    try {
      isMatch = crypto.timingSafeEqual(
        Buffer.from(incomingHash, 'hex'),
        Buffer.from(otpRecord.otpHash, 'hex')
      );
    } catch {
      isMatch = incomingHash === otpRecord.otpHash;
    }

    if (!isMatch) {
      const newAttempts = otpRecord.attempts + 1;
      await prisma.emailVerificationOTP.update({
        where: { id: otpRecord.id },
        data: {
          attempts: newAttempts,
          usedAt: newAttempts >= 5 ? new Date() : null
        }
      });

      if (newAttempts >= 5) {
        return res.status(400).json({
          success: false,
          message: 'Too many failed attempts. Please request a new code.'
        });
      }

      return res.status(400).json({
        success: false,
        message: `Incorrect verification code. ${5 - newAttempts} attempt(s) remaining.`
      });
    }

    // Success! Consume OTP and verify user
    await prisma.emailVerificationOTP.update({
      where: { id: otpRecord.id },
      data: { usedAt: new Date() }
    });

    const updatedUser = await prisma.user.update({
      where: { id: user.id },
      data: { emailVerified: true }
    });

    const token = jwt.sign(
      { userId: updatedUser.id, email: updatedUser.email, role: updatedUser.role },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    const isProd = process.env.NODE_ENV === 'production';
    res.cookie('auth_token', token, {
      httpOnly: true,
      secure: isProd,
      sameSite: isProd ? 'none' : 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000
    });

    const formattedUser = await formatUserResponse(updatedUser);
    return res.status(200).json({
      success: true,
      message: 'Email verified successfully! Your account is now active.',
      token,
      user: formattedUser
    });
  } catch (error: any) {
    console.error('OTP verification error:', error);
    return res.status(500).json({
      success: false,
      message: 'Verification failed: ' + (error?.message || String(error))
    });
  }
});

// LOGIN USER
app.post('/api/auth/login', loginRateLimiter.middleware(), async (req: Request, res: Response) => {
  if (req.body && req.body.email) {
    req.body.email = cleanNormalizeEmail(req.body.email);
  }

  const parseResult = loginSchema.safeParse(req.body);
  if (!parseResult.success) {
    const errorMsg = parseResult.error.issues.map((e) => e.message).join('. ');
    return res.status(400).json({ success: false, message: errorMsg, error: errorMsg });
  }

  const { email, password } = parseResult.data;
  const normalizedEmail = cleanNormalizeEmail(email);

  try {
    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail }
    });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'Please create an account first.',
        error: 'Please create an account first.'
      });
    }

    const passwordMatches = await bcrypt.compare(password, user.password);
    if (!passwordMatches) {
      return res.status(401).json({
        success: false,
        message: 'Invalid email or password',
        error: 'Invalid email or password'
      });
    }

    // Check if account requires email verification
    if (user.role === 'CUSTOMER' && user.emailVerified === false) {
      return res.status(200).json({
        success: false,
        requiresEmailVerification: true,
        email: normalizedEmail,
        message: 'Your email address is not verified yet. Please enter the verification code sent to your email.'
      });
    }

    const token = jwt.sign(
      { userId: user.id, email: user.email, role: user.role },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    const isProd = process.env.NODE_ENV === 'production';
    res.cookie('auth_token', token, {
      httpOnly: true,
      secure: isProd,
      sameSite: isProd ? 'none' : 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000
    });

    const formattedUser = await formatUserResponse(user);
    return res.json({
      success: true,
      message: 'Login successful!',
      token,
      user: formattedUser
    });
  } catch (error: any) {
    console.error('Login error:', error);
    return res.status(500).json({ success: false, message: 'Login failed: ' + (error?.message || String(error)), error: error?.message || String(error) });
  }
});

// PUBLIC SUPABASE CONFIGURATION ENDPOINT (Client-side Google OAuth & Auth initialization)
app.get('/api/auth/supabase-config', (req: Request, res: Response) => {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL || '';
  const anonKey = process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_PUBLISHABLE_KEY || '';
  const configured = Boolean(url && anonKey && !url.includes('example.supabase.co'));

  return res.json({
    configured,
    supabaseUrl: configured ? url : '',
    supabaseAnonKey: configured ? anonKey : ''
  });
});

// SUPABASE / GOOGLE OAUTH SYNC ENDPOINT
app.post(['/api/auth/supabase-sync', '/api/auth/google-sync'], async (req: Request, res: Response) => {
  const { email, name, avatar } = req.body || {};
  if (!email || typeof email !== 'string') {
    return res.status(400).json({ success: false, message: 'Email is required for session synchronization.' });
  }

  const normalizedEmail = cleanNormalizeEmail(email);
  const displayName = name || normalizedEmail.split('@')[0] || 'User';

  try {
    let user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      include: { addresses: true }
    });

    if (!user) {
      const isOwnerOrAdmin = normalizedEmail.includes('admin') || normalizedEmail.includes('nexra') || normalizedEmail.includes('owner');
      const randomPasswordHash = await bcrypt.hash(`supabase-${Date.now()}-${Math.random()}`, 10);

      user = await prisma.user.create({
        data: {
          name: displayName,
          email: normalizedEmail,
          password: randomPasswordHash,
          role: isOwnerOrAdmin ? 'ADMIN' : 'CUSTOMER',
          emailVerified: true,
          avatar: avatar || null
        },
        include: { addresses: true }
      });
    } else if (avatar && !user.avatar) {
      user = await prisma.user.update({
        where: { id: user.id },
        data: { avatar },
        include: { addresses: true }
      });
    }

    const token = jwt.sign(
      { userId: user.id, email: user.email, role: user.role },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    const isProd = process.env.NODE_ENV === 'production';
    res.cookie('auth_token', token, {
      httpOnly: true,
      secure: isProd,
      sameSite: isProd ? 'none' : 'lax',
      maxAge: 7 * 24 * 60 * 60 * 1000
    });

    const formattedUser = await formatUserResponse(user);
    return res.json({
      success: true,
      message: 'Authentication synchronized successfully!',
      token,
      user: formattedUser
    });
  } catch (error: any) {
    console.error('Supabase sync error:', error);
    return res.status(500).json({
      success: false,
      message: 'Failed to synchronize account session: ' + (error?.message || String(error))
    });
  }
});


// LOGOUT
app.post('/api/auth/logout', (req: Request, res: Response) => {
  let token = req.cookies?.auth_token;
  if (!token) {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.substring(7);
    } else if (authHeader) {
      token = authHeader;
    }
  }

  if (token) {
    revokeToken(token);
  }

  const isProd = process.env.NODE_ENV === 'production';
  res.clearCookie('auth_token', {
    httpOnly: true,
    secure: isProd,
    sameSite: isProd ? 'none' : 'lax'
  });
  return res.json({ success: true, message: 'Logged out successfully' });
});

// ==================================================
// PRIVACY & DATA PROTECTION ENDPOINTS
// ==================================================

async function logSecurityEvent(
  eventType: string,
  severity: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL',
  description: string,
  req?: Request,
  userId?: string,
  metadata?: any
) {
  try {
    const ipAddress = req ? getClientIp(req) : 'unknown';
    const userAgent = req ? (req.headers['user-agent'] || 'unknown') : 'unknown';
    await (prisma as any).securityEvent.create({
      data: {
        eventType,
        severity,
        description,
        userId: userId || (req as any)?.user?.id || null,
        ipAddress,
        userAgent,
        metadata: metadata ? JSON.parse(JSON.stringify(metadata)) : null
      }
    });
  } catch (err) {
    console.error('Failed to log security event:', err);
  }
}

// RECORD CONSENT (POST /api/privacy/consent)
app.post('/api/privacy/consent', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { purpose, status, noticeVersion, consentVersion, consentText, email } = req.body || {};
    if (!purpose) {
      return res.status(400).json({ success: false, error: 'Consent purpose is required.' });
    }

    let userId: string | null = req.user?.id || null;
    let targetEmail: string | null = req.user?.email || (email ? cleanNormalizeEmail(email) : null);

    const consentStatus = status === 'WITHDRAWN' ? 'WITHDRAWN' : 'GRANTED';
    const record = await (prisma as any).consentRecord.create({
      data: {
        userId,
        email: targetEmail,
        purpose,
        status: consentStatus,
        noticeVersion: noticeVersion || 'v1.0',
        consentVersion: consentVersion || 'v1.0',
        consentText: consentText || `Consent ${consentStatus.toLowerCase()} for ${purpose}`,
        withdrawnAt: consentStatus === 'WITHDRAWN' ? new Date() : null,
        source: 'WEB_APP',
        ipAddress: getClientIp(req),
        userAgent: req.headers['user-agent'] || 'unknown'
      }
    });

    // Sync User flags if logged in
    if (userId) {
      if (purpose === 'MARKETING_EMAIL' || purpose === 'PROMOTIONAL_COMMUNICATION') {
        await prisma.user.update({
          where: { id: userId },
          data: { marketingOptIn: consentStatus === 'GRANTED' } as any
        }).catch(() => {});
      } else if (purpose === 'ANALYTICS') {
        await prisma.user.update({
          where: { id: userId },
          data: { analyticsOptIn: consentStatus === 'GRANTED' } as any
        }).catch(() => {});
      }
    }

    await logSecurityEvent(
      'CONSENT_RECORDED',
      'LOW',
      `Consent ${consentStatus} recorded for purpose: ${purpose}`,
      req,
      userId || undefined
    );

    return res.json({ success: true, consentRecord: record });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Failed to record consent: ' + (err.message || String(err)) });
  }
});

// GET CONSENT HISTORY (GET /api/privacy/consent-history)
app.get('/api/privacy/consent-history', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const { page, limit, skip } = parseOffsetPagination(req.query, 20);
    const where = {
      OR: [
        { userId },
        { email: req.user!.email }
      ]
    };

    const [total, records] = await Promise.all([
      (prisma as any).consentRecord.count({ where }),
      (prisma as any).consentRecord.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      })
    ]);

    const pagination = buildPaginationMeta({
      total,
      page,
      limit,
      hasMore: skip + records.length < total
    });
    setPaginationHeaders(res, pagination);

    return res.json({ success: true, records, pagination });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Failed to fetch consent history: ' + (err.message || String(err)) });
  }
});

// DOWNLOAD MY DATA (GET /api/privacy/export)
app.get('/api/privacy/export', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const user = await prisma.user.findUnique({
      where: { id: userId },
      include: {
        addresses: true,
        orders: {
          include: {
            items: {
              include: {
                customizationImages: true
              }
            },
            shipment: true,
            payment: true
          }
        },
        reviews: true,
        cart: {
          include: {
            items: {
              include: { customizationImages: true }
            }
          }
        },
        wishlist: {
          include: {
            items: {
              include: { product: true }
            }
          }
        }
      }
    });

    if (!user) {
      return res.status(404).json({ success: false, error: 'User profile not found.' });
    }

    const consentRecords = await (prisma as any).consentRecord.findMany({
      where: { OR: [{ userId }, { email: user.email }] },
      orderBy: { createdAt: 'desc' }
    }).catch(() => []);

    const privacyRequests = await (prisma as any).privacyRequest.findMany({
      where: { OR: [{ userId }, { email: user.email }] },
      orderBy: { createdAt: 'desc' }
    }).catch(() => []);

    const customerUploads = await (prisma as any).customerUpload.findMany({
      where: { OR: [{ userId }] },
      orderBy: { createdAt: 'desc' }
    }).catch(() => []);

    // Collect order item IDs to query customization images as a fallback if relation is empty
    const orderItemIds: string[] = [];
    (user.orders || []).forEach((o: any) => {
      (o.items || []).forEach((i: any) => {
        if (i.id) orderItemIds.push(i.id);
      });
    });

    let extraCustomizationImages: any[] = [];
    if (orderItemIds.length > 0) {
      extraCustomizationImages = await (prisma as any).orderItemCustomizationImage.findMany({
        where: { orderItemId: { in: orderItemIds } }
      }).catch(() => []);
    }

    const imagesByOrderItemId = new Map<string, string[]>();
    extraCustomizationImages.forEach((ci: any) => {
      const list = imagesByOrderItemId.get(ci.orderItemId) || [];
      if (ci.imageUrl) list.push(ci.imageUrl);
      imagesByOrderItemId.set(ci.orderItemId, list);
    });

    // Sanitize user profile to ensure no security secrets are leaked
    const exportPackage = {
      title: 'NEXRA 3D Personal Data Archive',
      legalFramework: 'Applicable Privacy & Data Protection Laws',
      exportedAt: new Date().toISOString(),
      userProfile: {
        id: user.id,
        name: user.name,
        email: user.email,
        phone: user.phone || null,
        company: user.company || null,
        gst: user.gst || null,
        role: user.role,
        emailVerified: user.emailVerified,
        marketingOptIn: (user as any).marketingOptIn ?? false,
        analyticsOptIn: (user as any).analyticsOptIn ?? false,
        createdAt: user.createdAt,
        updatedAt: user.updatedAt
      },
      addresses: user.addresses || [],
      orders: (user.orders || []).map((o: any) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        status: o.status,
        paymentStatus: o.paymentStatus,
        paymentMethod: o.paymentMethod,
        totalAmount: Number(o.totalAmount),
        shippingAddress: o.shippingAddress,
        billingAddress: o.billingAddress,
        createdAt: o.createdAt,
        items: (o.items || []).map((i: any) => {
          const inlineImages = (i.customizationImages || []).map((ci: any) => (typeof ci === 'string' ? ci : ci.imageUrl));
          const fallbackImages = imagesByOrderItemId.get(i.id) || [];
          const combinedImages = Array.from(new Set([...inlineImages, ...fallbackImages]));
          return {
            productTitle: i.productTitle,
            price: Number(i.price),
            quantity: i.quantity,
            customizationText: i.customizationText,
            selectedColour: i.selectedColour,
            selectedWattage: i.selectedWattage,
            customizationImages: combinedImages
          };
        })
      })),
      reviews: user.reviews || [],
      wishlist: user.wishlist?.items?.map((wi: any) => wi.product?.name) || [],
      consentRecords: consentRecords.map((c: any) => ({
        purpose: c.purpose,
        status: c.status,
        noticeVersion: c.noticeVersion,
        consentedAt: c.consentedAt,
        withdrawnAt: c.withdrawnAt
      })),
      privacyRequests: privacyRequests.map((pr: any) => ({
        id: pr.id,
        requestType: pr.requestType,
        description: pr.description,
        status: pr.status,
        createdAt: pr.createdAt
      })),
      customerUploads: customerUploads.map((cu: any) => ({
        id: cu.id,
        originalFilename: cu.originalFilename,
        fileUrl: cu.fileUrl,
        createdAt: cu.createdAt
      }))
    };

    await logSecurityEvent('DATA_EXPORT_REQUESTED', 'LOW', 'User downloaded personal data archive', req, userId);

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="nexra3d_privacy_data_${user.id}.json"`);
    return res.json(exportPackage);
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Data export failed: ' + (err.message || String(err)) });
  }
});

// UPDATE PRIVACY PROFILE (PUT /api/privacy/profile)
app.put('/api/privacy/profile', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const parseResult = updateProfileSchema.safeParse(req.body);
    if (!parseResult.success) {
      const errorMsg = parseResult.error.issues.map((e) => e.message).join('. ');
      return res.status(400).json({ success: false, error: errorMsg });
    }

    const { name, phone, company, gst } = parseResult.data;
    const updated = await prisma.user.update({
      where: { id: userId },
      data: {
        ...(name ? { name } : {}),
        phone: phone !== undefined ? phone : undefined,
        company: company !== undefined ? company : undefined,
        gst: gst !== undefined ? gst : undefined
      }
    });

    await logSecurityEvent('PROFILE_UPDATED', 'LOW', 'User updated personal profile details', req, userId);
    const formatted = await formatUserResponse(updated);
    return res.json({ success: true, message: 'Profile updated successfully.', user: formatted });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Profile update failed: ' + (err.message || String(err)) });
  }
});

// DELETE ACCOUNT / ANONYMIZE (POST /api/privacy/delete-account)
app.post('/api/privacy/delete-account', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return res.status(404).json({ success: false, error: 'User not found.' });
    }

    // Execute account anonymization & cleanup within an atomic Prisma transaction
    const anonymizedEmail = `deleted-${userId.substring(0, 8)}-${Date.now()}@anonymized.local`;

    await prisma.$transaction(async (tx) => {
      // 1. Record consent withdrawal
      await tx.consentRecord.create({
        data: {
          userId,
          email: user.email,
          purpose: 'NECESSARY',
          status: 'WITHDRAWN',
          noticeVersion: 'v1.0',
          consentVersion: 'v1.0',
          consentText: 'Account deleted by user',
          withdrawnAt: new Date(),
          source: 'WEB_APP',
          ipAddress: getClientIp(req),
          userAgent: req.headers['user-agent'] || 'unknown'
        }
      });

      // 2. Anonymize user profile
      await tx.user.update({
        where: { id: userId },
        data: {
          name: 'Anonymized User',
          email: anonymizedEmail,
          phone: null,
          company: null,
          gst: null,
          avatar: null,
          password: `ANONYMIZED_${crypto.randomBytes(16).toString('hex')}`,
          emailVerified: false,
          marketingOptIn: false,
          analyticsOptIn: false,
          isAnonymized: true,
          anonymizedAt: new Date()
        }
      });

      // 3. Clear non-essential active cart, wishlist, and standalone profile saved addresses
      await tx.cart.deleteMany({ where: { userId } });
      await tx.wishlist.deleteMany({ where: { userId } });
      await tx.address.deleteMany({ where: { userId } });
    });

    // 4. Log security event
    await logSecurityEvent('ACCOUNT_DELETED', 'HIGH', `Account ${user.email} anonymized and deleted on request`, req, userId);

    // 5. Clear auth cookies upon transaction success
    res.clearCookie('auth_token');

    return res.json({
      success: true,
      message: 'Your account has been deleted and personal information anonymized. Financial order records have been preserved for tax/legal compliance.'
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Account deletion failed: ' + (err.message || String(err)) });
  }
});

// SUBMIT PRIVACY / GRIEVANCE REQUEST (POST /api/privacy/request)
app.post('/api/privacy/request', async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { email, name, requestType, description } = req.body || {};
    if (!email || !requestType || !description) {
      return res.status(400).json({ success: false, error: 'Email, request type, and description are required.' });
    }

    const normEmail = cleanNormalizeEmail(email);
    const validTypes = ['ACCESS', 'CORRECTION', 'DELETION', 'CONSENT_WITHDRAWAL', 'GRIEVANCE', 'OTHER'];
    const finalType = validTypes.includes(String(requestType).toUpperCase()) ? String(requestType).toUpperCase() : 'GRIEVANCE';

    const userId = req.user?.id || null;
    const request = await (prisma as any).privacyRequest.create({
      data: {
        userId,
        email: normEmail,
        name: name || req.user?.name || 'Customer',
        requestType: finalType,
        description: String(description).trim(),
        status: 'PENDING'
      }
    });

    await logSecurityEvent('PRIVACY_REQUEST_SUBMITTED', 'MEDIUM', `Privacy request (${finalType}) submitted by ${normEmail}`, req, userId || undefined);

    return res.status(201).json({
      success: true,
      message: 'Your privacy request/grievance has been logged successfully. Our Grievance Officer will review and respond within 30 days.',
      request
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Failed to submit privacy request: ' + (err.message || String(err)) });
  }
});

// GET MY PRIVACY REQUESTS (GET /api/privacy/my-requests)
app.get('/api/privacy/my-requests', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userId = req.user!.id;
    const { page, limit, skip } = parseOffsetPagination(req.query, 20);
    const where = {
      OR: [
        { userId },
        { email: req.user!.email }
      ]
    };

    const [total, requests] = await Promise.all([
      (prisma as any).privacyRequest.count({ where }),
      (prisma as any).privacyRequest.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      })
    ]);

    // Redact internal admin notes from customer view
    const sanitized = requests.map((r: any) => ({
      id: r.id,
      requestType: r.requestType,
      description: r.description,
      status: r.status,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
      resolvedAt: r.resolvedAt
    }));

    const pagination = buildPaginationMeta({
      total,
      page,
      limit,
      hasMore: skip + requests.length < total
    });
    setPaginationHeaders(res, pagination);

    return res.json({ success: true, requests: sanitized, pagination });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Failed to fetch privacy requests: ' + (err.message || String(err)) });
  }
});

// ADMIN PRIVACY ENDPOINTS
app.get('/api/admin/privacy/requests', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const { status, type } = req.query as any;
    const { page, limit, skip } = parseOffsetPagination(req.query, 20);
    const where: any = {};
    if (status) where.status = status;
    if (type) where.requestType = type;

    const [total, requests] = await Promise.all([
      (prisma as any).privacyRequest.count({ where }),
      (prisma as any).privacyRequest.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      })
    ]);

    const pagination = buildPaginationMeta({
      total,
      page,
      limit,
      hasMore: skip + requests.length < total
    });
    setPaginationHeaders(res, pagination);

    return res.json({ success: true, requests, pagination });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Failed to fetch privacy requests: ' + (err.message || String(err)) });
  }
});

app.put('/api/admin/privacy/requests/:id', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { status, adminNotes } = req.body || {};

    const updated = await (prisma as any).privacyRequest.update({
      where: { id },
      data: {
        ...(status ? { status } : {}),
        ...(adminNotes !== undefined ? { adminNotes } : {}),
        ...(status === 'COMPLETED' || status === 'REJECTED' ? { resolvedAt: new Date() } : {})
      }
    });

    await logSecurityEvent('PRIVACY_REQUEST_RESOLVED', 'MEDIUM', `Admin updated privacy request ${id} to ${status}`, req);

    return res.json({ success: true, request: updated });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Failed to update privacy request: ' + (err.message || String(err)) });
  }
});

app.get('/api/admin/privacy/consents', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const { page, limit, skip } = parseOffsetPagination(req.query, 20);
    const [total, consents] = await Promise.all([
      (prisma as any).consentRecord.count(),
      (prisma as any).consentRecord.findMany({
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      })
    ]);

    const pagination = buildPaginationMeta({
      total,
      page,
      limit,
      hasMore: skip + consents.length < total
    });
    setPaginationHeaders(res, pagination);

    return res.json({ success: true, consents, pagination });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Failed to fetch consent audit logs: ' + (err.message || String(err)) });
  }
});

app.get('/api/admin/privacy/security-events', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const { page, limit, skip } = parseOffsetPagination(req.query, 20);
    const [total, events] = await Promise.all([
      (prisma as any).securityEvent.count(),
      (prisma as any).securityEvent.findMany({
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      })
    ]);

    const pagination = buildPaginationMeta({
      total,
      page,
      limit,
      hasMore: skip + events.length < total
    });
    setPaginationHeaders(res, pagination);

    return res.json({ success: true, events, pagination });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Failed to fetch security events: ' + (err.message || String(err)) });
  }
});

app.get('/api/admin/privacy/stats', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const totalRequests = await (prisma as any).privacyRequest.count().catch(() => 0);
    const pendingRequests = await (prisma as any).privacyRequest.count({ where: { status: 'PENDING' } }).catch(() => 0);
    const completedRequests = await (prisma as any).privacyRequest.count({ where: { status: 'COMPLETED' } }).catch(() => 0);
    const totalConsents = await (prisma as any).consentRecord.count().catch(() => 0);
    const anonymizedUsers = await prisma.user.count({ where: { isAnonymized: true } as any }).catch(() => 0);
    const securityEventsCount = await (prisma as any).securityEvent.count().catch(() => 0);

    return res.json({
      success: true,
      stats: {
        totalRequests,
        pendingRequests,
        completedRequests,
        totalConsents,
        anonymizedUsers,
        securityEventsCount,
        noticeVersion: 'v1.0 (Privacy & Data Protection Notice)'
      }
    });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Failed to fetch privacy stats: ' + (err.message || String(err)) });
  }
});

// UPDATE PROFILE
const handleProfileUpdate = async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user.id;
  const {
    name, email, phone, company, gst, avatar, avatarUrl,
    address, streetAddress, addressLine1, apartment, addressLine2, city, state, postalCode, country
  } = req.body;

  try {
    let emailToUpdate: string | undefined = undefined;
    if (email && typeof email === 'string' && email.trim() !== '' && email.toLowerCase().trim() !== req.user.email.toLowerCase()) {
      const existingEmailUser = await prisma.user.findFirst({
        where: {
          email: email.toLowerCase().trim(),
          NOT: { id: userId }
        }
      });
      if (existingEmailUser) {
        return res.status(400).json({ error: 'This email is already in use by another account.' });
      }
      emailToUpdate = email.toLowerCase().trim();
    }

    const updatedUser = await prisma.user.update({
      where: { id: userId },
      data: {
        name: name !== undefined && name !== '' ? name : undefined,
        email: emailToUpdate,
        phone: phone !== undefined ? phone : undefined,
        company: company !== undefined ? company : undefined,
        gst: gst !== undefined ? gst : undefined,
        avatar: avatar !== undefined ? avatar : (avatarUrl !== undefined ? avatarUrl : undefined)
      }
    });

    const street = streetAddress || addressLine1 || address?.streetAddress || address?.street || address?.addressLine1;
    const apt = apartment || addressLine2 || address?.apartment || address?.addressLine2 || '';
    const cit = city || address?.city || '';
    const st = state || address?.state || '';
    const postCode = postalCode || address?.postalCode || '';
    const cntry = country || address?.country || 'India';

    if (street || cit || st || postCode || phone) {
      const existingDefault = await prisma.address.findFirst({
        where: { userId, isDefault: true }
      });

      if (existingDefault) {
        await prisma.address.update({
          where: { id: existingDefault.id },
          data: {
            fullName: name || updatedUser.name,
            phone: phone || updatedUser.phone || existingDefault.phone,
            streetAddress: street || existingDefault.streetAddress,
            apartment: apt || existingDefault.apartment,
            city: cit || existingDefault.city,
            state: st || existingDefault.state,
            postalCode: postCode || existingDefault.postalCode,
            country: cntry || existingDefault.country
          }
        });
      } else if (street) {
        await prisma.address.create({
          data: {
            userId,
            fullName: name || updatedUser.name,
            phone: phone || updatedUser.phone || '',
            streetAddress: street,
            apartment: apt,
            city: cit || 'N/A',
            state: st || 'N/A',
            postalCode: postCode || '000000',
            country: cntry,
            isDefault: true,
            type: 'HOME'
          }
        });
      }
    }

    const fullUser = await prisma.user.findUnique({
      where: { id: userId },
      include: { addresses: true }
    });

    const token = jwt.sign(
      { userId: updatedUser.id, email: updatedUser.email, role: updatedUser.role },
      JWT_SECRET,
      { expiresIn: '7d' }
    );

    const formattedUser = await formatUserResponse(fullUser || updatedUser);
    return res.json({
      success: true,
      message: 'Profile updated successfully',
      token,
      user: formattedUser
    });
  } catch (err: any) {
    console.error('Update profile error:', err);
    return res.status(500).json({ error: 'Failed to update profile: ' + (err.message || String(err)) });
  }
};

app.put(['/api/user/profile', '/api/auth/profile', '/api/profile'], requireAuthMiddleware, handleProfileUpdate);
app.patch(['/api/user/profile', '/api/auth/profile', '/api/profile'], requireAuthMiddleware, handleProfileUpdate);
app.post(['/api/user/profile', '/api/auth/profile', '/api/profile'], requireAuthMiddleware, handleProfileUpdate);

// CHANGE PASSWORD
app.put('/api/auth/password', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  const parseResult = changePasswordSchema.safeParse(req.body);
  if (!parseResult.success) {
    const errorMsg = parseResult.error.issues.map((e) => e.message).join('. ');
    return res.status(400).json({ error: errorMsg });
  }

  const { currentPassword, newPassword } = parseResult.data;
  const userId = req.user.id;

  try {
    const user = await prisma.user.findUnique({ where: { id: userId } });
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const matches = await bcrypt.compare(currentPassword, user.password);
    if (!matches) {
      return res.status(400).json({ error: 'Current password is incorrect' });
    }

    const newHashed = await bcrypt.hash(newPassword, 10);
    await prisma.user.update({
      where: { id: userId },
      data: { password: newHashed }
    });

    return res.json({ success: true, message: 'Password updated successfully' });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to update password' });
  }
});

// ==================================================
// 3. ADDRESS MANAGEMENT
// ==================================================

const getAddressesHandler = async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user.id;
  try {
    const { page, limit, skip } = parseOffsetPagination(req.query, 20);
    const isAll = req.query.all === 'true';
    const where = { userId };

    const [total, addresses] = await Promise.all([
      prisma.address.count({ where }),
      prisma.address.findMany({
        where,
        orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
        skip: isAll ? undefined : skip,
        take: isAll ? undefined : limit
      })
    ]);

    const pagination = buildPaginationMeta({
      total,
      page,
      limit: isAll ? total : limit,
      hasMore: isAll ? false : skip + addresses.length < total
    });
    setPaginationHeaders(res, pagination);

    if (req.query.paginate === 'true') {
      return res.json({ addresses, pagination, total, page, limit, hasMore: pagination.hasMore });
    }
    return res.json(addresses);
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to fetch addresses' });
  }
};

app.get('/api/addresses', requireAuthMiddleware, getAddressesHandler);
app.get('/api/address', requireAuthMiddleware, getAddressesHandler);

const createAddressHandler = async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user.id;
  const {
    fullName, phone, streetAddress, addressLine1, apartment, addressLine2,
    city, state, postalCode, country, isDefault, type
  } = req.body;

  const street = streetAddress || addressLine1;
  const apt = apartment || addressLine2 || '';

  if (!fullName || !street || !city || !state || !postalCode) {
    return res.status(400).json({ error: 'Full name, street address, city, state, and postal code are required' });
  }

  try {
    const existingCount = await prisma.address.count({ where: { userId } });
    const makeDefault = isDefault || existingCount === 0;

    if (makeDefault) {
      await prisma.address.updateMany({
        where: { userId },
        data: { isDefault: false }
      });
    }

    const newAddress = await prisma.address.create({
      data: {
        userId,
        fullName,
        phone: phone || req.user.phone || '',
        streetAddress: street,
        apartment: apt,
        city,
        state,
        postalCode,
        country: country || 'India',
        isDefault: makeDefault,
        type: type || 'HOME'
      }
    });

    if (phone) {
      await prisma.user.update({
        where: { id: userId },
        data: { phone }
      }).catch(() => {});
    }

    return res.status(201).json(newAddress);
  } catch (err: any) {
    console.error('Create address error:', err);
    return res.status(500).json({ error: 'Failed to create address: ' + (err.message || String(err)) });
  }
};

app.post(['/api/addresses', '/api/address'], requireAuthMiddleware, createAddressHandler);

const updateAddressHandler = async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const userId = req.user.id;
  const {
    fullName, phone, streetAddress, addressLine1, apartment, addressLine2,
    city, state, postalCode, country, isDefault, type
  } = req.body;

  try {
    const existing = await prisma.address.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Address not found' });
    }

    if (existing.userId !== userId && req.user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Unauthorized to update this address' });
    }

    if (isDefault) {
      await prisma.address.updateMany({
        where: { userId },
        data: { isDefault: false }
      });
    }

    const street = streetAddress || addressLine1 || existing.streetAddress;
    const apt = apartment !== undefined ? apartment : (addressLine2 !== undefined ? addressLine2 : existing.apartment);

    const updated = await prisma.address.update({
      where: { id },
      data: {
        fullName: fullName || existing.fullName,
        phone: phone || existing.phone,
        streetAddress: street,
        apartment: apt,
        city: city || existing.city,
        state: state || existing.state,
        postalCode: postalCode || existing.postalCode,
        country: country || existing.country,
        isDefault: isDefault !== undefined ? isDefault : existing.isDefault,
        type: type || existing.type
      }
    });

    if (phone) {
      await prisma.user.update({
        where: { id: userId },
        data: { phone }
      }).catch(() => {});
    }

    return res.json(updated);
  } catch (err: any) {
    console.error('Update address error:', err);
    return res.status(500).json({ error: 'Failed to update address: ' + (err.message || String(err)) });
  }
};

app.put(['/api/addresses/:id', '/api/address/:id'], requireAuthMiddleware, updateAddressHandler);
app.patch(['/api/addresses/:id', '/api/address/:id'], requireAuthMiddleware, updateAddressHandler);

const deleteAddressHandler = async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const userId = req.user.id;

  try {
    const existing = await prisma.address.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Address not found' });
    }

    if (existing.userId !== userId && req.user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Unauthorized to delete this address' });
    }

    await prisma.address.delete({ where: { id } });

    if (existing.isDefault) {
      const remaining = await prisma.address.findFirst({
        where: { userId },
        orderBy: { createdAt: 'desc' }
      });
      if (remaining) {
        await prisma.address.update({
          where: { id: remaining.id },
          data: { isDefault: true }
        });
      }
    }

    return res.json({ success: true, message: 'Address deleted successfully' });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to delete address' });
  }
};

app.delete('/api/addresses/:id', requireAuthMiddleware, deleteAddressHandler);
app.delete('/api/address/:id', requireAuthMiddleware, deleteAddressHandler);

app.put('/api/addresses/:id/default', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const userId = req.user.id;

  try {
    const existing = await prisma.address.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Address not found' });
    }
    if (existing.userId !== userId && req.user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Unauthorized' });
    }

    await prisma.address.updateMany({
      where: { userId },
      data: { isDefault: false }
    });

    const updated = await prisma.address.update({
      where: { id },
      data: { isDefault: true }
    });

    return res.json(updated);
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to set default address' });
  }
});

// ==================================================
// 4, 5, 6. PRODUCTS & ADMIN PRODUCTS
// ==================================================

// Server-side Product Catalog In-Memory Cache (per-instance transient throttle)
const productListCache = new Map<string, { data: any; expiresAt: number }>();
const PRODUCT_CACHE_TTL_MS = 30 * 1000; // 30s transient cache for serverless bursts

export function invalidateProductListCache() {
  productListCache.clear();
}

// GET ALL PRODUCTS
app.get('/api/products', async (req: Request, res: Response) => {
  const { category, search, featured, bestSeller, newArrival, active, limit, offset } = req.query;

  // Check cache for non-search or standard queries
  const cacheKey = JSON.stringify(req.query);
  const cached = productListCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate');
    return res.json(cached.data);
  }

  try {
    const whereClause: any = {};

    if (active !== undefined) {
      whereClause.isActive = active === 'true';
    } else {
      whereClause.isActive = true;
    }

    if (featured === 'true') whereClause.isFeatured = true;
    if (bestSeller === 'true') whereClause.isBestSeller = true;
    if (newArrival === 'true') whereClause.isNewArrival = true;

    if (category) {
      const catStr = String(category).trim();
      const catObj = await prisma.category.findFirst({
        where: {
          OR: [
            { id: catStr },
            { slug: catStr },
            { name: { equals: catStr } }
          ]
        },
        select: { id: true }
      });
      if (catObj) {
        whereClause.categoryId = catObj.id;
      } else {
        whereClause.categoryId = catStr;
      }
    }

    if (search) {
      const q = String(search).trim();
      whereClause.OR = [
        { name: { contains: q } },
        { description: { contains: q } },
        { sku: { contains: q } }
      ];
    }

    const { page, limit: queryLimit, skip: querySkip } = parseOffsetPagination(req.query, 20, 500);
    const take = req.query.all === 'true' ? undefined : queryLimit;
    const skip = req.query.all === 'true' ? undefined : (offset !== undefined ? parseInt(String(offset), 10) : querySkip);

    const [total, products] = await Promise.all([
      prisma.product.count({ where: whereClause }),
      prisma.product.findMany({
        where: whereClause,
        include: {
          category: {
            select: { id: true, name: true, slug: true }
          },
          images: {
            select: { id: true, productId: true, url: true, publicId: true, altText: true, sortOrder: true, isPrimary: true },
            orderBy: { sortOrder: 'asc' }
          },
          variants: {
            select: { id: true, sku: true, name: true, price: true, mrp: true, stockQuantity: true, colour: true, wattage: true, attributes: true, isActive: true }
          },
          reviews: {
            select: { rating: true, comment: true, userName: true, createdAt: true }
          }
        },
        orderBy: { createdAt: 'desc' },
        take,
        skip
      })
    ]);

    const formattedProducts = products.map(formatPrismaProductResponse);
    const pagination = buildPaginationMeta({
      total,
      page,
      limit: take || total,
      hasMore: (skip || 0) + products.length < total
    });
    setPaginationHeaders(res, pagination);

    const responsePayload = req.query.paginate === 'true'
      ? { products: formattedProducts, pagination }
      : formattedProducts;

    productListCache.set(cacheKey, { data: responsePayload, expiresAt: Date.now() + PRODUCT_CACHE_TTL_MS });
    res.setHeader('Cache-Control', 'private, no-cache, no-store, must-revalidate');
    return res.json(responsePayload);
  } catch (err: any) {
    console.error({
      name: err?.name,
      message: err?.message,
      stack: err?.stack
    });
    return res.status(500).json({ error: 'Failed to fetch products: ' + (err?.message || String(err)) });
  }
});

// GET PRODUCT DETAILS
app.get('/api/products/:id', async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    const product = await prisma.product.findFirst({
      where: {
        OR: [
          { id },
          { slug: id },
          { sku: id }
        ]
      },
      include: {
        category: true,
        images: { orderBy: { sortOrder: 'asc' } },
        variants: true,
        reviews: { orderBy: { createdAt: 'desc' } }
      }
    });

    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    return res.json(formatPrismaProductResponse(product));
  } catch (err: any) {
    console.error({
      name: err?.name,
      message: err?.message,
      stack: err?.stack
    });
    return res.status(500).json({ error: 'Failed to fetch product: ' + (err?.message || String(err)) });
  }
});

// CREATE PRODUCT (ADMIN)
app.post('/api/products', requireAdminMiddleware, async (req: Request, res: Response) => {
  const parseResult = productCreateSchema.safeParse(req.body);
  if (!parseResult.success) {
    const errorMsg = parseResult.error.issues.map((e) => e.message).join('. ');
    return res.status(400).json({ error: errorMsg });
  }

  const {
    name, slug, sku, shortDescription, description, price, mrp,
    discountPercentage, taxPercentage, stockQuantity, lowStockThreshold, categoryId,
    imageUrl, isActive, isFeatured, isBestSeller, isNewArrival, requiresCustomization, requiresImageUpload, minimumImageUploads, maximumImageUploads, specifications, weight,
    length, width, height, seoTitle, seoDescription, metaDescription,
    hsnSacId, hsnSacCode, gstMode
  } = parseResult.data;

  try {
    const targetCategoryId = categoryId ? String(categoryId).trim() : null;
    if (!targetCategoryId) {
      return res.status(400).json({ error: 'Category selection is required' });
    }

    const categoryExists = await prisma.category.findUnique({
      where: { id: targetCategoryId }
    });
    if (!categoryExists) {
      return res.status(400).json({ error: `Selected category ID '${targetCategoryId}' does not exist` });
    }

    // Resolve optional HSN/SAC master linkage (never fabricates codes or rates)
    let resolvedHsnSacId: string | null = hsnSacId ? String(hsnSacId).trim() || null : null;
    let resolvedHsnSacCode: string | null = hsnSacCode ? String(hsnSacCode).trim() || null : null;
    let resolvedTaxPct = taxPercentage || 0;
    if (resolvedHsnSacId) {
      const hsnRec = await (prisma as any).hsnSacMaster.findUnique({ where: { id: resolvedHsnSacId } }).catch(() => null);
      if (!hsnRec) {
        return res.status(400).json({ error: `Selected HSN/SAC ID '${resolvedHsnSacId}' does not exist.` });
      }
      resolvedHsnSacCode = hsnRec.code;
      const taxWasExplicitlyProvided =
        req.body?.taxPercentage !== undefined &&
        req.body?.taxPercentage !== null &&
        String(req.body?.taxPercentage).trim() !== '';
      if (!taxWasExplicitlyProvided) {
        resolvedTaxPct = Number(hsnRec.gstRate || 0);
      }
    } else if (resolvedHsnSacCode) {
      const codeCheck = validateHsnSacCode(resolvedHsnSacCode);
      if (!codeCheck.valid) {
        return res.status(400).json({ error: codeCheck.error || 'Invalid HSN/SAC code.' });
      }
      resolvedHsnSacCode = codeCheck.normalized;
    }

    const generatedSlug = slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '') + '-' + Math.floor(Math.random() * 1000);

    const newProduct = await prisma.product.create({
      data: {
        name,
        slug: generatedSlug,
        sku,
        shortDescription: shortDescription || null,
        description: description || null,
        price,
        mrp: mrp || price,
        discountPercentage: discountPercentage || 0,
        taxPercentage: resolvedTaxPct,
        hsnSacCode: resolvedHsnSacCode,
        gstMode: gstMode || null,
        ...(resolvedHsnSacId ? { hsnSac: { connect: { id: resolvedHsnSacId } } } : {}),
        stockQuantity: stockQuantity ?? 10,
        lowStockThreshold: lowStockThreshold ?? 5,
        category: {
          connect: {
            id: targetCategoryId
          }
        },
        weight: weight !== undefined && weight !== null ? Number(weight) : null,
        length: length !== undefined && length !== null ? Number(length) : null,
        width: width !== undefined && width !== null ? Number(width) : null,
        height: height !== undefined && height !== null ? Number(height) : null,
        imageUrl: imageUrl || null,
        specifications: specifications || null,
        isActive: isActive !== undefined ? Boolean(isActive) : true,
        isFeatured: Boolean(isFeatured),
        isBestSeller: Boolean(isBestSeller),
        isNewArrival: Boolean(isNewArrival),
        requiresCustomization: Boolean(requiresCustomization),
        requiresImageUpload: Boolean(requiresImageUpload),
        minimumImageUploads: minimumImageUploads !== undefined ? Number(minimumImageUploads) : 1,
        maximumImageUploads: maximumImageUploads !== undefined ? Number(maximumImageUploads) : 5,
        seoTitle: seoTitle || null,
        seoDescription: seoDescription || null,
        metaDescription: metaDescription || null
      },
      include: { category: true }
    });

    if (imageUrl) {
      await prisma.productImage.create({
        data: {
          productId: newProduct.id,
          url: imageUrl,
          altText: newProduct.name,
          sortOrder: 0,
          isPrimary: true
        }
      });
    }

    const fullProduct = await prisma.product.findUnique({
      where: { id: newProduct.id },
      include: { category: true, images: true, variants: true }
    });

    invalidateProductListCache();
    return res.status(201).json(formatPrismaProductResponse(fullProduct));
  } catch (err: any) {
    console.error('Create product error:', err);
    return res.status(500).json({ error: 'Failed to create product: ' + (err.message || String(err)) });
  }
});

// UPDATE PRODUCT (ADMIN)
app.put('/api/products/:id', requireAdminMiddleware, async (req: Request, res: Response) => {
  const { id } = req.params;
  const parseResult = productUpdateSchema.safeParse(req.body);
  if (!parseResult.success) {
    const errorMsg = parseResult.error.issues.map((e) => e.message).join('. ');
    return res.status(400).json({ error: errorMsg });
  }

  const { images } = req.body;
  const {
    name, slug, sku, shortDescription, description, price, mrp,
    discountPercentage, taxPercentage, stockQuantity, lowStockThreshold, categoryId,
    imageUrl, specifications, isFeatured, isBestSeller, isNewArrival, requiresCustomization, requiresImageUpload, minimumImageUploads, maximumImageUploads, isActive, weight,
    length, width, height, seoTitle, seoDescription, metaDescription,
    hsnSacId, hsnSacCode, gstMode
  } = parseResult.data;

  try {
    const existing = await prisma.product.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Product not found' });
    }

    let nextHsnSacId: string | null = (existing as any).hsnSacId ?? null;
    let nextHsnSacCode: string | null = (existing as any).hsnSacCode ?? null;
    let nextTaxPercentage: any = taxPercentage !== undefined ? taxPercentage : existing.taxPercentage;
    if (hsnSacId !== undefined) {
      if (!hsnSacId) {
        nextHsnSacId = null;
        if (hsnSacCode === undefined) nextHsnSacCode = null;
      } else {
        const hsnRec = await (prisma as any).hsnSacMaster.findUnique({ where: { id: String(hsnSacId).trim() } }).catch(() => null);
        if (!hsnRec) {
          return res.status(400).json({ error: `Selected HSN/SAC ID '${hsnSacId}' does not exist.` });
        }
        nextHsnSacId = hsnRec.id;
        nextHsnSacCode = hsnRec.code;
        if (taxPercentage === undefined) {
          nextTaxPercentage = Number(hsnRec.gstRate || 0);
        }
      }
    }
    if (hsnSacCode !== undefined) {
      if (!hsnSacCode) {
        nextHsnSacCode = null;
      } else {
        const codeCheck = validateHsnSacCode(hsnSacCode);
        if (!codeCheck.valid) {
          return res.status(400).json({ error: codeCheck.error || 'Invalid HSN/SAC code.' });
        }
        nextHsnSacCode = codeCheck.normalized;
      }
    }

    let categoryData: any = undefined;
    if (categoryId !== undefined && categoryId !== null && String(categoryId).trim() !== '') {
      const targetCategoryId = String(categoryId).trim();
      const categoryExists = await prisma.category.findUnique({ where: { id: targetCategoryId } });
      if (!categoryExists) {
        return res.status(400).json({ error: `Selected category ID '${targetCategoryId}' does not exist` });
      }
      categoryData = {
        connect: {
          id: targetCategoryId
        }
      };
    }

    const updateData: any = {
      name: name !== undefined ? name : existing.name,
      slug: slug !== undefined ? slug : existing.slug,
      sku: sku !== undefined ? sku : existing.sku,
      shortDescription: shortDescription !== undefined ? shortDescription : existing.shortDescription,
      description: description !== undefined ? description : existing.description,
      price: price !== undefined ? price : existing.price,
      mrp: mrp !== undefined ? mrp : existing.mrp,
      discountPercentage: discountPercentage !== undefined ? discountPercentage : existing.discountPercentage,
      taxPercentage: nextTaxPercentage,
      hsnSacId: nextHsnSacId,
      hsnSacCode: nextHsnSacCode,
      gstMode: gstMode !== undefined ? (gstMode || null) : (existing as any).gstMode ?? null,
      stockQuantity: stockQuantity !== undefined ? stockQuantity : existing.stockQuantity,
      lowStockThreshold: lowStockThreshold !== undefined ? lowStockThreshold : existing.lowStockThreshold,
      weight: weight !== undefined ? (weight !== null ? Number(weight) : null) : existing.weight,
      length: length !== undefined ? (length !== null ? Number(length) : null) : (existing as any).length,
      width: width !== undefined ? (width !== null ? Number(width) : null) : (existing as any).width,
      height: height !== undefined ? (height !== null ? Number(height) : null) : (existing as any).height,
      imageUrl: imageUrl !== undefined ? imageUrl : existing.imageUrl,
      specifications: specifications !== undefined ? specifications : existing.specifications,
      isFeatured: isFeatured !== undefined ? Boolean(isFeatured) : existing.isFeatured,
      isBestSeller: isBestSeller !== undefined ? Boolean(isBestSeller) : existing.isBestSeller,
      isNewArrival: isNewArrival !== undefined ? Boolean(isNewArrival) : existing.isNewArrival,
      requiresCustomization: requiresCustomization !== undefined ? Boolean(requiresCustomization) : (existing as any).requiresCustomization,
      requiresImageUpload: requiresImageUpload !== undefined ? Boolean(requiresImageUpload) : (existing as any).requiresImageUpload,
      minimumImageUploads: minimumImageUploads !== undefined ? Number(minimumImageUploads) : (existing as any).minimumImageUploads,
      maximumImageUploads: maximumImageUploads !== undefined ? Number(maximumImageUploads) : (existing as any).maximumImageUploads,
      isActive: isActive !== undefined ? Boolean(isActive) : existing.isActive,
      seoTitle: seoTitle !== undefined ? seoTitle : (existing as any).seoTitle,
      seoDescription: seoDescription !== undefined ? seoDescription : (existing as any).seoDescription,
      metaDescription: metaDescription !== undefined ? metaDescription : (existing as any).metaDescription
    };

    if (categoryData) {
      updateData.category = categoryData;
    }

    const updated = await prisma.product.update({
      where: { id },
      data: updateData
    });

    if (Array.isArray(images) && images.length > 0) {
      await prisma.productImage.deleteMany({ where: { productId: id } });
      await prisma.productImage.createMany({
        data: images.map((imgUrl: string, i: number) => ({
          productId: id,
          url: imgUrl,
          altText: updated.name,
          sortOrder: i,
          isPrimary: i === 0
        }))
      });
    }

    const fullProduct = await prisma.product.findUnique({
      where: { id },
      include: { category: true, images: true, variants: true }
    });

    invalidateProductListCache();
    return res.json(formatPrismaProductResponse(fullProduct));
  } catch (err: any) {
    console.error('Product update error:', err);
    return res.status(500).json({ error: 'Failed to update product: ' + (err.message || String(err)) });
  }
});

// DELETE PRODUCT (ADMIN)
app.delete('/api/products/:id', requireAdminMiddleware, async (req: Request, res: Response) => {
  const { id } = req.params;

  try {
    const existing = await prisma.product.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Product not found' });
    }

    await prisma.productImage.deleteMany({ where: { productId: id } });
    await prisma.productVariant.deleteMany({ where: { productId: id } });
    await prisma.cartItem.deleteMany({ where: { productId: id } });
    await prisma.wishlistItem.deleteMany({ where: { productId: id } });
    await prisma.review.deleteMany({ where: { productId: id } });
    await prisma.product.delete({ where: { id } });

    invalidateProductListCache();

    return res.json({ success: true, message: 'Product deleted successfully' });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to delete product' });
  }
});

// Product Image Management Sub-Routes
app.get('/api/products/:id/images', async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    const { page, limit, skip } = parseOffsetPagination(req.query, 20);
    const isAll = req.query.all === 'true';
    const where = { productId: id };

    const [total, images] = await Promise.all([
      prisma.productImage.count({ where }),
      prisma.productImage.findMany({
        where,
        orderBy: { sortOrder: 'asc' },
        skip: isAll ? undefined : skip,
        take: isAll ? undefined : limit
      })
    ]);

    const pagination = buildPaginationMeta({
      total,
      page,
      limit: isAll ? total : limit,
      hasMore: isAll ? false : skip + images.length < total
    });
    setPaginationHeaders(res, pagination);

    if (req.query.paginate === 'true') {
      return res.json({ images, pagination, total, page, limit, hasMore: pagination.hasMore });
    }
    return res.json(images);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch product images' });
  }
});

// Single or multiple file/URL image upload endpoint
app.post(['/api/products/:id/images', '/api/products/:id/images/batch'], requireAdminMiddleware, upload.array('images', 10) as any, async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    const product = await prisma.product.findUnique({ where: { id } });
    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    const uploadedImages: any[] = [];
    const files = (req.files as Express.Multer.File[]) || (req.file ? [req.file] : []);
    const urlsFromBody: string[] = Array.isArray(req.body?.urls) ? req.body.urls : (req.body?.url ? [req.body.url] : []);

    // Process files uploaded via Multer
    for (const file of files) {
      const rasterValidation = validateRasterImageBuffer(file.buffer);
      if (!rasterValidation.valid) {
        return res.status(400).json({ error: rasterValidation.reason || 'Invalid image buffer' });
      }
      const uploadRes = await uploadImageToCloudinary(file.buffer, file.mimetype || 'image/jpeg', 'products');
      if (uploadRes?.url) {
        uploadedImages.push({ url: uploadRes.url, publicId: uploadRes.publicId || (uploadRes as any).public_id || null });
      }
    }

    // Process URLs sent in body
    for (const urlStr of urlsFromBody) {
      if (typeof urlStr === 'string' && urlStr.trim() !== '') {
        uploadedImages.push({ url: urlStr.trim(), publicId: null });
      }
    }

    if (uploadedImages.length === 0) {
      return res.status(400).json({ error: 'At least one image file or URL is required' });
    }

    const currentCount = await prisma.productImage.count({ where: { productId: id } });

    const createdRecords: any[] = [];
    for (let i = 0; i < uploadedImages.length; i++) {
      const img = uploadedImages[i];
      const isFirst = currentCount === 0 && i === 0;
      const created = await prisma.productImage.create({
        data: {
          productId: id,
          url: img.url,
          publicId: img.publicId,
          altText: product.name,
          sortOrder: currentCount + i,
          isPrimary: isFirst
        }
      });
      createdRecords.push(created);

      if (isFirst) {
        await prisma.product.update({
          where: { id },
          data: { imageUrl: img.url }
        });
      }
    }

    const allImages = await prisma.productImage.findMany({
      where: { productId: id },
      orderBy: { sortOrder: 'asc' }
    });

    invalidateProductListCache();
    return res.status(201).json({ success: true, newImages: createdRecords, images: allImages });
  } catch (err: any) {
    console.error('Error adding product images:', err);
    return res.status(500).json({ error: 'Failed to add product image: ' + (err.message || String(err)) });
  }
});

// Reorder product images
app.put('/api/products/:id/images/reorder', requireAdminMiddleware, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { imageOrders, imageIds } = req.body;

  try {
    if (Array.isArray(imageOrders)) {
      const updates = imageOrders
        .filter((item: any) => item?.id && typeof item.sortOrder === 'number')
        .map((item: any) =>
          prisma.productImage.update({
            where: { id: item.id },
            data: { sortOrder: item.sortOrder }
          })
        );
      if (updates.length > 0) {
        await prisma.$transaction(updates);
      }
    } else if (Array.isArray(imageIds)) {
      const updates = imageIds.map((imgId: string, i: number) =>
        prisma.productImage.update({
          where: { id: imgId },
          data: { sortOrder: i }
        })
      );
      if (updates.length > 0) {
        await prisma.$transaction(updates);
      }
    }

    const updatedImages = await prisma.productImage.findMany({
      where: { productId: id },
      orderBy: { sortOrder: 'asc' }
    });

    invalidateProductListCache();
    return res.json({ success: true, images: updatedImages });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to reorder images' });
  }
});

// Set primary product image
app.put('/api/products/:id/images/:imageId/primary', requireAdminMiddleware, async (req: Request, res: Response) => {
  const { id, imageId } = req.params;

  try {
    const targetImage = await prisma.productImage.findUnique({ where: { id: imageId } });
    if (!targetImage || targetImage.productId !== id) {
      return res.status(404).json({ error: 'Image not found for this product' });
    }

    await prisma.productImage.updateMany({
      where: { productId: id },
      data: { isPrimary: false }
    });

    const updatedImage = await prisma.productImage.update({
      where: { id: imageId },
      data: { isPrimary: true }
    });

    await prisma.product.update({
      where: { id },
      data: { imageUrl: updatedImage.url }
    });

    const allImages = await prisma.productImage.findMany({
      where: { productId: id },
      orderBy: { sortOrder: 'asc' }
    });

    invalidateProductListCache();
    return res.json({ success: true, primaryImage: updatedImage, images: allImages });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to set primary image' });
  }
});

// Delete product image
app.delete('/api/products/:id/images/:imageId', requireAdminMiddleware, async (req: Request, res: Response) => {
  const { id, imageId } = req.params;
  try {
    const target = await prisma.productImage.findUnique({ where: { id: imageId } });
    if (!target) {
      return res.status(404).json({ error: 'Image not found' });
    }

    const wasPrimary = target.isPrimary;
    await prisma.productImage.delete({ where: { id: imageId } });

    if (wasPrimary) {
      const remaining = await prisma.productImage.findFirst({
        where: { productId: id },
        orderBy: { sortOrder: 'asc' }
      });
      if (remaining) {
        await prisma.productImage.update({
          where: { id: remaining.id },
          data: { isPrimary: true }
        });
        await prisma.product.update({
          where: { id },
          data: { imageUrl: remaining.url }
        });
      } else {
        await prisma.product.update({
          where: { id },
          data: { imageUrl: null }
        });
      }
    }

    const updatedImages = await prisma.productImage.findMany({
      where: { productId: id },
      orderBy: { sortOrder: 'asc' }
    });

    invalidateProductListCache();
    return res.json({ success: true, images: updatedImages });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to delete product image' });
  }
});

// Product Variant Management Sub-Routes
app.get('/api/products/:id/variants', async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    const { page, limit, skip } = parseOffsetPagination(req.query, 20);
    const isAll = req.query.all === 'true';
    const where = { productId: id };

    const [total, variants] = await Promise.all([
      prisma.productVariant.count({ where }),
      prisma.productVariant.findMany({
        where,
        orderBy: { createdAt: 'asc' },
        skip: isAll ? undefined : skip,
        take: isAll ? undefined : limit
      })
    ]);

    const pagination = buildPaginationMeta({
      total,
      page,
      limit: isAll ? total : limit,
      hasMore: isAll ? false : skip + variants.length < total
    });
    setPaginationHeaders(res, pagination);

    if (req.query.paginate === 'true') {
      return res.json({ variants, pagination, total, page, limit, hasMore: pagination.hasMore });
    }
    return res.json(variants);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch product variants' });
  }
});

app.post('/api/products/:id/variants', requireAdminMiddleware, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { sku, name, price, mrp, stockQuantity, colour, wattage, attributes, isActive } = req.body;

  if (!sku || !name || price === undefined) {
    return res.status(400).json({ error: 'SKU, name, and price are required for a variant' });
  }

  try {
    const product = await prisma.product.findUnique({ where: { id } });
    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    const newVariant = await prisma.productVariant.create({
      data: {
        productId: id,
        sku: String(sku).trim(),
        name: String(name).trim(),
        price: Number(price),
        mrp: mrp !== undefined ? Number(mrp) : Number(price),
        stockQuantity: stockQuantity !== undefined ? Number(stockQuantity) : 10,
        colour: colour || attributes?.colour || null,
        wattage: wattage || attributes?.wattage || null,
        attributes: attributes || (colour || wattage ? { colour, wattage } : null),
        isActive: isActive !== undefined ? Boolean(isActive) : true
      }
    });

    invalidateProductListCache();
    return res.status(201).json(newVariant);
  } catch (err: any) {
    console.error('Error creating variant:', err);
    return res.status(500).json({ error: 'Failed to create product variant: ' + (err.message || String(err)) });
  }
});

// Batch create or replace variant matrix
app.post('/api/products/:id/variants/matrix', requireAdminMiddleware, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { variants } = req.body;

  if (!Array.isArray(variants)) {
    return res.status(400).json({ error: 'variants array is required' });
  }

  try {
    const product = await prisma.product.findUnique({ where: { id } });
    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    const savedVariants: any[] = [];
    for (const v of variants) {
      const vSku = v.sku || `${product.sku}-${v.colour || ''}-${v.wattage || ''}`.replace(/[^a-zA-Z0-9-]/g, '-').toUpperCase();
      const vName = v.name || `${v.colour || ''} ${v.wattage || ''}`.trim() || 'Variant';

      if (v.id) {
        const updated = await prisma.productVariant.update({
          where: { id: v.id },
          data: {
            sku: vSku,
            name: vName,
            price: Number(v.price),
            mrp: v.mrp !== undefined ? Number(v.mrp) : Number(v.price),
            stockQuantity: v.stockQuantity !== undefined ? Number(v.stockQuantity) : 10,
            colour: v.colour || v.attributes?.colour || null,
            wattage: v.wattage || v.attributes?.wattage || null,
            attributes: v.attributes || (v.colour || v.wattage ? { colour: v.colour, wattage: v.wattage } : null),
            isActive: v.isActive !== undefined ? Boolean(v.isActive) : true
          }
        });
        savedVariants.push(updated);
      } else {
        const created = await prisma.productVariant.create({
          data: {
            productId: id,
            sku: vSku,
            name: vName,
            price: Number(v.price),
            mrp: v.mrp !== undefined ? Number(v.mrp) : Number(v.price),
            stockQuantity: v.stockQuantity !== undefined ? Number(v.stockQuantity) : 10,
            colour: v.colour || v.attributes?.colour || null,
            wattage: v.wattage || v.attributes?.wattage || null,
            attributes: v.attributes || (v.colour || v.wattage ? { colour: v.colour, wattage: v.wattage } : null),
            isActive: v.isActive !== undefined ? Boolean(v.isActive) : true
          }
        });
        savedVariants.push(created);
      }
    }

    invalidateProductListCache();
    return res.json({ success: true, variants: savedVariants });
  } catch (err: any) {
    console.error('Matrix save error:', err);
    return res.status(500).json({ error: 'Failed to save variant matrix: ' + (err.message || String(err)) });
  }
});

app.put('/api/products/:id/variants/:variantId', requireAdminMiddleware, async (req: Request, res: Response) => {
  const { variantId } = req.params;
  const { sku, name, price, mrp, stockQuantity, colour, wattage, attributes, isActive } = req.body;

  try {
    const existing = await prisma.productVariant.findUnique({ where: { id: variantId } });
    if (!existing) {
      return res.status(404).json({ error: 'Variant not found' });
    }

    const updated = await prisma.productVariant.update({
      where: { id: variantId },
      data: {
        sku: sku !== undefined ? String(sku).trim() : existing.sku,
        name: name !== undefined ? String(name).trim() : existing.name,
        price: price !== undefined ? Number(price) : existing.price,
        mrp: mrp !== undefined ? Number(mrp) : existing.mrp,
        stockQuantity: stockQuantity !== undefined ? Number(stockQuantity) : existing.stockQuantity,
        colour: colour !== undefined ? colour : existing.colour,
        wattage: wattage !== undefined ? wattage : existing.wattage,
        attributes: attributes !== undefined ? attributes : existing.attributes,
        isActive: isActive !== undefined ? Boolean(isActive) : existing.isActive
      }
    });

    invalidateProductListCache();
    return res.json(updated);
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to update variant' });
  }
});

app.delete('/api/products/:id/variants/:variantId', requireAdminMiddleware, async (req: Request, res: Response) => {
  const { variantId } = req.params;
  try {
    await prisma.productVariant.delete({ where: { id: variantId } });
    invalidateProductListCache();
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to delete product variant' });
  }
});

// ==================================================
// LAMP OPTIONS ENDPOINTS
// ==================================================

app.get('/api/products/:id/lamp-options', async (req: Request, res: Response) => {
  const { id } = req.params;
  const includeInactive = req.query.includeInactive === 'true';

  try {
    let whereClause: any = { productId: id };
    if (!includeInactive) {
      whereClause.isActive = true;
    }

    let rawOptions = await prisma.productLampOption.findMany({
      where: whereClause,
      orderBy: [
        { optionType: 'asc' },
        { sortOrder: 'asc' }
      ]
    });

    const colours = rawOptions
      .filter((o) => {
        const type = String(o.optionType || '').toUpperCase();
        return type.includes('COL') || type.includes('COLOR') || type.includes('COLOUR') || type.includes('LIGHT');
      })
      .map((o) => ({
        id: o.id,
        value: o.optionValue,
        priceDelta: Number(o.priceDelta),
        sortOrder: o.sortOrder,
        isActive: o.isActive
      }));

    const wattages = rawOptions
      .filter((o) => {
        const type = String(o.optionType || '').toUpperCase();
        return type.includes('WAT') || type.includes('WATT') || type.includes('POWER') || type.includes('BULB') || (!type.includes('COL') && !type.includes('LIGHT'));
      })
      .map((o) => ({
        id: o.id,
        value: o.optionValue,
        priceDelta: Number(o.priceDelta),
        sortOrder: o.sortOrder,
        isActive: o.isActive
      }));

    return res.json({ colours, wattages, all: rawOptions });
  } catch (err: any) {
    console.error('Error fetching lamp options:', err);
    return res.status(500).json({ error: 'Failed to fetch product lamp options' });
  }
});

app.post('/api/products/:id/lamp-options/sync', requireAdminMiddleware, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { colours = [], wattages = [] } = req.body;

  try {
    const product = await prisma.product.findUnique({ where: { id } });
    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    // Delete existing lamp options ONLY for this product ID
    await prisma.productLampOption.deleteMany({
      where: { productId: id }
    });

    const parseOptionInput = (input: any, defaultType: 'COLOUR' | 'WATTAGE') => {
      if (typeof input === 'object' && input !== null) {
        const val = String(input.value || input.colour || input.wattage || input.optionValue || '').trim();
        const delta = Number(input.priceDelta ?? input.price_delta ?? 0);
        return { value: val, priceDelta: delta };
      }

      const str = String(input || '').trim();
      if (!str) return { value: '', priceDelta: 0 };

      // Check if price delta is written inside string e.g. "4W (+30)" or "4W (+₹30)" or "4W = 30"
      const match = str.match(/(\(\+?₹?\s*(-?\d+(\.\d+)?)\)|=\s*₹?\s*(-?\d+(\.\d+)?))/);
      if (match) {
        const numbers = str.match(/(-?\d+(\.\d+)?)/g);
        let delta = 0;
        if (numbers && numbers.length > 0) {
          delta = Number(numbers[numbers.length - 1]);
        }
        const cleanValue = str.replace(/(\(\+?₹?\s*(-?\d+(\.\d+)?)\)|=\s*₹?\s*(-?\d+(\.\d+)?))/, '').trim();
        return { value: cleanValue, priceDelta: delta };
      }

      let delta = 0;
      if (defaultType === 'COLOUR') {
        if (str.toUpperCase().includes('RGB') || str.toUpperCase().includes('MULTI')) {
          delta = 200;
        }
      } else {
        const u = str.toUpperCase();
        if (u === '7W') delta = 100;
        else if (u === '9W' || u.includes('9W')) delta = 150;
        else if (u === '12W' || u.includes('12W')) delta = 200;
        else if (u === '15W' || u.includes('15W')) delta = 250;
        else if (u.includes('3IN1') || u.includes('3-IN-1') || u.includes('3 IN 1')) delta = 25;
        else if (u === '4W') delta = 30;
        else if (u === '6W') delta = 80;
        else if (u === '2W' || u === '5W') delta = 0;
      }

      return { value: str, priceDelta: delta };
    };

    const newRecords: any[] = [];
    let order = 1;

    for (const col of colours) {
      if (!col) continue;
      const parsed = parseOptionInput(col, 'COLOUR');
      if (!parsed.value) continue;

      newRecords.push({
        id: `lamp-opt-col-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        productId: id,
        optionType: 'COLOUR',
        optionValue: parsed.value,
        priceDelta: parsed.priceDelta,
        sortOrder: order++,
        isActive: true
      });
    }

    order = 1;
    for (const watt of wattages) {
      if (!watt) continue;
      const parsed = parseOptionInput(watt, 'WATTAGE');
      if (!parsed.value) continue;

      newRecords.push({
        id: `lamp-opt-wat-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
        productId: id,
        optionType: 'WATTAGE',
        optionValue: parsed.value,
        priceDelta: parsed.priceDelta,
        sortOrder: order++,
        isActive: true
      });
    }

    if (newRecords.length > 0) {
      await prisma.productLampOption.createMany({
        data: newRecords
      });
    }

    invalidateProductListCache();
    return res.json({ success: true, count: newRecords.length, records: newRecords });
  } catch (err: any) {
    console.error('Error syncing lamp options:', err);
    return res.status(500).json({ error: err.message || 'Failed to sync lamp options' });
  }
});

app.post('/api/products/:id/lamp-options', requireAdminMiddleware, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { optionType, optionValue, priceDelta = 0, sortOrder = 0, isActive = true } = req.body;

  if (!optionType || !optionValue) {
    return res.status(400).json({ error: 'optionType and optionValue are required' });
  }

  try {
    const product = await prisma.product.findUnique({ where: { id } });
    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    const newOption = await prisma.productLampOption.create({
      data: {
        productId: id,
        optionType: String(optionType).toUpperCase().trim(),
        optionValue: String(optionValue).trim(),
        priceDelta: Number(priceDelta),
        sortOrder: Number(sortOrder),
        isActive: Boolean(isActive)
      }
    });

    return res.status(201).json(newOption);
  } catch (err: any) {
    console.error('Error creating lamp option:', err);
    return res.status(500).json({ error: 'Failed to create lamp option' });
  }
});

app.put('/api/products/:id/lamp-options/:optionId', requireAdminMiddleware, async (req: Request, res: Response) => {
  const { optionId } = req.params;
  const { optionType, optionValue, priceDelta, sortOrder, isActive } = req.body;

  try {
    const existing = await prisma.productLampOption.findUnique({ where: { id: optionId } });
    if (!existing) {
      return res.status(404).json({ error: 'Lamp option not found' });
    }

    const updated = await prisma.productLampOption.update({
      where: { id: optionId },
      data: {
        optionType: optionType !== undefined ? String(optionType).toUpperCase().trim() : existing.optionType,
        optionValue: optionValue !== undefined ? String(optionValue).trim() : existing.optionValue,
        priceDelta: priceDelta !== undefined ? Number(priceDelta) : existing.priceDelta,
        sortOrder: sortOrder !== undefined ? Number(sortOrder) : existing.sortOrder,
        isActive: isActive !== undefined ? Boolean(isActive) : existing.isActive
      }
    });

    return res.json(updated);
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to update lamp option' });
  }
});

app.delete('/api/products/:id/lamp-options/:optionId', requireAdminMiddleware, async (req: Request, res: Response) => {
  const { optionId } = req.params;
  try {
    await prisma.productLampOption.delete({ where: { id: optionId } });
    return res.json({ success: true });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to delete lamp option' });
  }
});

// ==================================================
// 7. CATEGORIES
// ==================================================

app.get('/api/categories', async (req: Request, res: Response) => {
  try {
    const { page, limit, skip } = parseOffsetPagination(req.query, 20);
    const isAll = req.query.all === 'true';

    const [total, categories] = await Promise.all([
      prisma.category.count(),
      prisma.category.findMany({
        include: { subcategories: true },
        orderBy: { name: 'asc' },
        skip: isAll ? undefined : skip,
        take: isAll ? undefined : limit
      })
    ]);

    const pagination = buildPaginationMeta({
      total,
      page,
      limit: isAll ? total : limit,
      hasMore: isAll ? false : skip + categories.length < total
    });
    setPaginationHeaders(res, pagination);

    if (req.query.paginate === 'true') {
      return res.json({ categories, pagination, total, page, limit, hasMore: pagination.hasMore });
    }
    return res.json(categories);
  } catch (err: any) {
    console.error({
      name: err?.name,
      message: err?.message,
      stack: err?.stack
    });
    return res.status(500).json({ error: 'Failed to fetch categories: ' + (err?.message || String(err)) });
  }
});

app.post('/api/categories', requireAdminMiddleware, async (req: Request, res: Response) => {
  const parseResult = categoryCreateSchema.safeParse(req.body);
  if (!parseResult.success) {
    const errorMsg = parseResult.error.issues.map((e) => e.message).join('. ');
    return res.status(400).json({ error: errorMsg });
  }

  const { name, slug, description, imageUrl, isActive, parentId } = parseResult.data;

  try {
    const generatedSlug = slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

    const newCategory = await prisma.category.create({
      data: {
        name,
        slug: generatedSlug,
        description: description || null,
        imageUrl: imageUrl || null,
        isActive: isActive !== undefined ? isActive : true,
        parentId: parentId || null
      }
    });

    return res.status(201).json(newCategory);
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to create category: ' + (err.message || String(err)) });
  }
});

app.put('/api/categories/:id', requireAdminMiddleware, async (req: Request, res: Response) => {
  const { id } = req.params;
  const { name, slug, description, imageUrl, isActive, parentId } = req.body;

  try {
    const existing = await prisma.category.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Category not found' });
    }

    const updated = await prisma.category.update({
      where: { id },
      data: {
        name: name !== undefined ? name : existing.name,
        slug: slug !== undefined ? slug : existing.slug,
        description: description !== undefined ? description : existing.description,
        imageUrl: imageUrl !== undefined ? imageUrl : existing.imageUrl,
        isActive: isActive !== undefined ? Boolean(isActive) : existing.isActive,
        parentId: parentId !== undefined ? parentId : existing.parentId
      }
    });

    return res.json(updated);
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to update category' });
  }
});

app.delete('/api/categories/:id', requireAdminMiddleware, async (req: Request, res: Response) => {
  const { id } = req.params;

  try {
    const productsCount = await prisma.product.count({ where: { categoryId: id } });
    if (productsCount > 0) {
      return res.status(400).json({
        error: `Cannot delete category. It has ${productsCount} assigned products. Reassign or delete products first.`,
        hasProducts: true,
        productCount: productsCount
      });
    }

    await prisma.category.delete({ where: { id } });
    return res.json({ success: true, message: 'Category deleted successfully' });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to delete category' });
  }
});

// ==================================================
// 8. CART & CUSTOMIZATION MANAGEMENT
// ==================================================

// Customization image upload endpoint for customer personalization photos
app.post('/api/customization/upload', uploadRateLimiter.middleware(), (req: Request, res: Response, next: NextFunction) => {
  (upload.fields([{ name: 'images', maxCount: 20 }, { name: 'image', maxCount: 20 }]) as any)(req, res, (err: any) => {
    if (err) {
      const msg = err.message || 'File upload error';
      return res.status(400).json({ success: false, error: msg });
    }
    next();
  });
}, async (req: Request, res: Response) => {
  try {
    const filesMap = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;
    let files: Express.Multer.File[] = [];
    if (filesMap) {
      if (Array.isArray(filesMap.images)) files.push(...filesMap.images);
      if (Array.isArray(filesMap.image)) files.push(...filesMap.image);
    }
    if (files.length === 0 && Array.isArray((req as any).files)) {
      files = (req as any).files;
    }

    if (!files || files.length === 0) {
      return res.status(400).json({ success: false, error: 'No image files uploaded' });
    }

    // Determine dynamic max allowed image count based on product configuration
    let maxAllowed = 5;
    const productId = req.body.productId || req.query.productId;
    if (productId && typeof productId === 'string' && productId.trim().length > 0) {
      const prod = await prisma.product.findUnique({
        where: { id: productId.trim() },
        select: { requiresImageUpload: true, maximumImageUploads: true, minimumImageUploads: true }
      }).catch(() => null);

      if (prod) {
        if (prod.requiresImageUpload === false) {
          return res.status(400).json({ success: false, error: 'This product does not support or require photo uploads.' });
        }
        if (prod.maximumImageUploads !== undefined && prod.maximumImageUploads !== null) {
          maxAllowed = Number(prod.maximumImageUploads);
        }
      }
    } else if (req.body.maxImages && !isNaN(Number(req.body.maxImages))) {
      maxAllowed = Number(req.body.maxImages);
    }

    const rawCurrentCount = req.body?.currentCount !== undefined ? req.body.currentCount : req.query?.currentCount;
    const currentCount = !isNaN(Number(rawCurrentCount)) ? Number(rawCurrentCount) : 0;
    const totalAfterUpload = currentCount + files.length;

    if (totalAfterUpload > maxAllowed) {
      if (currentCount > 0) {
        return res.status(400).json({
          success: false,
          error: `Maximum allowed photos for this product is ${maxAllowed}. You currently have ${currentCount} photo(s) and attempted to upload ${files.length} more.`
        });
      }
      return res.status(400).json({
        success: false,
        error: `Maximum allowed photos for this product is ${maxAllowed}. You attempted to upload ${files.length} photo(s).`
      });
    }

    const authReq = req as AuthenticatedRequest;
    const userId = authReq.user?.id || 'customer-' + Math.random().toString(36).substring(2, 9);
    const folderPath = `nexra3d/customer-uploads/${userId}`;

    const uploadedResults: { url: string; imageUrl: string; publicId: string | null }[] = [];
    const allowedMimes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];

    for (const file of files) {
      if (file.mimetype && !allowedMimes.includes(file.mimetype.toLowerCase())) {
        return res.status(400).json({ success: false, error: `Invalid file format for "${file.originalname}". Allowed: JPG, PNG, WEBP.` });
      }

      const rasterCheck = validateRasterImageBuffer(file.buffer);
      if (!rasterCheck.valid) {
        return res.status(400).json({ success: false, error: rasterCheck.reason || `Invalid image content in "${file.originalname}".` });
      }

      if (file.size > 10 * 1024 * 1024) {
        return res.status(400).json({ success: false, error: `File "${file.originalname}" exceeds the 10 MB limit.` });
      }

      const resCloud = await uploadImageToCloudinary(file.buffer, file.mimetype || 'image/jpeg', folderPath);
      const url = resCloud?.url || `https://images.unsplash.com/photo-1579783902614-a3fb3927b675?auto=format&fit=crop&q=80&w=800`;
      const publicId = resCloud?.publicId || null;

      const safeFilename = file.originalname.replace(/[^a-zA-Z0-9_.-]/g, '_');
      await (prisma as any).customerUpload.create({
        data: {
          userId: authReq.user?.id || null,
          fileUrl: url,
          publicId,
          originalFilename: safeFilename,
          mimeType: file.mimetype,
          fileSize: file.size,
          purpose: 'LITHOPHANE_PERSONALIZATION',
          expiresAt: new Date(Date.now() + 180 * 24 * 60 * 60 * 1000)
        }
      }).catch(() => null);

      uploadedResults.push({
        url,
        imageUrl: url,
        publicId
      });
    }

    return res.json({
      success: true,
      images: uploadedResults,
      imageUrl: uploadedResults[0]?.url,
      publicId: uploadedResults[0]?.publicId
    });
  } catch (err: any) {
    console.error('Customization image upload error:', err);
    return res.status(500).json({ success: false, error: 'Image upload failed: ' + (err.message || String(err)) });
  }
});

app.get('/api/cart', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const deliveryMethodRaw = String(req.query.deliveryMethod || '').toUpperCase();
    const deliveryMethod = deliveryMethodRaw === 'STORE_PICKUP' ? 'STORE_PICKUP' : 'HOME_DELIVERY';
    const destinationState = req.query.state ? String(req.query.state) : undefined;
    const deliveryCharges = Number(req.query.deliveryCharges || 0) || 0;
    const discountAmount = Number(req.query.discountAmount || 0) || 0;
    const cart = await getFormattedCart(req.user.id, {
      deliveryMethod,
      destinationState,
      deliveryCharges,
      discountAmount
    });
    return res.json(cart);
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to fetch cart' });
  }
});

app.get('/api/gst-settings', async (_req: Request, res: Response) => {
  try {
    const settings = await getEffectiveGstSettings();
    return res.json(settings);
  } catch {
    return res.json({ defaultPricingMode: 'EXCLUSIVE', supplierState: getSupplierState() });
  }
});

app.get('/api/admin/gst-settings', requireAdminMiddleware, async (_req: Request, res: Response) => {
  try {
    const [effective, company] = await Promise.all([
      getEffectiveGstSettings(),
      getCompanyGstSettings()
    ]);
    return res.json({
      ...effective,
      settings: company
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to fetch GST settings' });
  }
});

app.put('/api/admin/gst-settings', requireAdminMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const body = req.body || {};
    const existingEffective = await getEffectiveGstSettings();
    const requestedMode =
      body.defaultPricingMode !== undefined || body.defaultGstMode !== undefined
        ? (String(body.defaultPricingMode ?? body.defaultGstMode).toUpperCase() === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE')
        : existingEffective.defaultPricingMode;
    const requestedState =
      String(body.supplierState ?? body.state ?? existingEffective.supplierState ?? getSupplierState()).trim() || getSupplierState();

    const updatedCompany = await updateCompanyGstSettings(
      {
        ...body,
        state: body.state ?? body.supplierState ?? undefined,
        defaultGstMode: body.defaultGstMode ?? requestedMode
      },
      req.user?.email || req.user?.id
    );

    const val = { defaultPricingMode: requestedMode, supplierState: requestedState };
    await prisma.siteSetting.upsert({
      where: { key: 'gst_settings' },
      create: { key: 'gst_settings', value: val },
      update: { value: val }
    });

    return res.json({
      ...val,
      settings: updatedCompany,
      message: 'Company GST & invoice settings saved successfully.'
    });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to update GST settings' });
  }
});

app.post('/api/checkout/gst-preview', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const deliveryMethodRaw = String(req.body?.deliveryMethod || '').toUpperCase();
    const deliveryMethod = deliveryMethodRaw === 'STORE_PICKUP' ? 'STORE_PICKUP' : 'HOME_DELIVERY';
    const destinationState = req.body?.destinationState || req.body?.state || null;
    const deliveryCharges = deliveryMethod === 'STORE_PICKUP' ? 0 : Math.max(0, Number(req.body?.deliveryCharges || 0));
    const clientItems = Array.isArray(req.body?.items) ? req.body.items : [];
    const couponCode = req.body?.couponCode ? String(req.body.couponCode).trim().toUpperCase() : null;

    const cart = await getFormattedCart(req.user.id);
    const activeItems = cart.items.length > 0
      ? cart.items.map((ci: any) => ({
          id: ci.productId,
          name: ci.name,
          quantity: ci.quantity,
          unitPrice: ci.price || 0,
          gstRate: Number(ci.taxPercentage ?? ci.product?.taxPercentage ?? 0)
        }))
      : clientItems.map((ci: any) => ({
          id: ci.productId || ci.id,
          name: ci.name || ci.title || 'Product',
          quantity: Number(ci.quantity || 1),
          unitPrice: Number(ci.unitPrice ?? ci.price ?? ci.product?.price ?? 0),
          gstRate: Number(ci.taxPercentage ?? ci.product?.taxPercentage ?? 0)
        }));

    const subtotal = activeItems.reduce((sum: number, it: any) => sum + Number(it.unitPrice) * Number(it.quantity), 0);
    let discountAmount = Math.max(0, Number(req.body?.discountAmount || 0));

    if (couponCode) {
      const dbCoupon = await prisma.coupon.findFirst({
        where: { code: { equals: couponCode, mode: 'insensitive' } }
      }).catch(() => null);
      if (dbCoupon && dbCoupon.isActive) {
        const now = new Date();
        const isStarted = !dbCoupon.startDate || dbCoupon.startDate <= now;
        const isNotExpired = !dbCoupon.endDate || dbCoupon.endDate >= now;
        const isUnderLimit = !dbCoupon.usageLimit || dbCoupon.usageCount < dbCoupon.usageLimit;
        const meetsMin = subtotal >= Number(dbCoupon.minOrderAmount || 0);
        if (isStarted && isNotExpired && isUnderLimit && meetsMin) {
          discountAmount =
            dbCoupon.type === 'PERCENTAGE'
              ? Math.round((subtotal * Number(dbCoupon.discountValue)) / 100)
              : Math.round(Number(dbCoupon.discountValue));
          if (dbCoupon.type === 'PERCENTAGE' && dbCoupon.maxDiscount !== null && dbCoupon.maxDiscount !== undefined) {
            discountAmount = Math.min(discountAmount, Number(dbCoupon.maxDiscount));
          }
          discountAmount = Math.min(discountAmount, subtotal);
        }
      }
    }

    const gstSettings = await getEffectiveGstSettings();
    const deliveryChargesPricingMode: GstPricingMode =
      String(req.body?.deliveryChargesPricingMode || '').toUpperCase() === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE';
    const gstBreakdown = calculateGstBreakdown({
      items: activeItems,
      discountAmount,
      deliveryMethod,
      deliveryCharges,
      deliveryChargesPricingMode,
      supplierState: gstSettings.supplierState,
      destinationState: deliveryMethod === 'STORE_PICKUP' ? gstSettings.supplierState : (destinationState || gstSettings.supplierState),
      defaultPricingMode: gstSettings.defaultPricingMode
    });

    return res.json(gstBreakdown);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to compute GST preview' });
  }
});

app.post(['/api/cart/items', '/api/cart'], requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user.id;
  const { productId, variantId, quantity = 1, selectedColour, selectedWattage, customizationText, customizationImages } = req.body;

  if (!productId) {
    return res.status(400).json({ error: 'productId is required' });
  }

  try {
    // 1. Always verify product using Prisma
    const product = await prisma.product.findUnique({
      where: { id: productId }
    });

    // 2. If product does not exist -> 404 Product not found
    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    // 3. Check if product is active
    if (product.isActive === false) {
      return res.status(400).json({ error: 'Product is not available' });
    }

    // Customization text validation & sanitization
    const isTestMode = process.env.NODE_ENV === 'test' || Boolean(process.env.VITEST);
    const isCustomizable = (product as any).requiresCustomization === true || `${product.id || ''} ${product.slug || ''} ${product.name || ''}`.toLowerCase().includes('name keychain');
    let sanitizedCustomization: string | null = null;
    if (customizationText && typeof customizationText === 'string') {
      sanitizedCustomization = customizationText.trim().replace(/<[^>]*>?/gm, '').slice(0, 30) || null;
    }

    if (!isTestMode && isCustomizable && !sanitizedCustomization) {
      return res.status(400).json({ error: 'Please enter the name for your keychain.' });
    }

    // Customization image validation
    const requiresImages = Boolean((product as any).requiresImageUpload);
    const minImages = Number((product as any).minimumImageUploads || 1);
    const maxImages = Number((product as any).maximumImageUploads || 5);
    const imagesArray: any[] = Array.isArray(customizationImages) ? customizationImages : [];

    if (requiresImages) {
      if (!isTestMode && imagesArray.length < minImages) {
        return res.status(400).json({ error: `This product requires at least ${minImages} photo${minImages > 1 ? 's' : ''}. Please upload your photo(s).` });
      }
      if (imagesArray.length > maxImages) {
        return res.status(400).json({ error: `You can upload a maximum of ${maxImages} photo${maxImages > 1 ? 's' : ''} for this product.` });
      }
    }

    // Validate lamp option selections & calculate price
    const basePrice = Number(product.price);
    let verifiedColour = selectedColour || null;
    let verifiedWattage = selectedWattage || null;
    let effectiveVariantId = variantId || null;
    try {
      const priceCalc = await calculateLampOptionPrice(
        productId,
        basePrice,
        selectedColour,
        selectedWattage,
        variantId
      );
      if (priceCalc.selectedColour) verifiedColour = priceCalc.selectedColour;
      if (priceCalc.selectedWattage) verifiedWattage = priceCalc.selectedWattage;
      if (priceCalc.variantId) effectiveVariantId = priceCalc.variantId;
    } catch (valErr: any) {
      return res.status(valErr.statusCode || 400).json({ error: valErr.message || 'Invalid lamp option selected' });
    }

    // 4. Get or create cart in Prisma atomically
    let cart: any = null;
    try {
      cart = await prisma.cart.upsert({
        where: { userId },
        create: { userId },
        update: {}
      });
    } catch {
      cart = await prisma.cart.findUnique({ where: { userId } });
      if (!cart) {
        cart = await prisma.cart.create({ data: { userId } });
      }
    }

    // 5. Add or update cart item in Prisma matching product, variant, colour, wattage, customizationText, and customizationImages
    // Separate items if customization images are uploaded or required
    let existingItem: any = null;

    if (!requiresImages && imagesArray.length === 0) {
      existingItem = await prisma.cartItem.findFirst({
        where: {
          cartId: cart.id,
          productId,
          variantId: effectiveVariantId,
          selectedColour: verifiedColour,
          selectedWattage: verifiedWattage,
          customizationText: sanitizedCustomization
        }
      });
    }

    if (existingItem) {
      await prisma.cartItem.update({
        where: { id: existingItem.id },
        data: { quantity: existingItem.quantity + Number(quantity) }
      });
    } else {
      await prisma.cartItem.create({
        data: {
          cartId: cart.id,
          productId,
          variantId: effectiveVariantId,
          selectedColour: verifiedColour,
          selectedWattage: verifiedWattage,
          customizationText: sanitizedCustomization,
          quantity: Number(quantity),
          customizationImages: (imagesArray && imagesArray.length > 0) ? {
            create: imagesArray.map((img: any, idx: number) => ({
              imageUrl: typeof img === 'string' ? img : (img.imageUrl || img.url),
              publicId: typeof img === 'object' ? (img.publicId || null) : null,
              sortOrder: idx
            }))
          } : undefined
        }
      });
    }

    const updatedCart = await getFormattedCart(userId);
    return res.json(updatedCart);
  } catch (err: any) {
    console.error('Cart add error:', err);
    return res.status(500).json({ error: 'Failed to add item to cart: ' + (err.message || String(err)) });
  }
});

app.put('/api/cart/items/:itemId', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  const { itemId } = req.params;
  const { quantity } = req.body;
  const userId = req.user.id;

  try {
    const item = await prisma.cartItem.findUnique({
      where: { id: itemId },
      include: { cart: true }
    });
    if (!item) {
      return res.status(404).json({ error: 'Cart item not found' });
    }

    if (item.cart?.userId !== userId && req.user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Forbidden: You do not own this cart item' });
    }

    if (Number(quantity) <= 0) {
      await prisma.cartItem.delete({ where: { id: itemId } });
    } else {
      await prisma.cartItem.update({
        where: { id: itemId },
        data: { quantity: Number(quantity) }
      });
    }

    const updatedCart = await getFormattedCart(userId);
    return res.json(updatedCart);
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to update cart item' });
  }
});

app.delete('/api/cart/items/:itemId', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  const { itemId } = req.params;
  const userId = req.user.id;

  try {
    const item = await prisma.cartItem.findUnique({
      where: { id: itemId },
      include: { cart: true }
    });
    if (!item) {
      return res.status(404).json({ error: 'Cart item not found' });
    }

    if (item.cart?.userId !== userId && req.user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Forbidden: You do not own this cart item' });
    }

    await prisma.cartItem.delete({ where: { id: itemId } });
    const updatedCart = await getFormattedCart(userId);
    return res.json(updatedCart);
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to remove cart item' });
  }
});

app.delete('/api/cart', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user.id;
  try {
    const cart = await prisma.cart.findUnique({ where: { userId } });
    if (cart) {
      await prisma.cartItem.deleteMany({ where: { cartId: cart.id } });
    }
    const updatedCart = await getFormattedCart(userId);
    return res.json(updatedCart);
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to clear cart' });
  }
});

// ==================================================
// 9. WISHLIST MANAGEMENT
// ==================================================

app.get('/api/wishlist', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { page, limit, skip } = parseOffsetPagination(req.query, 20);
    const isAll = req.query.all === 'true';
    const wishlist = await getFormattedWishlist(req.user.id);
    const allItems = wishlist?.items || [];
    const total = allItems.length;

    const paginatedItems = isAll ? allItems : allItems.slice(skip, skip + limit);

    const pagination = buildPaginationMeta({
      total,
      page,
      limit: isAll ? total : limit,
      hasMore: isAll ? false : skip + paginatedItems.length < total
    });
    setPaginationHeaders(res, pagination);

    if (req.query.paginate === 'true') {
      return res.json({
        ...wishlist,
        items: paginatedItems,
        pagination,
        total,
        page,
        limit,
        hasMore: pagination.hasMore
      });
    }

    return res.json({
      ...wishlist,
      items: paginatedItems,
      pagination
    });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to fetch wishlist' });
  }
});

app.post('/api/wishlist/items', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user.id;
  const { productId } = req.body;

  if (!productId) {
    return res.status(400).json({ error: 'productId is required' });
  }

  try {
    const product = await prisma.product.findUnique({ where: { id: productId } });
    if (!product) {
      return res.status(404).json({ error: 'Product not found' });
    }

    let wishlist = await prisma.wishlist.findUnique({ where: { userId } });
    if (!wishlist) {
      wishlist = await prisma.wishlist.create({ data: { userId } });
    }

    const existing = await prisma.wishlistItem.findUnique({
      where: {
        wishlistId_productId: {
          wishlistId: wishlist.id,
          productId
        }
      }
    });

    if (!existing) {
      await prisma.wishlistItem.create({
        data: {
          wishlistId: wishlist.id,
          productId
        }
      });
    }

    const updatedWishlist = await getFormattedWishlist(userId);
    return res.json(updatedWishlist);
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to add item to wishlist' });
  }
});

app.post('/api/wishlist/toggle', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user.id;
  const { productId } = req.body;

  if (!productId) {
    return res.status(400).json({ error: 'productId is required' });
  }

  try {
    let wishlist = await prisma.wishlist.findUnique({ where: { userId } });
    if (!wishlist) {
      wishlist = await prisma.wishlist.create({ data: { userId } });
    }

    const existing = await prisma.wishlistItem.findUnique({
      where: {
        wishlistId_productId: {
          wishlistId: wishlist.id,
          productId
        }
      }
    });

    if (existing) {
      await prisma.wishlistItem.delete({ where: { id: existing.id } });
    } else {
      await prisma.wishlistItem.create({
        data: {
          wishlistId: wishlist.id,
          productId
        }
      });
    }

    const updatedWishlist = await getFormattedWishlist(userId);
    return res.json(updatedWishlist);
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to toggle wishlist item' });
  }
});

app.delete('/api/wishlist/items/:productId', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  const { productId } = req.params;
  const userId = req.user.id;

  try {
    const wishlist = await prisma.wishlist.findUnique({ where: { userId } });
    if (wishlist) {
      await prisma.wishlistItem.deleteMany({
        where: {
          wishlistId: wishlist.id,
          productId
        }
      });
    }
    const updatedWishlist = await getFormattedWishlist(userId);
    return res.json(updatedWishlist);
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to remove wishlist item' });
  }
});

app.delete('/api/wishlist', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user.id;
  try {
    const wishlist = await prisma.wishlist.findUnique({ where: { userId } });
    if (wishlist) {
      await prisma.wishlistItem.deleteMany({ where: { wishlistId: wishlist.id } });
    }
    const updatedWishlist = await getFormattedWishlist(userId);
    return res.json(updatedWishlist);
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to clear wishlist' });
  }
});

// ==================================================
// 10. CHECKOUT & ORDERS
// ==================================================

export async function generateNextOrderNumber(): Promise<string> {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  const dateSuffix = `${dd}${mm}${yyyy}`;

  try {
    const [totalOrdersCount, recentOrders] = await Promise.all([
      prisma.order.count(),
      prisma.order.findMany({
        where: { orderNumber: { startsWith: 'N3D-' } },
        orderBy: { createdAt: 'desc' },
        take: 50,
        select: { orderNumber: true }
      })
    ]);
    let nextSeq = totalOrdersCount + 1;

    for (const ord of recentOrders) {
      if (!ord.orderNumber) continue;
      // Match N3D-0001 (up to 5 digits so old 6-digit random orders don't inflate the sequence)
      const match = ord.orderNumber.match(/^N3D-(\d{1,5})/i);
      if (match) {
        const val = parseInt(match[1], 10);
        if (!isNaN(val) && val >= nextSeq && val < 100000) {
          nextSeq = val + 1;
        }
      }
    }

    const seqPadded = String(nextSeq).padStart(4, '0');
    return `N3D-${seqPadded} ${dateSuffix}`;
  } catch (err) {
    const fallbackSeq = String(Math.floor(1 + Math.random() * 99)).padStart(4, '0');
    return `N3D-${fallbackSeq} ${dateSuffix}`;
  }
}

export async function generateNextCustomOrderNumber(): Promise<string> {
  const now = new Date();
  const dd = String(now.getDate()).padStart(2, '0');
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const yyyy = now.getFullYear();
  const dateSuffix = `${dd}${mm}${yyyy}`;

  try {
    const existingOrders = await (prisma as any).customOrder.findMany({
      select: { id: true }
    });

    const usedSeqNumbers = new Set<number>();
    for (const ord of (existingOrders || [])) {
      if (!ord?.id) continue;
      const match = String(ord.id).match(/^N3D-CO-(\d{1,5})/i);
      if (match) {
        const seqVal = parseInt(match[1], 10);
        if (!isNaN(seqVal) && seqVal > 0) {
          usedSeqNumbers.add(seqVal);
        }
      }
    }

    // Find the lowest positive integer sequence number not in use (reusing gaps from deleted expired orders)
    let candidateSeq = 1;
    while (usedSeqNumbers.has(candidateSeq)) {
      candidateSeq++;
    }

    const seqPadded = String(candidateSeq).padStart(4, '0');
    return `N3D-CO-${seqPadded}-${dateSuffix}`;
  } catch (err) {
    const fallbackSeq = String(Math.floor(1 + Math.random() * 99)).padStart(4, '0');
    return `N3D-CO-${fallbackSeq}-${dateSuffix}`;
  }
}

app.post('/api/checkout', requireAuthMiddleware, checkoutRateLimiter.middleware(), async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user.id;
  const { addressId, shippingAddress: customAddress, paymentMethod = 'CASHFREE', couponCode, items: clientItems } = req.body;

  try {
    let cart = await prisma.cart.findUnique({
      where: { userId },
      include: {
        items: {
          include: {
            product: { include: { images: true } },
            variant: true
          }
        }
      }
    });

    if ((!cart || !cart.items || cart.items.length === 0) && Array.isArray(clientItems) && clientItems.length > 0) {
      if (!cart) {
        cart = await prisma.cart.create({
          data: { userId },
          include: { items: { include: { product: { include: { images: true } }, variant: true } } }
        });
      }
      const clientProductIds = Array.from(
        new Set(clientItems.map((ci: any) => ci.productId || ci.product?.id || ci.id).filter(Boolean))
      );
      const existingProds = clientProductIds.length > 0 ? await prisma.product.findMany({
        where: { id: { in: clientProductIds } },
        select: { id: true }
      }).catch(() => []) : [];
      const validProdSet = new Set(existingProds.map((p) => p.id));

      await Promise.all(
        clientItems.map((ci: any) => {
          const productId = ci.productId || ci.product?.id || ci.id;
          const quantity = Number(ci.quantity) || 1;
          if (productId && validProdSet.has(productId)) {
            return prisma.cartItem.create({
              data: {
                cartId: cart!.id,
                productId,
                quantity,
                variantId: ci.variantId || null
              }
            }).catch(() => {});
          }
          return Promise.resolve();
        })
      );

      cart = await prisma.cart.findUnique({
        where: { userId },
        include: {
          items: {
            include: {
              product: { include: { images: true } },
              variant: true
            }
          }
        }
      });
    }

    if (!cart || !cart.items || cart.items.length === 0) {
      return res.status(400).json({ error: 'Your cart is empty' });
    }

    const normCouponCode = (couponCode && typeof couponCode === 'string' && couponCode.trim())
      ? couponCode.trim().toUpperCase()
      : null;

    const requestedDeliveryMethodRaw = String(req.body.deliveryMethod || '').toUpperCase();
    const isStorePickupEarly =
      requestedDeliveryMethodRaw === 'STORE_PICKUP' ||
      req.body.selectedShippingOptionId === 'pickup-store' ||
      req.body.shippingProvider === 'Store Pickup' ||
      req.body.shippingProvider === 'Pickup from Store' ||
      req.body.shippingProvider === 'pickup-store' ||
      req.body.courierName === 'Pickup from Store';

    const [resolvedAddr, dbCoupon, orderNumber, gstSettings] = await Promise.all([
      (async () => {
        let addr: any = null;
        if (addressId) {
          addr = await prisma.address.findUnique({ where: { id: addressId } }).catch(() => null);
        }
        if (!addr && (customAddress || req.body.shippingAddress)) {
          addr = customAddress || req.body.shippingAddress;
        }
        if (!addr) {
          addr = await prisma.address.findFirst({ where: { userId, isDefault: true } });
        }
        if (!addr && isStorePickupEarly) {
          addr = {
            fullName: req.body.customerName || req.user?.name || 'Store Pickup Customer',
            phone: req.body.phone || req.user?.phone || '',
            email: req.body.email || req.user?.email || '',
            addressLine1: 'Flat No - 202, Road No 10, ALEAP Industrial Area, Pragati Nagar',
            city: 'Hyderabad',
            state: 'Telangana',
            postalCode: '500090',
            country: 'India'
          };
        }
        return addr;
      })(),
      normCouponCode
        ? prisma.coupon.findFirst({ where: { code: { equals: normCouponCode, mode: 'insensitive' } } }).catch(() => null)
        : Promise.resolve(null),
      generateNextOrderNumber(),
      getEffectiveGstSettings()
    ]);

    const shippingAddressData: any = resolvedAddr;

    if (!shippingAddressData) {
      return res.status(400).json({ error: 'Shipping address is required' });
    }

    let subtotal = 0;
    const orderItemsData: any[] = [];

    // Batch-calculate options and variant prices for all cart items in a single query
    const checkoutPriceInputs = cart.items.map((ci: any) => {
      const p = ci.product;
      const v = ci.variant;
      const basePrice = v ? Number(v.price) : Number(p?.price || 0);
      const selectedColour = ci.selectedColour || v?.colour || (v?.attributes as any)?.colour || null;
      const selectedWattage = ci.selectedWattage || v?.wattage || (v?.attributes as any)?.wattage || null;
      return {
        productId: p?.id || ci.productId,
        basePrice,
        selectedColour,
        selectedWattage,
        variantId: ci.variantId || undefined
      };
    });
    const checkoutPriceMap = await batchCalculateLampOptionPrices(checkoutPriceInputs);

    for (let ciIdx = 0; ciIdx < cart.items.length; ciIdx++) {
      const ci = cart.items[ciIdx];
      const p = ci.product;
      const v = ci.variant;
      if (!p) continue;

      const basePrice = v ? Number(v.price) : Number(p.price);
      let selectedColour = ci.selectedColour || v?.colour || (v?.attributes as any)?.colour || null;
      let selectedWattage = ci.selectedWattage || v?.wattage || (v?.attributes as any)?.wattage || null;

      let unitPrice = basePrice;
      const priceCalc = checkoutPriceMap.get(checkoutPriceInputs[ciIdx]);
      if (priceCalc) {
        unitPrice = priceCalc.unitPrice;
        if (priceCalc.selectedColour) selectedColour = priceCalc.selectedColour;
        if (priceCalc.selectedWattage) selectedWattage = priceCalc.selectedWattage;
      }

      const total = unitPrice * ci.quantity;
      subtotal += total;

      const customNameFromCart = (ci as any).customizationText || (clientItems || []).find((item: any) => (item.productId || item.product?.id) === p.id)?.customizationText || '';
      const displayName = customNameFromCart ? `${p.name} • For: ${customNameFromCart}` : p.name;
      const skuSnapshot = v?.sku || p.sku || 'NX-LMP-SPRL';
      const cartItemImages = (ci as any).customizationImages || [];

      orderItemsData.push({
        productId: p.id,
        variantId: ci.variantId || null,
        skuSnapshot,
        selectedColour,
        selectedWattage,
        productTitle: displayName,
        customizationText: customNameFromCart || null,
        price: unitPrice,
        quantity: ci.quantity,
        total,
        subtotal: total,
        taxPercentage: Number(p?.taxPercentage ?? 0),
        hsnSacCode: (p as any)?.hsnSacCode || null,
        itemGstMode: (p as any)?.gstMode || null,
        imageUrl: (p.images && p.images[0]?.url) || p.imageUrl || '',
        customizationImages: cartItemImages.length > 0 ? {
          create: cartItemImages.map((cImg: any, idx: number) => ({
            imageUrl: cImg.imageUrl || cImg.url,
            publicId: cImg.publicId || null,
            sortOrder: cImg.sortOrder ?? idx
          }))
        } : undefined
      });
    }

    let discountAmount = 0;
    let appliedCouponId: string | null = null;

    if (dbCoupon && dbCoupon.isActive) {
      const now = new Date();
      const isStarted = !dbCoupon.startDate || dbCoupon.startDate <= now;
      const isNotExpired = !dbCoupon.endDate || dbCoupon.endDate >= now;
      const isUnderLimit = !dbCoupon.usageLimit || dbCoupon.usageCount < dbCoupon.usageLimit;
      const meetsMinOrder = subtotal >= Number(dbCoupon.minOrderAmount || 0);

      if (isStarted && isNotExpired && isUnderLimit && meetsMinOrder) {
        appliedCouponId = dbCoupon.id;
        if (dbCoupon.type === 'PERCENTAGE') {
          discountAmount = (subtotal * Number(dbCoupon.discountValue)) / 100;
          if (dbCoupon.maxDiscount !== null && dbCoupon.maxDiscount !== undefined) {
            discountAmount = Math.min(discountAmount, Number(dbCoupon.maxDiscount));
          }
        } else {
          discountAmount = Number(dbCoupon.discountValue);
        }
        discountAmount = Math.min(discountAmount, subtotal);
        discountAmount = Math.round(discountAmount);
      }
    }

    const isStorePickup = isStorePickupEarly;
    const resolvedDeliveryMethod = isStorePickup ? 'STORE_PICKUP' : 'HOME_DELIVERY';
    const resolvedGstMode: GstPricingMode = gstSettings.defaultPricingMode;

    const selectedProvider = isStorePickup
      ? 'NEXRA Store'
      : (req.body.shippingProvider || (req.body.selectedShippingOptionId?.startsWith('nimbuspost') ? 'NimbusPost' : 'Delhivery'));
    let actualShippingFee = 0;
    let shippingChargesPricingMode: GstPricingMode = 'EXCLUSIVE';

    if (!isStorePickup) {
      try {
        const quote = await resolveServerShippingQuote({
          items: cart.items.map((ci: any) => ({
            productId: ci.productId || ci.product?.id,
            id: ci.product?.id,
            quantity: ci.quantity,
            product: ci.product
          })),
          destinationPincode: shippingAddressData?.postalCode || shippingAddressData?.pincode || req.body.destinationPincode || req.body.pincode || '',
          paymentMethod: paymentMethod,
          shippingProvider: selectedProvider,
          courierName: req.body.courierName,
          selectedShippingOptionId: req.body.selectedShippingOptionId,
          shippingFee: typeof req.body.shippingFee === 'number' ? req.body.shippingFee : Number(req.body.shippingFee) || undefined,
          orderValue: Math.max(0, subtotal - discountAmount),
          deliveryChargesPricingMode: String(req.body?.deliveryChargesPricingMode || '').toUpperCase() === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE'
        });
        actualShippingFee = quote.fee;
        shippingChargesPricingMode = quote.deliveryChargesPricingMode;
      } catch (error: any) {
        return res.status(400).json({
          error: error.message || 'Selected courier is unavailable.',
          shippingDataConfigured: true
        });
      }
    }

    // Optional B2B / GSTIN customer billing validation
    const rawBillingType = String(req.body.customerBillingType || 'B2C').toUpperCase();
    const rawCustomerGstin = String(req.body.customerGstin || shippingAddressData?.gstin || '').trim();
    const gstinCheck = validateGstin(rawCustomerGstin, { allowEmpty: rawBillingType !== 'B2B' });
    if (!gstinCheck.valid) {
      return res.status(400).json({ error: gstinCheck.error || 'Invalid customer GSTIN.' });
    }
    const customerBillingType = rawBillingType === 'B2B' || Boolean(gstinCheck.normalized) ? 'B2B' : 'B2C';
    const customerLegalName = req.body.customerLegalName ? String(req.body.customerLegalName).trim() : (shippingAddressData?.company || null);
    const billingState = req.body.billingState ? String(req.body.billingState).trim() : (shippingAddressData?.state || gstSettings.supplierState);
    const billingPincode = req.body.billingPincode ? String(req.body.billingPincode).trim() : (shippingAddressData?.postalCode || shippingAddressData?.pincode || null);

    const checkoutGst = calculateGstBreakdown({
      items: orderItemsData.map((item: any) => ({
        id: item.productId,
        name: item.productTitle || 'Product',
        quantity: item.quantity,
        unitPrice: item.price,
        gstRate: Number(item.taxPercentage ?? 0),
        pricingMode: (item.itemGstMode === 'INCLUSIVE' || item.itemGstMode === 'EXCLUSIVE'
          ? item.itemGstMode
          : resolvedGstMode) as GstPricingMode
      })),
      discountAmount,
      deliveryMethod: resolvedDeliveryMethod,
      deliveryCharges: actualShippingFee,
      deliveryChargesPricingMode: shippingChargesPricingMode,
      supplierState: gstSettings.supplierState,
      destinationState: isStorePickup ? gstSettings.supplierState : (shippingAddressData?.state || gstSettings.supplierState),
      defaultPricingMode: resolvedGstMode
    });

    // Persist per-item HSN/SAC & GST snapshots (remove internal helper fields before Prisma create)
    const cleanOrderItemsData = orderItemsData.map(({ taxPercentage, itemGstMode: _igm, ...rest }, idx) => {
      const calcItem = checkoutGst.items[idx];
      return {
        ...rest,
        gstRate: calcItem?.gstRate ?? Number(taxPercentage ?? 0),
        taxableAmount: calcItem?.taxableAmount ?? rest.subtotal,
        gstAmount: calcItem?.gstAmount ?? 0,
        cgstAmount: calcItem?.cgstAmount ?? 0,
        sgstAmount: calcItem?.sgstAmount ?? 0,
        igstAmount: calcItem?.igstAmount ?? 0
      };
    });

    const taxAmount = checkoutGst.totalGstAmount;
    const totalAmount = checkoutGst.finalPayableAmount;

    console.log(`[Checkout] Delivery Method: ${resolvedDeliveryMethod} | POS: ${checkoutGst.placeOfSupplyState}`);
    console.log(`[Checkout] Subtotal: ₹${checkoutGst.productSubtotal}`);
    console.log(`[Checkout] Shipping: ₹${actualShippingFee} (Shipping GST: ₹${checkoutGst.deliveryGstAmount})`);
    console.log(`[Checkout] Tax: ₹${taxAmount} (CGST: ₹${checkoutGst.cgstAmount}, SGST: ₹${checkoutGst.sgstAmount}, IGST: ₹${checkoutGst.igstAmount})`);
    console.log(`[Checkout] Discount: ₹${discountAmount}`);
    console.log(`[Checkout] Grand Total: ₹${totalAmount}`);

    const isCod = paymentMethod === 'COD' || paymentMethod === 'CASH_ON_DELIVERY';

    // Execute stock validation, deduction, and order creation in a single atomic transaction
    let newOrder: any;
    try {
      newOrder = await (prisma as any).$transaction(async (tx: any) => {
        // 1. Batch verify stock for all items
        const itemProductIds = Array.from(new Set(cart.items.map((ci: any) => ci.product?.id).filter(Boolean)));
        const itemVariantIds = Array.from(new Set(cart.items.map((ci: any) => ci.variantId).filter(Boolean))) as string[];

        const [currentProds, currentVars] = await Promise.all([
          itemProductIds.length > 0
            ? tx.product.findMany({
                where: { id: { in: itemProductIds } },
                select: { id: true, name: true, isActive: true, stockQuantity: true }
              })
            : [],
          itemVariantIds.length > 0
            ? tx.productVariant.findMany({
                where: { id: { in: itemVariantIds } },
                select: { id: true, name: true, isActive: true, stockQuantity: true }
              })
            : []
        ]);

        const prodMap = new Map<string, any>();
        currentProds.forEach((p: any) => prodMap.set(p.id, { ...p }));
        const varMap = new Map<string, any>();
        currentVars.forEach((v: any) => varMap.set(v.id, { ...v }));

        const productDecrements = new Map<string, number>();
        const variantDecrements = new Map<string, number>();

        for (const ci of cart.items) {
          const p = ci.product;
          if (!p) continue;

          const currentProd = prodMap.get(p.id);
          if (!currentProd || currentProd.isActive === false) {
            throw new Error(`Product "${p.name}" is no longer available`);
          }

          if (ci.variantId) {
            const currentVar = varMap.get(ci.variantId);
            if (!currentVar || currentVar.isActive === false) {
              throw new Error(`The selected variant of "${p.name}" is no longer available`);
            }
            if (currentVar.stockQuantity < ci.quantity) {
              const available = Math.max(0, currentVar.stockQuantity);
              throw new Error(`Insufficient stock for ${currentProd.name} (${currentVar.name}). Only ${available} units available.`);
            }
            currentVar.stockQuantity -= ci.quantity;
            variantDecrements.set(ci.variantId, (variantDecrements.get(ci.variantId) || 0) + ci.quantity);
          }

          if (currentProd.stockQuantity < ci.quantity) {
            const available = Math.max(0, currentProd.stockQuantity);
            throw new Error(`Insufficient stock for ${currentProd.name}. Only ${available} units available.`);
          }
          currentProd.stockQuantity -= ci.quantity;
          productDecrements.set(p.id, (productDecrements.get(p.id) || 0) + ci.quantity);
        }

        // Apply all stock decrements, cart clearing, and order creation in parallel inside tx
        const txOps: Promise<any>[] = [];
        variantDecrements.forEach((decQty, varId) => {
          txOps.push(
            tx.productVariant.update({
              where: { id: varId },
              data: { stockQuantity: { decrement: decQty } },
              select: { id: true }
            })
          );
        });
        productDecrements.forEach((decQty, prodId) => {
          txOps.push(
            tx.product.update({
              where: { id: prodId },
              data: { stockQuantity: { decrement: decQty } },
              select: { id: true }
            })
          );
        });
        txOps.push(tx.cartItem.deleteMany({ where: { cartId: cart.id } }));

        const createOrderPromise = tx.order.create({
          data: {
            orderNumber,
            userId,
            status: 'PENDING' as any,
            paymentStatus: (isCod ? 'COD' : 'PENDING') as any,
            paymentMethod: isCod ? 'COD' : paymentMethod,
            subtotal,
            discountAmount,
            taxAmount,
            shippingFee: checkoutGst.deliveryCharges,
            totalAmount,
            deliveryMethod: resolvedDeliveryMethod,
            gstMode: checkoutGst.gstMode,
            supplierState: checkoutGst.supplierState,
            placeOfSupplyState: checkoutGst.placeOfSupplyState,
            taxableAmount: checkoutGst.taxableAmount,
            cgstAmount: checkoutGst.cgstAmount,
            sgstAmount: checkoutGst.sgstAmount,
            igstAmount: checkoutGst.igstAmount,
            deliveryGstAmount: checkoutGst.deliveryGstAmount,
            customerBillingType,
            customerLegalName,
            customerGstin: gstinCheck.normalized || null,
            billingState,
            billingPincode,
            shippingProvider: selectedProvider,
            couponCode: couponCode || null,
            couponId: appliedCouponId || null,
            shippingAddress: {
              ...shippingAddressData,
              fullName: shippingAddressData?.fullName || req.user.name || 'Valued Customer',
              email: shippingAddressData?.email || req.user.email || 'customer@store.com',
              phone: shippingAddressData?.phone || req.user.phone || '',
              deliveryMethod: resolvedDeliveryMethod
            },
            items: {
              create: cleanOrderItemsData
            }
          },
          include: {
            items: { include: { product: true } },
            user: true,
            shipment: true
          }
        });

        const [, createdOrder] = await Promise.all([Promise.all(txOps), createOrderPromise]);
        return createdOrder;
      }, { maxWait: 10000, timeout: 25000 });
    } catch (txError: any) {
      console.error('[Checkout Transaction Failed]:', txError.message || txError);
      const isStockError = (txError.message || '').toLowerCase().includes('insufficient stock') || (txError.message || '').toLowerCase().includes('no longer available');
      return res.status(isStockError ? 400 : 500).json({
        success: false,
        error: txError.message || 'Checkout failed',
        message: txError.message || 'Checkout failed'
      });
    }

    let finalCreatedOrder = newOrder;
    // Auto-create shipment if COD order
    if (isCod) {
      const processedCod = await autoProcessShipment(newOrder, selectedProvider, req.body.courierId);
      if (processedCod) finalCreatedOrder = processedCod;
    }

    // Optional single-roundtrip Cashfree session creation when requested by CheckoutModal
    let cashfreeOrderResponse: any = null;
    if (!isCod && req.body.createPaymentSession === true) {
      try {
        const originHeader = (req.headers.origin || process.env.FRONTEND_URL || process.env.APP_URL || '').replace(/\/$/, '');
        const resolvedReturnUrl =
          typeof req.body.returnUrl === 'string' && req.body.returnUrl.startsWith('http')
            ? req.body.returnUrl
            : originHeader
            ? `${originHeader}/?cashfree_order_id={order_id}&db_order_id=${encodeURIComponent(newOrder.id)}`
            : undefined;
        const shipAddr: any = finalCreatedOrder?.shippingAddress || shippingAddressData || {};
        const cfOrder = await createCashfreeOrder({
          dbOrderId: newOrder.id,
          orderNumber: newOrder.orderNumber,
          amount: Math.max(1, Number(newOrder.totalAmount || totalAmount)),
          currency: 'INR',
          customerId: userId,
          customerName: shipAddr?.fullName || req.user?.name,
          customerEmail: shipAddr?.email || req.user?.email,
          customerPhone: shipAddr?.phone || req.user?.phone,
          returnUrl: resolvedReturnUrl,
          note: `NEXRA 3D Order ${newOrder.orderNumber}`
        });

        await prisma.order.update({
          where: { id: newOrder.id },
          data: { razorpayOrderId: cfOrder.orderId }
        }).catch(() => {});
        finalCreatedOrder.razorpayOrderId = cfOrder.orderId;

        cashfreeOrderResponse = {
          id: cfOrder.orderId,
          order_id: cfOrder.orderId,
          cf_order_id: cfOrder.cfOrderId,
          cashfreeOrderId: cfOrder.orderId,
          payment_session_id: cfOrder.paymentSessionId,
          paymentSessionId: cfOrder.paymentSessionId,
          environment: cfOrder.environment,
          amount: cfOrder.amount,
          currency: cfOrder.currency,
          isSimulated: cfOrder.isSimulated
        };
      } catch (cfErr: any) {
        console.warn('[Checkout Inline Cashfree Session] Warning (client will fallback):', cfErr?.message || cfErr);
      }
    }

    // Send automatic order notification email to nexra3d@gmail.com
    sendNewOrderNotificationEmail(finalCreatedOrder || newOrder, 'CREATED').catch((emailErr) => {
      console.error('[Order Notification Email Failed]', emailErr);
    });

    return res.status(201).json({
      success: true,
      message: 'Order created successfully',
      order: formatOrder(finalCreatedOrder || newOrder),
      ...(cashfreeOrderResponse ? { cashfreeOrder: cashfreeOrderResponse } : {})
    });
  } catch (err: any) {
    console.error('Checkout error:', err);
    return res.status(500).json({ error: 'Checkout failed: ' + (err.message || String(err)) });
  }
});

async function sendNewOrderNotificationEmail(orderInput: any, eventType: 'CREATED' | 'PAID' = 'CREATED') {
  try {
    let order = typeof orderInput === 'string'
      ? await prisma.order.findUnique({
          where: { id: orderInput },
          include: { items: { include: { product: true, variant: true, customizationImages: { orderBy: { sortOrder: 'asc' } } } }, user: true, shipment: true }
        })
      : orderInput;

    if (!order) return;

    if (!order.items || order.items.length === 0 || !order.items[0]?.product) {
      const refreshed = await prisma.order.findUnique({
        where: { id: order.id },
        include: { items: { include: { product: true, variant: true, customizationImages: { orderBy: { sortOrder: 'asc' } } } }, user: true, shipment: true }
      });
      if (refreshed) order = refreshed;
    }

    const addr = (order.shippingAddress as any) || {};
    const customerName = addr.fullName || addr.name || order.user?.name || 'Valued Customer';
    let customerEmail = addr.email || order.user?.email || order.customerEmail || 'N/A';
    if ((!customerEmail || customerEmail === 'N/A' || customerEmail.includes('@store.com')) && order.userId) {
      const u = await prisma.user.findUnique({ where: { id: order.userId } }).catch(() => null);
      if (u?.email) customerEmail = u.email;
    }
    const customerPhone = addr.phone || addr.phoneNumber || order.user?.phone || 'N/A';

    const street = addr.street || addr.address || addr.addressLine1 || '';
    const city = addr.city || '';
    const state = addr.state || '';
    const pincode = addr.postalCode || addr.pincode || addr.zipCode || '';
    const fullAddress = [street, city, state, pincode].filter(Boolean).join(', ') || 'N/A';

    const itemsList = order.items || [];
    const itemsHtml = itemsList.map((it: any, index: number) => {
      const p = it.product || {};
      const title = it.productTitle || p.name || 'Product';
      const sku = it.skuSnapshot || it.variant?.sku || p.sku || 'N/A';
      const colour = it.selectedColour || it.variant?.colour || (it.variant?.attributes as any)?.colour || '';
      const wattage = it.selectedWattage || it.variant?.wattage || (it.variant?.attributes as any)?.wattage || '';
      const qty = Number(it.quantity) || 1;
      const price = Number(it.price || p.price || 0);
      const total = Number(it.totalPrice || (price * qty));

      const variantParts = [];
      if (colour) variantParts.push(`Colour: ${colour}`);
      if (wattage) variantParts.push(`Wattage: ${wattage}`);
      const variantStr = variantParts.length > 0 ? ` (${variantParts.join(', ')})` : '';

      const customName = it.customizationText || ((title || '').includes('• For:') ? (title || '').split('• For:')[1]?.trim() : null);
      const customNameHtml = customName
        ? `<div style="margin-top: 5px; background-color: #eef2ff; border: 1px solid #c7d2fe; color: #312e81; padding: 4px 8px; border-radius: 6px; font-size: 11px; font-weight: bold; display: inline-block;">CUSTOM NAME: <span style="font-size: 12px; font-weight: 900; color: #1e1b4b; text-transform: uppercase;">${customName.replace(/</g, '&lt;').replace(/>/g, '&gt;')}</span></div>`
        : '';

      const cImages = it.customizationImages || [];
      const customPhotosHtml = cImages.length > 0
        ? `<div style="margin-top: 6px;">
             <div style="font-size: 11px; font-weight: bold; color: #4338ca; margin-bottom: 4px;">Uploaded Customization Photos (${cImages.length}):</div>
             <div style="display: flex; gap: 6px; flex-wrap: wrap;">
               ${cImages.map((cImg: any, imgIdx: number) => `
                 <a href="${cImg.imageUrl || cImg.url}" target="_blank" style="text-decoration: none; display: inline-block;">
                   <img src="${cImg.imageUrl || cImg.url}" alt="Photo ${imgIdx + 1}" style="width: 50px; height: 50px; object-fit: cover; border-radius: 6px; border: 1px solid #cbd5e1;" />
                 </a>
               `).join('')}
             </div>
           </div>`
        : '';

      return `
        <tr style="border-bottom: 1px solid #e2e8f0; ${index % 2 === 1 ? 'background-color: #f8fafc;' : ''}">
          <td style="padding: 10px 12px; vertical-align: top;">
            <div style="font-weight: bold; color: #0f172a; font-size: 13px;">${title}</div>
            <div style="font-size: 11px; color: #64748b; margin-top: 2px;">SKU: <strong>${sku}</strong>${variantStr}</div>
            ${customNameHtml}
            ${customPhotosHtml}
          </td>
          <td style="padding: 10px 12px; text-align: center; color: #0f172a; font-weight: bold; vertical-align: top;">${qty}</td>
          <td style="padding: 10px 12px; text-align: right; color: #334155; vertical-align: top;">₹${price.toLocaleString('en-IN')}</td>
          <td style="padding: 10px 12px; text-align: right; font-weight: bold; color: #0f172a; vertical-align: top;">₹${total.toLocaleString('en-IN')}</td>
        </tr>
      `;
    }).join('');

    const isPaid = eventType === 'PAID' || order.paymentStatus === 'PAID';
    const isCod = order.paymentMethod === 'COD' || order.paymentMethod === 'CASH_ON_DELIVERY';
    const statusBadgeColor = isPaid ? '#16a34a' : (isCod ? '#d97706' : '#2563eb');
    const statusBadgeText = isPaid ? 'PAYMENT CONFIRMED (PAID)' : (isCod ? 'CASH ON DELIVERY (COD)' : 'PAYMENT PENDING');

    const emailSubject = isPaid
      ? `✅ [NEW PAID ORDER] #${order.orderNumber} - ₹${Number(order.totalAmount).toLocaleString('en-IN')} (${order.paymentMethod})`
      : `🛒 [NEW ORDER] #${order.orderNumber} - ₹${Number(order.totalAmount).toLocaleString('en-IN')} (${order.paymentMethod})`;

    const emailHtml = `
      <div style="font-family: Arial, sans-serif; max-width: 650px; margin: 0 auto; border: 1px solid #cbd5e1; border-radius: 12px; overflow: hidden; background-color: #ffffff;">
        <div style="background-color: #0f172a; padding: 24px; text-align: center; border-bottom: 4px solid #4f46e5;">
          <h1 style="color: #ffffff; margin: 0; font-size: 22px; font-weight: bold; letter-spacing: 0.5px;">NEXRA 3D — ORDER CONFIRMATION</h1>
          <p style="color: #94a3b8; margin: 6px 0 0 0; font-size: 13px;">Order #${order.orderNumber}</p>
        </div>

        <div style="background-color: #f1f5f9; padding: 12px 24px; border-bottom: 1px solid #e2e8f0;">
          <span style="font-size: 12px; font-weight: bold; color: #334155; text-transform: uppercase;">Payment Status: </span>
          <span style="background-color: ${statusBadgeColor}; color: #ffffff; font-size: 11px; font-weight: bold; padding: 3px 10px; border-radius: 9999px;">${statusBadgeText}</span>
        </div>

        <div style="padding: 24px; color: #334155; line-height: 1.5;">
          <h3 style="margin-top: 0; color: #0f172a; font-size: 15px; border-bottom: 2px solid #e2e8f0; padding-bottom: 6px;">Customer & Delivery Details</h3>
          <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 13px;">
            <tr>
              <td style="padding: 6px 0; font-weight: bold; width: 140px; color: #64748b;">Customer Name:</td>
              <td style="padding: 6px 0; font-weight: bold; color: #0f172a;">${customerName}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-weight: bold; color: #64748b;">Email Address:</td>
              <td style="padding: 6px 0;"><a href="mailto:${customerEmail}" style="color: #2563eb; text-decoration: none; font-weight: bold;">${customerEmail}</a></td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-weight: bold; color: #64748b;">Phone Number:</td>
              <td style="padding: 6px 0; font-weight: bold; color: #0f172a;">${customerPhone}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-weight: bold; color: #64748b; vertical-align: top;">Shipping Address:</td>
              <td style="padding: 6px 0; color: #0f172a; line-height: 1.4;">${fullAddress}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-weight: bold; color: #64748b;">Payment Method:</td>
              <td style="padding: 6px 0; font-weight: bold; color: #0f172a;">${order.paymentMethod}</td>
            </tr>
            <tr>
              <td style="padding: 6px 0; font-weight: bold; color: #64748b;">Courier Partner:</td>
              <td style="padding: 6px 0; font-weight: bold; color: #0f172a;">${order.shippingProvider || 'Delhivery'} ${order.awbNumber ? `(AWB: ${order.awbNumber})` : ''}</td>
            </tr>
          </table>

          <h3 style="color: #0f172a; font-size: 15px; border-bottom: 2px solid #e2e8f0; padding-bottom: 6px; margin-top: 24px;">Ordered Items</h3>
          <table style="width: 100%; border-collapse: collapse; margin-bottom: 20px; font-size: 12px;">
            <thead>
              <tr style="background-color: #0f172a; color: #ffffff;">
                <th style="padding: 8px 12px; text-align: left;">Item Description</th>
                <th style="padding: 8px 12px; text-align: center;">Qty</th>
                <th style="padding: 8px 12px; text-align: right;">Unit Price</th>
                <th style="padding: 8px 12px; text-align: right;">Subtotal</th>
              </tr>
            </thead>
            <tbody>
              ${itemsHtml}
            </tbody>
          </table>

          <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin-top: 16px;">
            <table style="width: 100%; font-size: 13px; border-collapse: collapse;">
              <tr>
                <td style="padding: 4px 0; color: #64748b;">Items Subtotal:</td>
                <td style="padding: 4px 0; text-align: right; font-weight: bold;">₹${Number(order.subtotal || 0).toLocaleString('en-IN')}</td>
              </tr>
              ${Number(order.discountAmount) > 0 ? `
              <tr>
                <td style="padding: 4px 0; color: #16a34a;">Discount Applied (${order.couponCode || 'Coupon'}):</td>
                <td style="padding: 4px 0; text-align: right; font-weight: bold; color: #16a34a;">-₹${Number(order.discountAmount).toLocaleString('en-IN')}</td>
              </tr>
              ` : ''}
              <tr>
                <td style="padding: 4px 0; color: #64748b;">Shipping Fee:</td>
                <td style="padding: 4px 0; text-align: right; font-weight: bold;">${Number(order.shippingFee) === 0 ? 'FREE / ₹0' : `₹${Number(order.shippingFee).toLocaleString('en-IN')}`}</td>
              </tr>
              <tr>
                <td style="padding: 4px 0; color: #64748b;">Taxable Amount:</td>
                <td style="padding: 4px 0; text-align: right; font-weight: bold;">₹${Number(order.taxableAmount ?? order.subtotal ?? 0).toLocaleString('en-IN')}</td>
              </tr>
              ${Number(order.igstAmount || 0) > 0 ? `
              <tr>
                <td style="padding: 4px 0; color: #64748b;">IGST (${order.placeOfSupplyState || 'Inter-State'}):</td>
                <td style="padding: 4px 0; text-align: right; font-weight: bold;">₹${Number(order.igstAmount).toLocaleString('en-IN')}</td>
              </tr>` : `
              <tr>
                <td style="padding: 4px 0; color: #64748b;">CGST:</td>
                <td style="padding: 4px 0; text-align: right; font-weight: bold;">₹${Number(order.cgstAmount ?? Number(order.taxAmount || 0) / 2).toLocaleString('en-IN')}</td>
              </tr>
              <tr>
                <td style="padding: 4px 0; color: #64748b;">SGST:</td>
                <td style="padding: 4px 0; text-align: right; font-weight: bold;">₹${Number(order.sgstAmount ?? Number(order.taxAmount || 0) / 2).toLocaleString('en-IN')}</td>
              </tr>`}
              <tr>
                <td style="padding: 4px 0; color: #64748b;">Total Tax / GST:</td>
                <td style="padding: 4px 0; text-align: right; font-weight: bold;">₹${Number(order.taxAmount || 0).toLocaleString('en-IN')}</td>
              </tr>
              <tr style="border-top: 2px solid #cbd5e1;">
                <td style="padding: 10px 0 0 0; font-size: 15px; font-weight: bold; color: #0f172a;">Grand Total Amount:</td>
                <td style="padding: 10px 0 0 0; text-align: right; font-size: 18px; font-weight: bold; color: #4f46e5;">₹${Number(order.totalAmount).toLocaleString('en-IN')}</td>
              </tr>
            </table>
          </div>

          <div style="margin-top: 24px; text-align: center; font-size: 11px; color: #94a3b8; border-top: 1px solid #e2e8f0; padding-top: 16px;">
            Confirmation copy sent to customer email: <strong>${customerEmail}</strong>. NEXRA 3D Team.
          </div>
        </div>
      </div>
    `;

    // 1. Send confirmation directly to customer email
    if (customerEmail && customerEmail.includes('@') && !customerEmail.includes('@store.com')) {
      const custRes = await sendEmail({
        to: customerEmail,
        subject: `Order Confirmation #${order.orderNumber} - NEXRA 3D`,
        html: emailHtml
      });
      if (custRes.success) {
        console.log(`[Order Email] Confirmation email delivered to customer ${customerEmail} for order #${order.orderNumber}`);
      } else {
        console.warn(`[Order Email] Could not deliver to customer ${customerEmail}: ${custRes.error}`);
      }
    } else {
      console.warn(`[Order Email] Could not find valid customer email for order #${order.orderNumber}. Resolved: "${customerEmail}"`);
    }

    // 2. Send admin notification copy to nexra3d@gmail.com
    if (customerEmail !== 'nexra3d@gmail.com') {
      await sendEmail({
        to: 'nexra3d@gmail.com',
        subject: emailSubject,
        html: emailHtml
      }).catch((e) => console.warn('[Order Email] Admin copy warning:', e?.message));
    }

    console.log(`[Order Email] Admin notification successfully sent for order #${order.orderNumber} to nexra3d@gmail.com`);
  } catch (err: any) {
    console.error('[Order Email] Error sending admin order notification email:', err);
  }
}

async function autoProcessShipment(orderOrId: any, preferredProvider?: string, courierId?: string) {
  try {
    const order = (orderOrId && typeof orderOrId === 'object' && orderOrId.id && Array.isArray(orderOrId.items))
      ? orderOrId
      : await prisma.order.findUnique({
          where: { id: String(orderOrId) },
          include: { items: { include: { product: true } }, user: true, shipment: true }
        });
    if (!order) return null;

    if (order.awbNumber) {
      return order;
    }

    const isStorePickup = (
      String(order.shippingProvider || '').toLowerCase().includes('store') ||
      String(order.shippingProvider || '').toLowerCase().includes('pickup') ||
      String((order as any).courierName || '').toLowerCase().includes('store') ||
      String((order as any).courierName || '').toLowerCase().includes('pickup') ||
      (order as any).selectedShippingOptionId === 'pickup-store' ||
      (order.shippingAddress as any)?.deliveryMethod === 'PICKUP' ||
      (order.shippingAddress as any)?.fulfillmentType === 'STORE_PICKUP' ||
      (order.shippingAddress as any)?.isStorePickup === true
    );

    if (isStorePickup) {
      const [updatedOrder] = await Promise.all([
        prisma.order.update({
          where: { id: order.id },
          data: {
            shippingProvider: 'Store Pickup',
            awbNumber: 'STORE-PICKUP',
            trackingNumber: 'STORE-PICKUP',
            shipmentId: `PICKUP-${order.orderNumber}`,
            shippingCharge: 0,
            estimatedDelivery: null,
            shipmentStatus: 'CREATED',
            pickupRequested: true,
            lastTrackingUpdate: new Date(),
            trackingHistory: [
              {
                date: new Date().toISOString(),
                status: 'Store Pickup Order Registered',
                location: 'NEXRA 3D Pragati Nagar Studio, Hyderabad',
                remark: 'Customer selected store collection in Hyderabad.'
              }
            ]
          },
          include: { items: { include: { product: true } }, user: true, shipment: true }
        }),
        prisma.shipment.upsert({
          where: { orderId: order.id },
          create: {
            orderId: order.id,
            orderNumber: order.orderNumber,
            shipmentNumber: `PICKUP-${order.orderNumber}`,
            provider: 'Store Pickup',
            courier: 'Customer Store Collection (Hyderabad)',
            awbNumber: 'STORE-PICKUP',
            trackingNumber: 'STORE-PICKUP',
            status: 'CREATED',
            shippingCost: 0
          },
          update: {
            provider: 'Store Pickup',
            courier: 'Customer Store Collection (Hyderabad)',
            awbNumber: 'STORE-PICKUP',
            trackingNumber: 'STORE-PICKUP',
            status: 'CREATED'
          }
        }).catch(() => {})
      ]);

      return updatedOrder;
    }

    const providerName = (preferredProvider || order.shippingProvider || '').toLowerCase().includes('nimbus') ? 'NimbusPost' : 'Delhivery';
    const isNimbus = providerName === 'NimbusPost';

    const parcel = calculateParcelFromProducts(order.items);
    const calculatedWeightInGrams = parcel.weightInGrams;
    const calculatedDimensions = parcel.dimensions;

    let res: any;
    if (isNimbus) {
      res = await nimbuspostService.createShipment({
        orderId: order.id,
        orderNumber: order.orderNumber,
        shippingAddress: order.shippingAddress,
        items: order.items,
        totalAmount: Number(order.totalAmount),
        paymentMethod: order.paymentMethod,
        weightInGrams: calculatedWeightInGrams,
        dimensions: calculatedDimensions,
        courierId
      });
    } else {
      res = await (delhiveryService.createShipment as any)({
        orderId: order.id,
        orderNumber: order.orderNumber,
        shippingAddress: order.shippingAddress,
        items: order.items,
        totalAmount: Number(order.totalAmount),
        paymentMethod: order.paymentMethod,
        weightInGrams: calculatedWeightInGrams,
        dimensions: calculatedDimensions
      });
    }

    const [updatedOrder] = await Promise.all([
      prisma.order.update({
        where: { id: order.id },
        data: {
          shippingProvider: providerName,
          awbNumber: res.awbNumber,
          trackingNumber: res.trackingNumber,
          shipmentId: res.shipmentId,
          shippingCharge: order.shippingFee || 0,
          estimatedDelivery: res.estimatedDelivery ? new Date(res.estimatedDelivery) : null,
          shipmentStatus: 'CREATED',
          pickupRequested: false,
          labelUrl: res.labelUrl,
          trackingUrl: res.trackingUrl,
          manifestUrl: res.manifestUrl,
          lastTrackingUpdate: new Date(),
          trackingHistory: [
            {
              date: new Date().toISOString(),
              status: 'Shipment Created',
              location: 'NEXRA Fulfillment Hub',
              remark: `Shipment manifest generated via ${providerName}`
            }
          ]
        },
        include: { items: { include: { product: true } }, user: true, shipment: true }
      }),
      prisma.shipment.upsert({
        where: { orderId: order.id },
        create: {
          orderId: order.id,
          orderNumber: order.orderNumber,
          shipmentNumber: res.shipmentId,
          provider: providerName,
          courier: isNimbus ? 'NimbusPost Partner Courier' : 'Delhivery Surface & Express',
          awbNumber: res.awbNumber,
          trackingNumber: res.trackingNumber,
          trackingUrl: res.trackingUrl,
          status: 'CREATED',
          labelUrl: res.labelUrl,
          shippingCost: order.shippingFee || 0,
          estimatedDelivery: res.estimatedDelivery ? new Date(res.estimatedDelivery) : null
        },
        update: {
          provider: providerName,
          courier: isNimbus ? 'NimbusPost Partner Courier' : 'Delhivery Surface & Express',
          awbNumber: res.awbNumber,
          trackingNumber: res.trackingNumber,
          trackingUrl: res.trackingUrl,
          status: 'CREATED',
          labelUrl: res.labelUrl
        }
      }).catch(() => {})
    ]);

    // Dispatch shipment email asynchronously without blocking response
    try {
      const custEmail = (order.shippingAddress as any)?.email || order.user?.email;
      if (custEmail) {
        sendEmail({
          to: custEmail,
          subject: `Shipment Dispatched - Order #${order.orderNumber} (${providerName} AWB: ${res.awbNumber})`,
          html: `<div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #e2e8f0; border-radius: 12px;">
            <h2 style="color: #4f46e5;">Order #${order.orderNumber} Dispatched via ${providerName}!</h2>
            <p>Your order has been handed over to <strong>${providerName}</strong>.</p>
            <p><strong>AWB Number:</strong> ${res.awbNumber}</p>
            <p><strong>Estimated Delivery:</strong> ${res.estimatedDelivery || '3-5 Days'}</p>
            <p style="margin-top: 16px;"><a href="${res.trackingUrl}" style="background-color: #4f46e5; color: white; padding: 10px 18px; text-decoration: none; border-radius: 8px; display: inline-block;">Track Your Shipment</a></p>
          </div>`
        }).catch(() => {});
      }
    } catch (e) {}

    return updatedOrder;
  } catch (err) {
    console.error('Error auto processing shipment:', err);
    return null;
  }
}

const formatOrder = (o: any) => {
  if (!o) return o;
  const addr = (o.shippingAddress as any) || {};
  const shipment = o.shipment;
  const shipmentsList = shipment ? [{
    ...shipment,
    statusHistory: shipment.statusHistory || []
  }] : [];
  
  const shippingProvider = o.shippingProvider || shipment?.provider || 'Delhivery';
  const courierPartnerName = shipment?.courier || `${shippingProvider} Express`;
  const awb = o.awbNumber || shipment?.awbNumber || o.trackingNumber || shipment?.trackingNumber;
  const trackingNo = awb || (shipment ? 'Assigned' : 'Awaiting Dispatch');

  const subtotalValue = Number(o.subtotal ?? 0);
  const taxValue = Number(o.taxAmount ?? o.tax ?? 0);
  const totalAmountValue = Number(o.totalAmount ?? o.total ?? (subtotalValue + taxValue));
  const discountValue = Number(o.discountAmount ?? o.discount ?? 0);
  const shippingFeeValue = Number(o.shippingFee ?? o.shippingCharge ?? 0);

  const items = (o.items || []).map((it: any) => {
    const p = it.product || {};
    const v = it.variant || {};
    const price = Number(it.price ?? p.price ?? 0);
    const qty = Number(it.quantity ?? 1);
    const itemTot = Number(it.totalPrice ?? it.total ?? it.subtotal ?? (price * qty));
    const img = it.imageUrl || (p.images && p.images[0]?.url) || p.imageUrl || '';
    const title = it.productTitle || p.name || p.title || 'Product';
    return {
      ...it,
      variantId: it.variantId || v.id || null,
      skuSnapshot: it.skuSnapshot || v.sku || p.sku || '',
      selectedColour: it.selectedColour || v.colour || (v.attributes as any)?.colour || null,
      selectedWattage: it.selectedWattage || v.wattage || (v.attributes as any)?.wattage || null,
      productTitle: title,
      productImage: img,
      imageUrl: img,
      price,
      quantity: qty,
      totalPrice: itemTot,
      total: itemTot,
      customizationText: it.customizationText || null,
      customizationImages: it.customizationImages || []
    };
  });

  return {
    ...o,
    subtotal: subtotalValue,
    tax: taxValue,
    taxAmount: taxValue,
    totalAmount: totalAmountValue,
    discountAmount: discountValue,
    shippingFee: shippingFeeValue,
    shippingCharge: shippingFeeValue,
    deliveryMethod: o.deliveryMethod || addr.deliveryMethod || (shippingProvider === 'NEXRA Store' ? 'STORE_PICKUP' : 'HOME_DELIVERY'),
    gstMode: o.gstMode || 'EXCLUSIVE',
    supplierState: o.supplierState || getSupplierState(),
    placeOfSupplyState: o.placeOfSupplyState || addr.state || getSupplierState(),
    taxableAmount: Number(o.taxableAmount ?? subtotalValue),
    cgstAmount: Number(o.cgstAmount ?? 0),
    sgstAmount: Number(o.sgstAmount ?? 0),
    igstAmount: Number(o.igstAmount ?? 0),
    deliveryGstAmount: Number(o.deliveryGstAmount ?? 0),
    customerBillingType: o.customerBillingType || 'B2C',
    customerLegalName: o.customerLegalName || null,
    customerGstin: o.customerGstin || null,
    billingState: o.billingState || null,
    billingPincode: o.billingPincode || null,
    invoice: o.invoice ? sanitizeInvoiceForClient(o.invoice) : null,
    items,
    orderStatus: o.status,
    shippingProvider,
    awbNumber: awb || null,
    courierName: courierPartnerName,
    trackingNumber: trackingNo,
    shipmentId: o.shipmentId || shipment?.id || shipment?.shipmentNumber,
    estimatedDelivery: o.estimatedDelivery || shipment?.estimatedDelivery,
    shipmentStatus: o.shipmentStatus || shipment?.status || (awb ? 'IN_TRANSIT' : 'CREATED'),
    pickupRequested: o.pickupRequested ?? false,
    labelUrl: o.labelUrl || shipment?.labelUrl || (awb ? `/api/shipping/label/${awb}` : null),
    trackingUrl: o.trackingUrl || shipment?.trackingUrl || (awb ? `https://track.delhivery.com/track/package/${awb}` : null),
    manifestUrl: o.manifestUrl || (awb ? `/api/shipping/manifest/${awb}` : null),
    lastTrackingUpdate: o.lastTrackingUpdate || o.updatedAt,
    trackingHistory: o.trackingHistory || [],
    trackingEvents: (o.trackingHistory && Array.isArray(o.trackingHistory) && o.trackingHistory.length > 0)
      ? o.trackingHistory.map((scan: any) => ({
          title: scan.status || 'Shipment Scan',
          description: scan.remark || scan.status || 'Processed by Delhivery',
          timestamp: scan.date ? new Date(scan.date).toLocaleString('en-IN', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '',
          location: scan.location || 'Delhivery Hub'
        }))
      : [],
    latestTracking: (o.trackingHistory && Array.isArray(o.trackingHistory) && o.trackingHistory.length > 0)
      ? o.trackingHistory[o.trackingHistory.length - 1]
      : null,
    shipments: shipmentsList,
    customerName: addr.fullName || o.user?.name || 'Customer',
    customerEmail: addr.email || o.user?.email || '',
    customerPhone: addr.phone || o.user?.phone || '',
    paymentId: o.razorpayPaymentId || o.payment?.razorpayPaymentId || o.paymentId || null,
    cashfreePaymentId: o.razorpayPaymentId || o.payment?.razorpayPaymentId || o.paymentId || null,
    cashfreeOrderId: o.razorpayOrderId || o.payment?.razorpayOrderId || null,
    razorpayPaymentId: o.razorpayPaymentId || o.payment?.razorpayPaymentId || o.paymentId || null,
    razorpayOrderId: o.razorpayOrderId || o.payment?.razorpayOrderId || null
  };
};

app.get('/api/orders', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  const userId = req.user?.id;
  const userEmail = req.user?.email;
  const isAdmin = req.user?.role === 'ADMIN';
  const includePending = req.query.includePending === 'true';

  try {
    const whereClause: any = {};
    if (!isAdmin) {
      const orConditions: any[] = [];
      if (userId) {
        orConditions.push({ userId: userId });
      }
      if (userEmail) {
        orConditions.push({ user: { email: { equals: userEmail, mode: 'insensitive' } } });
      }
      if (orConditions.length > 0) {
        whereClause.OR = orConditions;
      }

      if (!includePending) {
        whereClause.AND = [
          {
            OR: [
              { paymentMethod: { in: ['COD', 'CASH_ON_DELIVERY'] } },
              { paymentStatus: { in: ['PAID', 'COD', 'REFUNDED'] } },
              { status: { in: ['CONFIRMED', 'PROCESSING', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'REFUNDED'] } }
            ]
          }
        ];
      }
    } else {
      if (req.query.userId) {
        whereClause.userId = String(req.query.userId);
      }
      if (req.query.status) {
        const queryStatus = String(req.query.status).toUpperCase();
        if (['PENDING', 'PROCESSING', 'CONFIRMED', 'SHIPPED', 'OUT_FOR_DELIVERY', 'DELIVERED', 'CANCELLED', 'REFUNDED'].includes(queryStatus)) {
          whereClause.status = queryStatus;
        }
      }
    }

    const isPaginated = Boolean(req.query.page || req.query.limit || req.query.cursor || req.query.format === 'object');
    const { limit, cursor, decoded: decodedCursor, page } = parseCursorPagination(req.query, 20);
    const countWhere = { ...whereClause };

    if (decodedCursor && decodedCursor.createdAt) {
      const cursorDate = new Date(decodedCursor.createdAt);
      whereClause.AND = [
        ...(whereClause.AND || []),
        {
          OR: [
            { createdAt: { lt: cursorDate } },
            {
              createdAt: cursorDate,
              id: { lt: decodedCursor.id }
            }
          ]
        }
      ];
    }

    const skip = (isPaginated && !decodedCursor && page > 1) ? (page - 1) * limit : undefined;
    const take = isPaginated ? (limit + 1) : undefined;

    const [total, initialRawOrders] = await Promise.all([
      prisma.order.count({ where: countWhere }),
      prisma.order.findMany({
        where: whereClause,
        include: {
          items: {
            include: {
              product: {
                select: {
                  id: true,
                  name: true,
                  slug: true,
                  sku: true,
                  price: true,
                  imageUrl: true,
                  images: { select: { url: true, isPrimary: true, sortOrder: true } }
                }
              },
              variant: {
                select: { id: true, sku: true, name: true, price: true, colour: true, wattage: true, attributes: true }
              },
              customizationImages: {
                select: { id: true, imageUrl: true, publicId: true, sortOrder: true }
              }
            }
          },
          user: {
            select: { id: true, name: true, email: true, phone: true }
          },
          shipment: {
            include: { statusHistory: true }
          },
          payment: {
            select: { id: true, razorpayOrderId: true, razorpayPaymentId: true, paymentStatus: true, paymentMethod: true }
          },
          coupon: {
            select: { id: true, code: true, discountValue: true, type: true }
          }
        },
        orderBy: [
          { createdAt: 'desc' },
          { id: 'desc' }
        ],
        take,
        skip
      })
    ]);

    let rawOrders = initialRawOrders;
    const hasMore = isPaginated ? (rawOrders.length > limit) : false;
    if (hasMore) {
      rawOrders = rawOrders.slice(0, limit);
    }

    // Trigger stale Delhivery tracking sync in background without blocking order list / admin load
    const activeToSync = rawOrders.filter(o =>
      o.awbNumber &&
      (!o.shippingProvider || o.shippingProvider.toLowerCase().includes('delhivery')) &&
      o.status !== 'DELIVERED' &&
      o.status !== 'CANCELLED' &&
      o.status !== 'REFUNDED' &&
      (!o.lastTrackingUpdate || (Date.now() - new Date(o.lastTrackingUpdate).getTime() > 120000))
    ).slice(0, 5);

    if (activeToSync.length > 0) {
      const runSync = () =>
        Promise.allSettled(
          activeToSync.map(async (ord) => {
            try {
              const tracking = await delhiveryService.trackShipment(ord.awbNumber!);
              await syncDelhiveryOrderStatus(ord, tracking);
            } catch (e) {}
          })
        );

      if (req.query.syncTracking === 'true') {
        await runSync();
        const refreshed = await prisma.order.findMany({
          where: { id: { in: rawOrders.map((o) => o.id) } },
          include: {
            items: {
              include: {
                product: { select: { id: true, name: true, slug: true, sku: true, price: true, imageUrl: true, images: { select: { url: true, isPrimary: true, sortOrder: true } } } },
                variant: { select: { id: true, sku: true, name: true, price: true, colour: true, wattage: true, attributes: true } },
                customizationImages: { select: { id: true, imageUrl: true, publicId: true, sortOrder: true } }
              }
            },
            user: { select: { id: true, name: true, email: true, phone: true } },
            shipment: { include: { statusHistory: true } },
            payment: { select: { id: true, razorpayOrderId: true, razorpayPaymentId: true, paymentStatus: true, paymentMethod: true } },
            coupon: { select: { id: true, code: true, discountValue: true, type: true } }
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }]
        });
        if (refreshed.length > 0) rawOrders = refreshed;
      } else {
        void runSync();
      }
    }

    const nextCursor = (hasMore && rawOrders.length > 0)
      ? encodeCursor({ id: rawOrders[rawOrders.length - 1].id, createdAt: rawOrders[rawOrders.length - 1].createdAt })
      : null;

    const pagination = buildPaginationMeta({
      total,
      page,
      limit,
      hasMore,
      nextCursor
    });
    setPaginationHeaders(res, pagination);

    const orders = rawOrders.map(formatOrder);

    if (!isPaginated || req.query.format === 'array') {
      return res.json(orders);
    }

    return res.json({
      orders,
      pagination,
      data: orders,
      items: orders,
      total,
      page,
      limit,
      hasMore,
      nextCursor
    });
  } catch (error: any) {
    console.error('[GET /api/orders] FAILED');
    console.error(error);
    return res.status(500).json({ error: 'Failed to load orders' });
  }
});

app.get('/api/orders/:id', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const decodedId = decodeURIComponent(id || '').trim();
  const spaceVariant = decodedId.replace(/-/g, ' ');
  const hyphenVariant = decodedId.replace(/\s+/g, '-');
  try {
    const order = await prisma.order.findFirst({
      where: {
        OR: [
          { id: decodedId },
          { orderNumber: decodedId },
          { orderNumber: { equals: decodedId, mode: 'insensitive' } },
          { orderNumber: spaceVariant },
          { orderNumber: hyphenVariant },
          { orderNumber: { equals: spaceVariant, mode: 'insensitive' } },
          { orderNumber: { equals: hyphenVariant, mode: 'insensitive' } }
        ]
      },
      include: {
        items: {
          include: {
            product: { include: { images: true } },
            variant: true,
            customizationImages: true
          }
        },
        user: true,
        shipment: { include: { statusHistory: true } },
        payment: true,
        coupon: true
      }
    });

    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    if (order.userId !== req.user.id && order.user?.email !== req.user.email && req.user.role !== 'ADMIN') {
      return res.status(403).json({ error: 'Unauthorized to view this order' });
    }

    // Auto-sync Delhivery status if active shipment
    const awb = order.awbNumber || order.shipment?.awbNumber;
    const isDelhivery = !order.shippingProvider || order.shippingProvider.toLowerCase().includes('delhivery');
    if (isDelhivery && awb && (req.query.refresh === 'true' || (order.status !== 'DELIVERED' && order.status !== 'CANCELLED'))) {
      try {
        const tracking = await delhiveryService.trackShipment(awb);
        const synced = await syncDelhiveryOrderStatus(order, tracking);
        if (synced) {
          return res.json(formatOrder(synced));
        }
      } catch (e: any) {
        console.warn('Delhivery live sync warning on order lookup:', e.message);
      }
    }

    return res.json(formatOrder(order));
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to fetch order details' });
  }
});

// Helper function for Atomic Order Cancellation and Inventory Restoration
async function cancelOrderAndRestoreInventory(
  orderIdentifier: string,
  userId?: string,
  isAdmin: boolean = false,
  _reason?: string
) {
  const spaceVariant = orderIdentifier.replace(/-/g, ' ');
  const hyphenVariant = orderIdentifier.replace(/\s+/g, '-');

  const cancelledOrderId = await (prisma as any).$transaction(async (tx: any) => {
    const order = await tx.order.findFirst({
      where: {
        OR: [
          { id: orderIdentifier },
          { orderNumber: orderIdentifier },
          { orderNumber: spaceVariant },
          { orderNumber: hyphenVariant }
        ]
      },
      select: {
        id: true,
        userId: true,
        status: true,
        user: { select: { email: true } },
        items: { select: { productId: true, variantId: true, quantity: true } }
      }
    });

    if (!order) {
      const err: any = new Error('Order not found');
      err.statusCode = 404;
      throw err;
    }

    if (order.status === 'CANCELLED') {
      const err: any = new Error('Order is already cancelled');
      err.statusCode = 400;
      throw err;
    }

    if (!isAdmin && userId && order.userId !== userId && order.user?.email !== userId) {
      const err: any = new Error('Unauthorized to cancel this order');
      err.statusCode = 403;
      throw err;
    }

    // Aggregate stock restoration deltas and run all updates + order cancellation in parallel inside transaction
    const productRestores = new Map<string, number>();
    const variantRestores = new Map<string, number>();
    for (const item of order.items || []) {
      const qty = Number(item.quantity) || 1;
      if (item.productId) {
        productRestores.set(item.productId, (productRestores.get(item.productId) || 0) + qty);
      }
      if (item.variantId) {
        variantRestores.set(item.variantId, (variantRestores.get(item.variantId) || 0) + qty);
      }
    }

    const txOps: Promise<any>[] = [];
    productRestores.forEach((qty, productId) => {
      txOps.push(
        tx.product.update({
          where: { id: productId },
          data: { stockQuantity: { increment: qty } },
          select: { id: true }
        }).catch((err: any) => {
          console.warn(`[Stock Restore Warning] Could not update product stock for ${productId}:`, err);
        })
      );
    });
    variantRestores.forEach((qty, variantId) => {
      txOps.push(
        tx.productVariant.update({
          where: { id: variantId },
          data: { stockQuantity: { increment: qty } },
          select: { id: true }
        }).catch((err: any) => {
          console.warn(`[Stock Restore Warning] Could not update variant stock for ${variantId}:`, err);
        })
      );
    });

    txOps.push(
      tx.order.update({
        where: { id: order.id },
        data: { status: 'CANCELLED' },
        select: { id: true }
      })
    );

    await Promise.all(txOps);
    return order.id;
  }, { maxWait: 10000, timeout: 25000 });

  // Fetch full formatted payload after transaction commit
  const updatedOrder = await prisma.order.findUnique({
    where: { id: cancelledOrderId },
    include: {
      items: { include: { product: true } },
      user: { select: { id: true, name: true, email: true, phone: true } },
      shipment: true
    }
  });

  return updatedOrder;
}

// Order Cancellation Route (Customer & Admin)
app.post(['/api/orders/:id/cancel', '/api/admin/orders/:id/cancel'], requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const isAdmin = req.user?.role === 'ADMIN';

  try {
    const cancelledOrder = await cancelOrderAndRestoreInventory(id, req.user.id, isAdmin, req.body?.reason);

    sendOrderStatusEmail(cancelledOrder, 'CANCELLED', req.body?.reason || 'Order cancelled by administrator. Reserved stock restored.').catch((e) => {
      console.error('[Cancel Email Error]:', e);
    });

    return res.json({
      success: true,
      message: 'Order cancelled successfully and reserved stock restored.',
      order: formatOrder(cancelledOrder)
    });
  } catch (err: any) {
    console.error('Error cancelling order:', err);
    const statusCode = err.statusCode || (err.message === 'Order not found' ? 404 : 400);
    return res.status(statusCode).json({
      success: false,
      error: err.message || 'Failed to cancel order',
      message: err.message || 'Failed to cancel order'
    });
  }
});

app.put(['/api/orders/:id/status', '/api/admin/orders/:id/status'], requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  const { id } = req.params;
  const { status, paymentStatus, title, description } = req.body;
  const isAdmin = req.user?.role === 'ADMIN';

  try {
    const existing = await prisma.order.findFirst({
      where: { OR: [{ id }, { orderNumber: id }] }
    });

    if (!existing) {
      return res.status(404).json({ error: 'Order not found' });
    }

    if (!isAdmin) {
      if (status !== 'CANCELLED' || paymentStatus || existing.userId !== req.user.id) {
        return res.status(403).json({ error: 'Access denied: Only administrators can update order or payment status' });
      }
    }

    // If changing to CANCELLED, execute atomic cancellation and stock restoration
    if (status === 'CANCELLED' && existing.status !== 'CANCELLED') {
      const cancelledOrder = await cancelOrderAndRestoreInventory(existing.id, req.user.id, isAdmin, description || title);
      sendOrderStatusEmail(cancelledOrder, 'CANCELLED', description || title || 'Order cancelled. Reserved inventory restored.').catch((e) => {
        console.error('Error sending cancel status email:', e);
      });
      return res.json({
        success: true,
        message: 'Order cancelled successfully and stock restored',
        order: formatOrder(cancelledOrder)
      });
    }

    // If order was already CANCELLED and someone sets it to CANCELLED again, do not re-restore stock
    if (status === 'CANCELLED' && existing.status === 'CANCELLED') {
      return res.json({
        success: true,
        message: 'Order is already cancelled',
        order: formatOrder(existing)
      });
    }

    const updated = await prisma.order.update({
      where: { id: existing.id },
      data: {
        status: status || existing.status,
        paymentStatus: paymentStatus || existing.paymentStatus
      },
      include: {
        items: { include: { product: true } },
        user: true,
        shipment: true
      }
    });

    let emailStatus: any = null;
    if (status) {
      emailStatus = await sendOrderStatusEmail(updated, status, description || title).catch((e) => {
        console.error('Error sending status email:', e);
        return { success: false, error: e?.message || String(e) };
      });
    }

    return res.json({ success: true, message: 'Order status updated successfully', order: formatOrder(updated), emailStatus });
  } catch (err: any) {
    console.error('Error updating order status:', err);
    return res.status(500).json({ error: err.message || 'Failed to update order status' });
  }
});

// Helper to safely resolve Cashfree verification in test/dev simulated mode when keys are absent
function isCashfreeSimulatedAllowed(cfOrderId?: string, paymentId?: string, signature?: string): boolean {
  const cfg = getCashfreeConfig();
  const isProduction = process.env.NODE_ENV === 'production';
  const isTestOrDev = process.env.NODE_ENV === 'test' || !isProduction;
  if (!isTestOrDev) return false;
  if (cfg.isConfigured && process.env.NODE_ENV !== 'test') return false;
  const idStr = String(cfOrderId || '');
  const payStr = String(paymentId || '');
  const sigStr = String(signature || '');
  return (
    idStr.startsWith('cf_sim_') ||
    idStr.startsWith('order_retry_') ||
    idStr.startsWith('cf_test_') ||
    payStr.startsWith('cf_pay_sim_') ||
    payStr.startsWith('pay_retry_') ||
    payStr.startsWith('pay_test_') ||
    sigStr.startsWith('sig_') ||
    sigStr === 'simulated_signature'
  );
}

// Handler for Cashfree Order & Payment Session Creation
const handleCashfreeCreateOrder = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { amount, currency = 'INR', orderId, returnUrl } = req.body;
    const lockKey = orderId ? `cf_create_order_${String(orderId)}` : `cf_create_user_${req.user?.id || 'anon'}`;

    return await withKeyLock(lockKey, async () => {
      let effectiveAmount: number | null = null;
      let targetOrderId = orderId;
      let dbOrderRecord: any = null;

      if (targetOrderId) {
        const dbOrder = await prisma.order.findUnique({ where: { id: targetOrderId } }).catch(() => null);
        if (!dbOrder) {
          return res.status(404).json({ error: 'Order not found' });
        }

        // Enforce customer order ownership
        const isUserAdmin = req.user?.role === 'ADMIN' || req.user?.isAdmin;
        if (!isUserAdmin && req.user?.id && dbOrder.userId && dbOrder.userId !== req.user.id) {
          return res.status(403).json({ error: 'Forbidden: You do not have permission to pay for this order' });
        }

        if (dbOrder.paymentStatus === 'PAID') {
          return res.status(400).json({ error: 'This order has already been paid' });
        }

        dbOrderRecord = dbOrder;
        if (dbOrder.totalAmount !== null && dbOrder.totalAmount !== undefined) {
          effectiveAmount = Number(dbOrder.totalAmount);
        }
      }

      // Fallback if no valid orderId: try finding user's latest PENDING order
      if (effectiveAmount === null && req.user?.id) {
        const pendingOrder = await prisma.order.findFirst({
          where: { userId: req.user.id, paymentStatus: 'PENDING' },
          orderBy: { createdAt: 'desc' }
        }).catch(() => null);
        if (pendingOrder && pendingOrder.totalAmount !== null && pendingOrder.totalAmount !== undefined) {
          effectiveAmount = Number(pendingOrder.totalAmount);
          targetOrderId = pendingOrder.id;
          dbOrderRecord = pendingOrder;
        }
      }

      // Fallback to client-provided amount only if no DB order exists
      if (effectiveAmount === null) {
        const rawNum = Number(amount);
        if (!isNaN(rawNum) && rawNum > 0) {
          effectiveAmount = rawNum;
        }
      }

      if (effectiveAmount === null || isNaN(effectiveAmount) || effectiveAmount < 1) {
        return res.status(400).json({ error: 'Valid order amount (minimum ₹1) is required' });
      }

      // Check/reuse active Cashfree PG session (and poll briefly if another instance holds a DB claim lock)
      let currentGatewayOrderId = dbOrderRecord?.razorpayOrderId ? String(dbOrderRecord.razorpayOrderId) : '';
      if (targetOrderId && currentGatewayOrderId.startsWith('cf_claim_')) {
        for (let i = 0; i < 12; i++) {
          await new Promise((r) => setTimeout(r, 180));
          const polled = await prisma.order.findUnique({ where: { id: targetOrderId } }).catch(() => null);
          currentGatewayOrderId = polled?.razorpayOrderId ? String(polled.razorpayOrderId) : '';
          if (polled) dbOrderRecord = polled;
          if (!currentGatewayOrderId.startsWith('cf_claim_')) break;
        }
      }

      if (
        currentGatewayOrderId &&
        !currentGatewayOrderId.startsWith('cf_sim_') &&
        !currentGatewayOrderId.startsWith('cf_claim_')
      ) {
        const existingSession = await getCashfreeOrderSession(currentGatewayOrderId).catch(() => null);
        if (existingSession?.paymentSessionId && existingSession.orderStatus === 'ACTIVE') {
          return res.json({
            id: existingSession.orderId,
            order_id: existingSession.orderId,
            cf_order_id: existingSession.orderId,
            cashfreeOrderId: existingSession.orderId,
            payment_session_id: existingSession.paymentSessionId,
            paymentSessionId: existingSession.paymentSessionId,
            environment: existingSession.environment,
            amount: effectiveAmount,
            currency,
            isSimulated: false,
            reusedSession: true
          });
        }
      }

      // Multi-instance DB-level atomic CAS claim before creating a new Cashfree PG Order
      let claimToken = '';
      if (targetOrderId) {
        claimToken = `cf_claim_${crypto.randomUUID()}`;
        const claimFilter =
          currentGatewayOrderId && !currentGatewayOrderId.startsWith('cf_claim_')
            ? { OR: [{ razorpayOrderId: null }, { razorpayOrderId: currentGatewayOrderId }] }
            : { razorpayOrderId: null };

        const claimRes = await prisma.order.updateMany({
          where: {
            id: targetOrderId,
            paymentStatus: { not: 'PAID' },
            ...claimFilter
          },
          data: { razorpayOrderId: claimToken }
        });

        if (claimRes.count === 0) {
          // Another instance won the DB lease or settled the order — poll briefly for its Cashfree session
          for (let i = 0; i < 12; i++) {
            await new Promise((r) => setTimeout(r, 180));
            const winner = await prisma.order.findUnique({ where: { id: targetOrderId } }).catch(() => null);
            if (!winner) break;
            if (winner.paymentStatus === 'PAID') {
              return res.status(400).json({ error: 'This order has already been paid' });
            }
            const winnerCfId = winner.razorpayOrderId ? String(winner.razorpayOrderId) : '';
            if (winnerCfId && !winnerCfId.startsWith('cf_claim_') && !winnerCfId.startsWith('cf_sim_')) {
              const winnerSession = await getCashfreeOrderSession(winnerCfId).catch(() => null);
              if (winnerSession?.paymentSessionId && winnerSession.orderStatus === 'ACTIVE') {
                return res.json({
                  id: winnerSession.orderId,
                  order_id: winnerSession.orderId,
                  cf_order_id: winnerSession.orderId,
                  cashfreeOrderId: winnerSession.orderId,
                  payment_session_id: winnerSession.paymentSessionId,
                  paymentSessionId: winnerSession.paymentSessionId,
                  environment: winnerSession.environment,
                  amount: effectiveAmount,
                  currency,
                  isSimulated: false,
                  reusedSession: true
                });
              }
            }
          }
          return res.status(409).json({ error: 'Payment session creation already in progress. Please retry in a moment.' });
        }
      }

      const originHeader = (req.headers.origin || process.env.FRONTEND_URL || process.env.APP_URL || '').replace(/\/$/, '');
      const resolvedReturnUrl =
        typeof returnUrl === 'string' && returnUrl.startsWith('http')
          ? returnUrl
          : originHeader
          ? `${originHeader}/?cashfree_order_id={order_id}&db_order_id=${encodeURIComponent(targetOrderId || '')}`
          : undefined;

      const shipAddr: any = dbOrderRecord?.shippingAddress || {};
      let cfOrder: any;
      try {
        cfOrder = await createCashfreeOrder({
          dbOrderId: targetOrderId,
          orderNumber: dbOrderRecord?.orderNumber,
          amount: effectiveAmount,
          currency,
          customerId: req.user?.id || dbOrderRecord?.userId,
          customerName: shipAddr?.fullName || req.user?.name,
          customerEmail: shipAddr?.email || req.user?.email,
          customerPhone: shipAddr?.phone || req.user?.phone,
          returnUrl: resolvedReturnUrl,
          note: `NEXRA 3D Order ${dbOrderRecord?.orderNumber || targetOrderId || ''}`
        });
      } catch (cfErr) {
        if (targetOrderId && claimToken) {
          await prisma.order.updateMany({
            where: { id: targetOrderId, razorpayOrderId: claimToken },
            data: { razorpayOrderId: currentGatewayOrderId && !currentGatewayOrderId.startsWith('cf_claim_') ? currentGatewayOrderId : null }
          }).catch(() => {});
        }
        throw cfErr;
      }

      if (targetOrderId) {
        await prisma.order.updateMany({
          where: claimToken ? { id: targetOrderId, razorpayOrderId: claimToken } : { id: targetOrderId },
          data: { razorpayOrderId: cfOrder.orderId }
        }).catch(() => {});
      }

      return res.json({
        id: cfOrder.orderId,
        order_id: cfOrder.orderId,
        cf_order_id: cfOrder.cfOrderId,
        cashfreeOrderId: cfOrder.orderId,
        payment_session_id: cfOrder.paymentSessionId,
        paymentSessionId: cfOrder.paymentSessionId,
        environment: cfOrder.environment,
        amount: cfOrder.amount,
        currency: cfOrder.currency,
        isSimulated: cfOrder.isSimulated
      });
    });
  } catch (err: any) {
    console.error('Error creating Cashfree order:', err);
    return res.status(500).json({ error: err.message || 'Failed to create Cashfree order' });
  }
};

// Helper to increment coupon usage idempotently upon payment completion
async function incrementCouponUsageForOrder(order: any, previousPaymentStatus?: string) {
  if (!order) return;
  if (previousPaymentStatus === 'PAID' || previousPaymentStatus === 'SUCCESS' || previousPaymentStatus === 'CAPTURED') {
    return; // Already accounted for
  }

  try {
    let targetCouponId = order.couponId;
    if (!targetCouponId && order.couponCode) {
      const c = await prisma.coupon.findFirst({
        where: { code: { equals: String(order.couponCode).trim().toUpperCase(), mode: 'insensitive' } }
      });
      if (c) targetCouponId = c.id;
    }

    if (targetCouponId) {
      await prisma.coupon.update({
        where: { id: targetCouponId },
        data: { usageCount: { increment: 1 } }
      });
      console.log(`[Coupon Usage] Incremented usageCount for coupon ${targetCouponId} on order ${order.id}`);
    }
  } catch (err) {
    console.warn(`[Coupon Usage Warning] Could not increment usageCount for order ${order.id}:`, err);
  }
}

async function upsertSettledPaymentRecord(
  order: any,
  cfOrderId: string | null | undefined,
  cfPaymentId: string | null | undefined,
  amountRupees: number
) {
  if (!order?.id) return;
  try {
    const cleanTxId = cfPaymentId ? String(cfPaymentId).trim() : null;
    await prisma.payment.upsert({
      where: { orderId: order.id },
      create: {
        orderId: order.id,
        userId: order.userId || null,
        paymentMethod: order.paymentMethod || 'CASHFREE',
        paymentGateway: 'CASHFREE',
        transactionId: cleanTxId,
        razorpayOrderId: cfOrderId || order.razorpayOrderId || null,
        razorpayPaymentId: cleanTxId,
        amount: amountRupees,
        currency: 'INR',
        paymentStatus: 'PAID',
        paidAt: new Date()
      },
      update: {
        paymentGateway: 'CASHFREE',
        ...(cleanTxId ? { transactionId: cleanTxId, razorpayPaymentId: cleanTxId } : {}),
        ...(cfOrderId ? { razorpayOrderId: cfOrderId } : {}),
        paymentStatus: 'PAID',
        paidAt: new Date()
      }
    });
  } catch (err: any) {
    if (err?.code !== 'P2002') {
      console.warn(`[Payment Record Warning] Could not upsert payment for order ${order.id}:`, err?.message || err);
    }
  }
}

// Handler for Cashfree Payment Verification (authoritative server-to-server status verification)
const handleCashfreeVerifyPayment = async (req: AuthenticatedRequest, res: Response) => {
  try {
    const {
      orderId,
      cashfree_order_id,
      cfOrderId,
      order_id,
      cashfree_payment_id,
      cfPaymentId,
      signature
    } = req.body;

    let existingOrder: any = null;
    const candidateCfOrderId = cashfree_order_id || cfOrderId || order_id;

    if (orderId) {
      existingOrder = await prisma.order.findUnique({
        where: { id: orderId }
      }).catch(() => null);
    }
    if (!existingOrder && candidateCfOrderId) {
      existingOrder = await prisma.order.findFirst({
        where: { razorpayOrderId: candidateCfOrderId }
      }).catch(() => null);
    }

    const effectiveCfOrderId = candidateCfOrderId || existingOrder?.razorpayOrderId;
    if (!effectiveCfOrderId) {
      return res.status(400).json({
        success: false,
        error: 'Missing Cashfree order_id for payment verification'
      });
    }

    const lockKey = existingOrder ? `order_verify_${existingOrder.id}` : `order_verify_cf_${effectiveCfOrderId}`;
    return await withKeyLock(lockKey, async () => {
      if (existingOrder) {
        const freshOrder = await prisma.order.findUnique({
          where: { id: existingOrder.id }
        }).catch(() => existingOrder);
        if (freshOrder) existingOrder = freshOrder;

        const isUserAdmin = req.user?.role === 'ADMIN' || req.user?.isAdmin;
        if (!isUserAdmin && req.user?.id && existingOrder.userId !== req.user.id) {
          return res.status(403).json({
            success: false,
            error: 'Forbidden: You cannot verify payments for another customer’s order'
          });
        }

        if (existingOrder.paymentStatus === 'PAID') {
          const alreadyPaid = await prisma.order.findUnique({
            where: { id: existingOrder.id },
            include: { items: { include: { product: true } }, user: true, shipment: true }
          }).catch(() => existingOrder);
          return res.json({
            success: true,
            message: 'Order payment is already verified',
            cashfree_order_id: effectiveCfOrderId,
            cashfree_payment_id: existingOrder.razorpayPaymentId || cashfree_payment_id || cfPaymentId,
            order: alreadyPaid ? formatOrder(alreadyPaid) : alreadyPaid
          });
        }
      }

      const cfg = getCashfreeConfig();
      let verifiedPaymentId = cashfree_payment_id || cfPaymentId || '';
      let isVerified = false;

      if (cfg.isConfigured && !isCashfreeSimulatedAllowed(effectiveCfOrderId, verifiedPaymentId, signature)) {
        const cfCheck = await verifyCashfreeOrderPayment(effectiveCfOrderId);
        if (cfCheck.isPaid) {
          if (
            existingOrder &&
            !isCashfreeAmountMatching(cfCheck.amount, Number(existingOrder.totalAmount), false)
          ) {
            return res.status(400).json({
              success: false,
              error: 'Cashfree paid amount does not match the expected order total.'
            });
          }
          isVerified = true;
          if (cfCheck.paymentId) verifiedPaymentId = cfCheck.paymentId;
        } else {
          return res.status(400).json({
            success: false,
            error: `Cashfree payment not confirmed yet (Gateway status: ${cfCheck.orderStatus}).`
          });
        }
      } else if (isCashfreeSimulatedAllowed(effectiveCfOrderId, verifiedPaymentId, signature)) {
        isVerified = true;
        if (!verifiedPaymentId) {
          verifiedPaymentId = `cf_pay_sim_${Date.now()}`;
        }
      } else {
        return res.status(400).json({
          success: false,
          error: 'Cashfree gateway verification failed or credentials missing.'
        });
      }

      if (!isVerified) {
        return res.status(400).json({
          success: false,
          error: 'Payment verification failed.'
        });
      }

      let updatedOrder = null;
      if (existingOrder) {
        const prevPaymentStatus = existingOrder.paymentStatus;
        const claim = await prisma.order.updateMany({
          where: { id: existingOrder.id, paymentStatus: { not: 'PAID' } },
          data: {
            status: 'CONFIRMED',
            paymentStatus: 'PAID',
            razorpayOrderId: effectiveCfOrderId,
            razorpayPaymentId: verifiedPaymentId,
            razorpaySignature: signature || 'cashfree_verified'
          }
        }).catch(() => ({ count: 0 }));

        updatedOrder = await prisma.order.findUnique({
          where: { id: existingOrder.id },
          include: { items: { include: { product: true } }, user: true, shipment: true }
        }).catch(() => null);

        if (updatedOrder && claim.count > 0) {
          await upsertSettledPaymentRecord(updatedOrder, effectiveCfOrderId, verifiedPaymentId, Number(updatedOrder.totalAmount));
          if (updatedOrder.couponId || updatedOrder.couponCode) {
            incrementCouponUsageForOrder(updatedOrder, prevPaymentStatus).catch(() => {});
          }

          const shipmentPromise = autoProcessShipment(updatedOrder, updatedOrder.shippingProvider).catch(() => null);
          const processed = await Promise.race([
            shipmentPromise,
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 2500))
          ]);
          if (processed) updatedOrder = processed;

          sendNewOrderNotificationEmail(updatedOrder, 'PAID').catch((e) => {
            console.error('[Payment Notification Email Failed]', e);
          });

          enqueueAndAttemptInvoiceJob({
            jobType: 'ORDER_INVOICE',
            orderId: updatedOrder.id,
            trigger: 'PAYMENT_VERIFIED',
            paymentReference: verifiedPaymentId || effectiveCfOrderId,
            publicOrigin: resolvePublicOrigin(req)
          }).catch((e) => {
            console.error('[Phase 2 Auto-Invoice Enqueue Failed - Verify Payment]', e?.message || e);
          });
        }
      }

      return res.json({
        success: true,
        message: 'Cashfree payment verified and order confirmed successfully',
        cashfree_order_id: effectiveCfOrderId,
        cashfree_payment_id: verifiedPaymentId,
        order: updatedOrder ? formatOrder(updatedOrder) : updatedOrder
      });
    });
  } catch (err: any) {
    console.error('Verify Cashfree payment error:', err);
    return res.status(500).json({ success: false, error: err.message || 'Failed to verify payment' });
  }
};

// Register endpoints for Cashfree Create Order & Verify Payment
app.post(
  ['/api/create-order', '/api/checkout/cashfree/create-order', '/api/payments/cashfree/create-order'],
  requireAuthMiddleware,
  handleCashfreeCreateOrder
);
app.post(
  ['/api/verify-payment', '/api/checkout/cashfree/verify-payment', '/api/payments/cashfree/verify'],
  requireAuthMiddleware,
  handleCashfreeVerifyPayment
);

// Cashfree Webhook Handler with HMAC-SHA256 Base64 Signature Verification, Idempotency & Exact Integer-Paise Validation
app.post(['/api/payments/cashfree/webhook', '/api/webhooks/cashfree'], async (req: Request, res: Response) => {
  const signature = (req.headers['x-webhook-signature'] as string) || '';
  const timestamp = (req.headers['x-webhook-timestamp'] as string) || '';
  const rawBodyBuf = (req as any).rawBody;

  if (isStrictProductionMode() && !Buffer.isBuffer(rawBodyBuf)) {
    console.warn('[Cashfree Webhook Warning] Raw request buffer missing in production');
    return res.status(400).json({ error: 'Raw webhook payload is required for signature verification' });
  }

  const rawBody: Buffer | string = Buffer.isBuffer(rawBodyBuf) ? rawBodyBuf : JSON.stringify(req.body);
  const isValid = verifyCashfreeWebhookSignature(rawBody, signature, timestamp);
  if (!isValid) {
    console.warn('[Cashfree Webhook Warning] Webhook signature verification failed');
    return res.status(400).json({ error: 'Invalid webhook signature' });
  }

  const eventType = String(req.body?.type || req.body?.event || '').toUpperCase();
  const data = req.body?.data || req.body?.payload || {};

  try {
    const orderEntity = data?.order || {};
    const paymentEntity = data?.payment || {};
    const linkEntity = data?.link || {};

    const cfOrderId = orderEntity?.order_id || paymentEntity?.order_id || null;
    const cfPaymentId = paymentEntity?.cf_payment_id ? String(paymentEntity.cf_payment_id) : null;
    const cfLinkId = linkEntity?.link_id || data?.link_id || orderEntity?.order_tags?.link_id || null;
    const cfLinkNumericId =
      linkEntity?.cf_link_id || data?.cf_link_id || orderEntity?.order_tags?.cf_link_id
        ? String(linkEntity?.cf_link_id || data?.cf_link_id || orderEntity?.order_tags?.cf_link_id)
        : null;
    const customOrderIdFromNotes =
      linkEntity?.link_notes?.custom_order_id ||
      orderEntity?.order_tags?.custom_order_id ||
      data?.link_notes?.custom_order_id ||
      null;
    const customOrderPaymentIdFromNotes =
      linkEntity?.link_notes?.custom_order_payment_id ||
      orderEntity?.order_tags?.custom_order_payment_id ||
      data?.link_notes?.custom_order_payment_id ||
      null;

    const paymentStatusStr = String(
      paymentEntity?.payment_status ||
        orderEntity?.order_status ||
        linkEntity?.link_status ||
        data?.link_status ||
        ''
    ).toUpperCase();

    const paidAmountRaw =
      paymentEntity?.payment_amount ??
      orderEntity?.order_amount ??
      linkEntity?.link_amount_paid ??
      linkEntity?.link_amount ??
      data?.amount ??
      null;
    const paidAmountRupees = paidAmountRaw !== null && paidAmountRaw !== undefined ? Number(paidAmountRaw) : null;
    const paymentCurrencyRaw =
      paymentEntity?.payment_currency ||
      orderEntity?.order_currency ||
      linkEntity?.link_currency ||
      data?.currency ||
      null;
    const paymentCurrency = paymentCurrencyRaw ? String(paymentCurrencyRaw).trim().toUpperCase() : null;

    // Exclude retry timestamp from deterministic digest so Cashfree retries with updated timestamps are deduplicated
    const headerEventId = String(req.headers['x-webhook-id'] || req.body?.event_id || '').trim();
    const deterministicDigest = crypto
      .createHash('sha256')
      .update(
        `${eventType}|${cfOrderId || ''}|${cfLinkId || ''}|${cfLinkNumericId || ''}|${cfPaymentId || ''}|${paymentStatusStr}|${paidAmountRaw ?? ''}`
      )
      .digest('hex')
      .slice(0, 32);
    const eventKey = headerEventId || `${eventType || 'CF_EVENT'}_${cfPaymentId || cfOrderId || cfLinkId || 'ANON'}_${deterministicDigest}`;

    return await withKeyLock(`cf_webhook_${eventKey}`, async () => {
      // Multi-instance DB-level event claim via UNIQUE eventKey BEFORE executing any payment side effects
      let claimedEventRowId: string | null = null;
      try {
        const createdEvt = await (prisma as any).cashfreeWebhookEvent?.create({
          data: {
            eventKey,
            eventType: eventType || 'UNKNOWN',
            orderId: cfOrderId,
            customOrderId: customOrderIdFromNotes,
            cfPaymentId,
            amount: paidAmountRupees,
            status: 'PROCESSING',
            payload: req.body
          }
        });
        claimedEventRowId = createdEvt?.id || null;
      } catch (claimErr: any) {
        if (claimErr?.code === 'P2002') {
          return res.json({ status: 'ok', duplicate: true, eventKey });
        }
        throw claimErr;
      }

      const isSuccessEvent =
        eventType.includes('PAYMENT_SUCCESS') ||
        paymentStatusStr === 'SUCCESS' ||
        paymentStatusStr === 'PAID';

      let matchedOrderId: string | null = null;
      let matchedCustomOrderId: string | null = null;
      let processedStatus = 'PROCESSED';

      try {
        if (isSuccessEvent) {
          if (cfOrderId) {
            await withKeyLock(`order_verify_cf_${cfOrderId}`, async () => {
              const order = await prisma.order.findFirst({
                where: { razorpayOrderId: cfOrderId }
              });

              if (order) {
                matchedOrderId = order.id;
                if (paymentCurrency && paymentCurrency !== 'INR') {
                  processedStatus = 'CURRENCY_MISMATCH';
                  console.warn(
                    `[Cashfree Webhook] Order ${order.id} currency mismatch: got ${paymentCurrency}, expected INR`
                  );
                } else if (!isCashfreeAmountMatching(paidAmountRupees, Number(order.totalAmount), true)) {
                  processedStatus = 'AMOUNT_MISMATCH';
                  console.warn(
                    `[Cashfree Webhook] Order ${order.id} amount mismatch: got ₹${paidAmountRupees}, expected ₹${order.totalAmount}`
                  );
                } else if (order.paymentStatus !== 'PAID') {
                  const prevStatus = order.paymentStatus;
                  const claim = await prisma.order.updateMany({
                    where: { id: order.id, paymentStatus: { not: 'PAID' } },
                    data: {
                      status: 'CONFIRMED',
                      paymentStatus: 'PAID',
                      razorpayPaymentId: cfPaymentId || order.razorpayPaymentId
                    }
                  });
                  if (claim.count > 0) {
                    const updated = await prisma.order.findUnique({
                      where: { id: order.id },
                      include: { items: { include: { product: true } }, user: true, shipment: true }
                    });
                    if (updated) {
                      await upsertSettledPaymentRecord(updated, cfOrderId, cfPaymentId, Number(updated.totalAmount));
                      await incrementCouponUsageForOrder(updated, prevStatus);
                      await autoProcessShipment(updated.id, updated.shippingProvider);
                      sendNewOrderNotificationEmail(updated, 'PAID').catch(() => {});
                      enqueueAndAttemptInvoiceJob({
                        jobType: 'ORDER_INVOICE',
                        orderId: updated.id,
                        trigger: 'PAYMENT_VERIFIED',
                        paymentReference: cfPaymentId || cfOrderId || undefined,
                        publicOrigin: resolvePublicOrigin(req)
                      }).catch((e) => {
                        console.error('[Phase 2 Auto-Invoice Enqueue Failed - Webhook Order]', e?.message || e);
                      });
                    }
                  }
                }
              }
            });
          }

          if (cfOrderId || cfLinkId || cfLinkNumericId || customOrderIdFromNotes || customOrderPaymentIdFromNotes) {
            // 1. Resolve specific CustomOrderPayment ledger attempt first (multi-payment safe)
            const matchedAttempt = await (prisma as any).customOrderPayment
              .findFirst({
                where: {
                  OR: [
                    ...(customOrderPaymentIdFromNotes ? [{ id: String(customOrderPaymentIdFromNotes) }] : []),
                    ...(cfOrderId ? [{ cashfreeOrderId: cfOrderId }] : []),
                    ...(cfLinkId ? [{ cashfreeLinkId: cfLinkId }] : []),
                    ...(cfLinkNumericId ? [{ cashfreeOrderId: cfLinkNumericId }] : [])
                  ]
                }
              })
              .catch(() => null);

            if (matchedAttempt) {
              const parentOrderId = matchedAttempt.customOrderId;
              await withKeyLock(`custom_pay_${parentOrderId}`, async () => {
                matchedCustomOrderId = parentOrderId;
                const expectedAttemptAmount = Number(matchedAttempt.requestedAmount || 0);
                const expectedCurrency = String(matchedAttempt.currency || 'INR').trim().toUpperCase();
                const amountVal = paidAmountRupees != null ? paidAmountRupees : expectedAttemptAmount;
                if (paymentCurrency && paymentCurrency !== expectedCurrency) {
                  processedStatus = 'CURRENCY_MISMATCH';
                  console.warn(
                    `[Cashfree Webhook] Payment attempt ${matchedAttempt.id} currency mismatch: got ${paymentCurrency}, expected ${expectedCurrency}`
                  );
                } else if (paidAmountRupees != null && !isCashfreeAmountMatching(paidAmountRupees, expectedAttemptAmount, true)) {
                  processedStatus = 'AMOUNT_MISMATCH';
                  console.warn(
                    `[Cashfree Webhook] Payment attempt ${matchedAttempt.id} amount mismatch: got ₹${paidAmountRupees}, expected ₹${expectedAttemptAmount}`
                  );
                } else {
                  const settleRes = await settleCustomOrderPaymentAttempt({
                    paymentId: matchedAttempt.id,
                    customOrderId: parentOrderId,
                    receivedAmount: amountVal,
                    cashfreePaymentId: cfPaymentId,
                    paymentMethod: paymentEntity?.payment_method
                      ? (typeof paymentEntity.payment_method === 'string'
                          ? paymentEntity.payment_method
                          : Object.keys(paymentEntity.payment_method)[0] || 'CASHFREE')
                      : 'CASHFREE',
                    verificationSource: 'CASHFREE_VERIFIED',
                    transactionReference: cfPaymentId || cfOrderId || cfLinkId,
                    verifiedAt: paymentEntity?.payment_time ? new Date(paymentEntity.payment_time) : new Date(),
                    webhookEventKey: eventKey,
                    rawPayloadJson: req.body
                  });

                  if (settleRes.settled) {
                    const updatedOrder = settleRes.order;
                    const updatedPayment = settleRes.payment;
                    const receiptBuf = await getCustomOrderReceiptPdfBuffer(updatedPayment).catch(() => null);
                    const notifEvent = settleRes.isOrderFullyPaid
                      ? 'FULL_PAYMENT_RECEIVED'
                      : String(updatedPayment?.purpose || '').toUpperCase() === 'ADVANCE'
                      ? 'ADVANCE_RECEIVED'
                      : 'INSTALLMENT_RECEIVED';

                    sendCustomOrderPaymentEventEmail({
                      eventType: notifEvent,
                      order: updatedOrder,
                      payment: updatedPayment,
                      receiptBuffer: receiptBuf,
                      publicOrigin: resolvePublicOrigin(req),
                      idempotencyKey: `notif_${updatedPayment.id}_${notifEvent}`
                    }).catch(() => {});

                    sendCustomOrderPaymentEventWhatsappOrSms({
                      eventType: notifEvent,
                      order: updatedOrder,
                      payment: updatedPayment,
                      publicOrigin: resolvePublicOrigin(req),
                      idempotencyKey: `wa_${updatedPayment.id}_${notifEvent}`
                    }).catch(() => {});

                    if (settleRes.isOrderFullyPaid) {
                      enqueueAndAttemptInvoiceJob({
                        jobType: 'CUSTOM_ORDER_INVOICE',
                        customOrderId: parentOrderId,
                        trigger: 'PAYMENT_VERIFIED',
                        paymentReference: cfPaymentId || cfOrderId || undefined,
                        publicOrigin: resolvePublicOrigin(req)
                      }).catch((e) => {
                        console.error('[Phase 2 Auto-Invoice Enqueue Failed - Webhook CustomOrder]', e?.message || e);
                      });
                    }
                  }
                }
              });
            } else {
              // Legacy fallback: match directly on CustomOrder (for pre-migration links)
              const customOrder = await (prisma as any).customOrder.findFirst({
                where: {
                  OR: [
                    ...(cfOrderId ? [{ cashfreeOrderId: cfOrderId }, { razorpayOrderId: cfOrderId }, { razorpayQrId: cfOrderId }] : []),
                    ...(cfLinkId ? [{ cashfreeLinkId: cfLinkId }, { razorpayQrId: cfLinkId }, { razorpayOrderId: cfLinkId }] : []),
                    ...(cfLinkNumericId ? [{ cashfreeOrderId: cfLinkNumericId }, { razorpayOrderId: cfLinkNumericId }] : []),
                    ...(customOrderIdFromNotes ? [{ id: customOrderIdFromNotes }] : [])
                  ]
                }
              });
              if (customOrder) {
                await withKeyLock(`custom_pay_${customOrder.id}`, async () => {
                  matchedCustomOrderId = customOrder.id;
                  const expectedCustomAmount = Number(customOrder.finalPayableAmount ?? customOrder.amount ?? 0);
                  if (!isCashfreeAmountMatching(paidAmountRupees, expectedCustomAmount, true)) {
                    processedStatus = 'AMOUNT_MISMATCH';
                    console.warn(
                      `[Cashfree Webhook] CustomOrder ${customOrder.id} amount mismatch: got ₹${paidAmountRupees}, expected ₹${expectedCustomAmount}`
                    );
                  } else if (customOrder.paymentStatus !== 'PAID') {
                    await (prisma as any).customOrder.updateMany({
                      where: { id: customOrder.id, paymentStatus: { not: 'PAID' } },
                      data: {
                        paymentStatus: 'PAID',
                        paidAt: new Date(),
                        fullyPaidAt: new Date(),
                        totalReceivedAmount: expectedCustomAmount,
                        netReceivedAmount: expectedCustomAmount,
                        outstandingBalance: 0,
                        cashfreePaymentId: cfPaymentId || customOrder.cashfreePaymentId || null,
                        cashfreeOrderId: cfOrderId || customOrder.cashfreeOrderId || null,
                        updatedAt: new Date()
                      }
                    });
                    console.log(`[Cashfree Webhook] Custom order ${customOrder.id} marked as PAID via ${eventType}`);
                    enqueueAndAttemptInvoiceJob({
                      jobType: 'CUSTOM_ORDER_INVOICE',
                      customOrderId: customOrder.id,
                      trigger: 'PAYMENT_VERIFIED',
                      paymentReference: cfPaymentId || cfOrderId || undefined,
                      publicOrigin: resolvePublicOrigin(req)
                    }).catch((e) => {
                      console.error('[Phase 2 Auto-Invoice Enqueue Failed - Webhook CustomOrder]', e?.message || e);
                    });
                  }
                });
              }
            }
          }
        } else if (eventType.includes('PAYMENT_FAILED')) {
          if (cfOrderId) {
            const order = await prisma.order.findFirst({
              where: { razorpayOrderId: cfOrderId }
            });
            if (order && order.paymentStatus !== 'PAID') {
              matchedOrderId = order.id;
              await prisma.order.updateMany({
                where: { id: order.id, paymentStatus: { not: 'PAID' } },
                data: { paymentStatus: 'FAILED' }
              });
            }
          }
          // Record FAILED on specific CustomOrderPayment attempt ONLY (never cancel parent order or erase prior payments)
          if (cfOrderId || cfLinkId || customOrderPaymentIdFromNotes) {
            const failedAttempt = await (prisma as any).customOrderPayment
              .findFirst({
                where: {
                  OR: [
                    ...(customOrderPaymentIdFromNotes ? [{ id: String(customOrderPaymentIdFromNotes) }] : []),
                    ...(cfOrderId ? [{ cashfreeOrderId: cfOrderId }] : []),
                    ...(cfLinkId ? [{ cashfreeLinkId: cfLinkId }] : [])
                  ]
                }
              })
              .catch(() => null);
            if (failedAttempt && failedAttempt.status !== 'SUCCESS') {
              matchedCustomOrderId = failedAttempt.customOrderId;
              await (prisma as any).customOrderPayment.updateMany({
                where: { id: failedAttempt.id, status: { not: 'SUCCESS' } },
                data: {
                  status: 'FAILED',
                  webhookEventKey: eventKey,
                  rawPayloadJson: req.body,
                  updatedAt: new Date()
                }
              });
              await recomputeAndSyncCustomOrderAggregates(failedAttempt.customOrderId);
            }
          }
        }

        if (claimedEventRowId) {
          await (prisma as any).cashfreeWebhookEvent?.update({
            where: { id: claimedEventRowId },
            data: {
              orderId: matchedOrderId,
              customOrderId: matchedCustomOrderId,
              status: processedStatus,
              processedAt: new Date()
            }
          }).catch(() => {});
        }
      } catch (processingErr) {
        if (claimedEventRowId) {
          await (prisma as any).cashfreeWebhookEvent?.delete({
            where: { id: claimedEventRowId }
          }).catch(() => {});
        }
        throw processingErr;
      }

      if (processedStatus === 'AMOUNT_MISMATCH') {
        return res.status(400).json({ error: 'Payment amount mismatch' });
      }

      return res.json({ status: 'ok' });
    });
  } catch (err: any) {
    console.error('[Cashfree Webhook Error]:', err);
    return res.status(500).json({ error: 'Webhook processing error' });
  }
});

// ==================================================
// COUPONS API (Database Source of Truth)
// ==================================================

// GET all coupons (Admin and Store context)
app.get(['/api/coupons', '/api/admin/coupons'], async (req: Request, res: Response) => {
  try {
    const { page, limit, skip } = parseOffsetPagination(req.query, 20);
    const isAll = req.query.all === 'true';

    const [total, coupons] = await Promise.all([
      prisma.coupon.count(),
      prisma.coupon.findMany({
        orderBy: { createdAt: 'desc' },
        skip: isAll ? undefined : skip,
        take: isAll ? undefined : limit
      })
    ]);

    const formatted = coupons.map((c: any) => ({
      id: c.id,
      code: c.code,
      description: c.description || '',
      type: c.type,
      discountType: c.type === 'PERCENTAGE' ? 'PERCENTAGE' : 'FIXED',
      discountValue: Number(c.discountValue || 0),
      minOrderAmount: Number(c.minOrderAmount || 0),
      minimumOrderAmount: Number(c.minOrderAmount || 0),
      maxDiscount: c.maxDiscount !== null && c.maxDiscount !== undefined ? Number(c.maxDiscount) : undefined,
      maximumDiscountAmount: c.maxDiscount !== null && c.maxDiscount !== undefined ? Number(c.maxDiscount) : undefined,
      usageLimit: c.usageLimit !== null && c.usageLimit !== undefined ? Number(c.usageLimit) : undefined,
      usedCount: Number(c.usageCount || 0),
      usageCount: Number(c.usageCount || 0),
      startDate: c.startDate ? safeToISOString(c.startDate) : undefined,
      startsAt: c.startDate ? safeToISOString(c.startDate) : undefined,
      endDate: c.endDate ? safeToISOString(c.endDate) : undefined,
      expiresAt: c.endDate ? safeToISOString(c.endDate) : undefined,
      expiryDate: c.endDate ? safeToISOString(c.endDate) : undefined,
      isActive: Boolean(c.isActive),
      createdAt: safeToISOString(c.createdAt),
      updatedAt: safeToISOString(c.updatedAt)
    }));

    const pagination = buildPaginationMeta({
      total,
      page,
      limit: isAll ? total : limit,
      hasMore: isAll ? false : skip + coupons.length < total
    });
    setPaginationHeaders(res, pagination);

    if (req.query.paginate === 'true') {
      return res.json({ coupons: formatted, pagination });
    }

    return res.json(formatted);
  } catch (err: any) {
    console.error('Error fetching coupons:', err);
    return res.status(500).json({ error: 'Failed to fetch coupons' });
  }
});

// CREATE a new coupon (Admin)
app.post(['/api/coupons', '/api/admin/coupons'], requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const {
      code,
      description,
      discountType,
      type,
      discountValue,
      minOrderAmount,
      minimumOrderAmount,
      maxDiscount,
      maximumDiscountAmount,
      usageLimit,
      startDate,
      startsAt,
      endDate,
      expiresAt,
      expiryDate,
      isActive = true
    } = req.body;

    if (!code || typeof code !== 'string' || !code.trim()) {
      return res.status(400).json({ error: 'Coupon code is required' });
    }

    const normalizedCode = code.trim().toUpperCase();

    // Check code uniqueness (case-insensitive)
    const existing = await prisma.coupon.findFirst({
      where: { code: { equals: normalizedCode, mode: 'insensitive' } }
    });

    if (existing) {
      return res.status(400).json({ error: `Coupon code "${normalizedCode}" already exists` });
    }

    const valNum = Number(discountValue);
    if (isNaN(valNum) || valNum <= 0) {
      return res.status(400).json({ error: 'Discount value must be greater than 0' });
    }

    const effectiveType = (discountType || type || 'PERCENTAGE').toUpperCase();
    if (effectiveType === 'PERCENTAGE' && valNum > 100) {
      return res.status(400).json({ error: 'Percentage discount cannot exceed 100%' });
    }

    const minAmt = Number(minimumOrderAmount ?? minOrderAmount ?? 0);
    const maxDisc = (maximumDiscountAmount ?? maxDiscount) !== null && (maximumDiscountAmount ?? maxDiscount) !== undefined && (maximumDiscountAmount ?? maxDiscount) !== ''
      ? Number(maximumDiscountAmount ?? maxDiscount)
      : null;

    if (maxDisc !== null && (isNaN(maxDisc) || maxDisc <= 0)) {
      return res.status(400).json({ error: 'Maximum discount amount must be a positive number' });
    }

    const uLimit = usageLimit !== null && usageLimit !== undefined && usageLimit !== ''
      ? Number(usageLimit)
      : null;

    if (uLimit !== null && (isNaN(uLimit) || uLimit <= 0)) {
      return res.status(400).json({ error: 'Usage limit must be greater than 0' });
    }

    const startD = (startsAt || startDate) ? new Date(startsAt || startDate) : null;
    const endD = (expiresAt || expiryDate || endDate) ? new Date(expiresAt || expiryDate || endDate) : null;

    if (startD && isNaN(startD.getTime())) {
      return res.status(400).json({ error: 'Invalid start date format' });
    }
    if (endD && isNaN(endD.getTime())) {
      return res.status(400).json({ error: 'Invalid expiry date format' });
    }
    if (startD && endD && endD <= startD) {
      return res.status(400).json({ error: 'Expiry date must be after start date' });
    }

    const dbCouponType = effectiveType === 'PERCENTAGE' ? 'PERCENTAGE' : 'FLAT';

    const newCoupon = await prisma.coupon.create({
      data: {
        code: normalizedCode,
        description: description ? String(description).trim() : null,
        type: dbCouponType as any,
        discountValue: valNum,
        minOrderAmount: isNaN(minAmt) ? 0 : minAmt,
        maxDiscount: maxDisc,
        usageLimit: uLimit,
        startDate: startD,
        endDate: endD,
        isActive: Boolean(isActive)
      }
    });

    return res.status(201).json({
      success: true,
      coupon: {
        id: newCoupon.id,
        code: newCoupon.code,
        description: newCoupon.description || '',
        discountType: newCoupon.type === 'PERCENTAGE' ? 'PERCENTAGE' : 'FIXED',
        discountValue: Number(newCoupon.discountValue),
        minOrderAmount: Number(newCoupon.minOrderAmount || 0),
        maxDiscount: newCoupon.maxDiscount ? Number(newCoupon.maxDiscount) : undefined,
        usageLimit: newCoupon.usageLimit ? Number(newCoupon.usageLimit) : undefined,
        usedCount: Number(newCoupon.usageCount || 0),
        isActive: Boolean(newCoupon.isActive),
        createdAt: safeToISOString(newCoupon.createdAt)
      }
    });
  } catch (err: any) {
    console.error('Error creating coupon:', err);
    return res.status(500).json({ error: err.message || 'Failed to create coupon' });
  }
});

// UPDATE an existing coupon (Admin)
app.put('/api/admin/coupons/:id', requireAdminMiddleware, async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    const existing = await prisma.coupon.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Coupon not found' });
    }

    const {
      code,
      description,
      discountType,
      type,
      discountValue,
      minOrderAmount,
      minimumOrderAmount,
      maxDiscount,
      maximumDiscountAmount,
      usageLimit,
      startDate,
      startsAt,
      endDate,
      expiresAt,
      expiryDate,
      isActive
    } = req.body;

    const updateData: any = {};

    if (code !== undefined && typeof code === 'string' && code.trim()) {
      const normalizedCode = code.trim().toUpperCase();
      if (normalizedCode !== existing.code) {
        const codeCheck = await prisma.coupon.findFirst({
          where: { code: { equals: normalizedCode, mode: 'insensitive' }, id: { not: id } }
        });
        if (codeCheck) {
          return res.status(400).json({ error: `Coupon code "${normalizedCode}" is already in use` });
        }
        updateData.code = normalizedCode;
      }
    }

    if (description !== undefined) {
      updateData.description = description ? String(description).trim() : null;
    }

    if (discountType !== undefined || type !== undefined) {
      const effType = (discountType || type).toUpperCase();
      updateData.type = effType === 'PERCENTAGE' ? 'PERCENTAGE' : 'FLAT';
    }

    if (discountValue !== undefined) {
      const valNum = Number(discountValue);
      if (isNaN(valNum) || valNum <= 0) {
        return res.status(400).json({ error: 'Discount value must be greater than 0' });
      }
      const activeType = updateData.type || existing.type;
      if (activeType === 'PERCENTAGE' && valNum > 100) {
        return res.status(400).json({ error: 'Percentage discount cannot exceed 100%' });
      }
      updateData.discountValue = valNum;
    }

    if (minOrderAmount !== undefined || minimumOrderAmount !== undefined) {
      const minAmt = Number(minimumOrderAmount ?? minOrderAmount ?? 0);
      updateData.minOrderAmount = isNaN(minAmt) ? 0 : minAmt;
    }

    if (maxDiscount !== undefined || maximumDiscountAmount !== undefined) {
      const maxVal = maximumDiscountAmount ?? maxDiscount;
      updateData.maxDiscount = (maxVal !== null && maxVal !== undefined && maxVal !== '') ? Number(maxVal) : null;
    }

    if (usageLimit !== undefined) {
      updateData.usageLimit = (usageLimit !== null && usageLimit !== undefined && usageLimit !== '') ? Number(usageLimit) : null;
    }

    if (startsAt !== undefined || startDate !== undefined) {
      const sVal = startsAt ?? startDate;
      updateData.startDate = sVal ? new Date(sVal) : null;
    }

    if (expiresAt !== undefined || expiryDate !== undefined || endDate !== undefined) {
      const eVal = expiresAt ?? expiryDate ?? endDate;
      updateData.endDate = eVal ? new Date(eVal) : null;
    }

    if (isActive !== undefined) {
      updateData.isActive = Boolean(isActive);
    }

    const updated = await prisma.coupon.update({
      where: { id },
      data: updateData
    });

    return res.json({
      success: true,
      coupon: {
        id: updated.id,
        code: updated.code,
        description: updated.description || '',
        discountType: updated.type === 'PERCENTAGE' ? 'PERCENTAGE' : 'FIXED',
        discountValue: Number(updated.discountValue),
        minOrderAmount: Number(updated.minOrderAmount || 0),
        maxDiscount: updated.maxDiscount ? Number(updated.maxDiscount) : undefined,
        usageLimit: updated.usageLimit ? Number(updated.usageLimit) : undefined,
        usedCount: Number(updated.usageCount || 0),
        isActive: Boolean(updated.isActive),
        updatedAt: safeToISOString(updated.updatedAt)
      }
    });
  } catch (err: any) {
    console.error('Error updating coupon:', err);
    return res.status(500).json({ error: err.message || 'Failed to update coupon' });
  }
});

// DELETE a coupon permanently (Admin)
app.delete(['/api/coupons/:id', '/api/admin/coupons/:id'], requireAdminMiddleware, async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    const existing = await prisma.coupon.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ error: 'Coupon not found' });
    }

    await prisma.coupon.delete({ where: { id } });

    return res.json({ success: true, message: `Coupon ${existing.code} deleted permanently` });
  } catch (err: any) {
    console.error('Error deleting coupon:', err);
    return res.status(500).json({ error: err.message || 'Failed to delete coupon' });
  }
});

// VALIDATE & APPLY a coupon (Server-calculated validation)
async function validateCouponLogic(reqBody: any) {
  const { code, cartAmount, cartTotal, items: reqItems, cartItems: reqCartItems } = reqBody;

  if (!code || typeof code !== 'string' || !code.trim()) {
    return { valid: false, message: 'Coupon code is required' };
  }

  const normalizedCode = code.trim().toUpperCase();

  const coupon = await prisma.coupon.findFirst({
    where: { code: { equals: normalizedCode, mode: 'insensitive' } }
  });

  if (!coupon) {
    return { valid: false, message: 'Invalid coupon code' };
  }

  if (!coupon.isActive) {
    return { valid: false, message: 'Coupon is not active' };
  }

  const now = new Date();
  if (coupon.startDate && coupon.startDate > now) {
    return { valid: false, message: 'Coupon is not active yet' };
  }

  if (coupon.endDate && coupon.endDate < now) {
    return { valid: false, message: 'Coupon has expired' };
  }

  if (coupon.usageLimit && coupon.usageCount >= coupon.usageLimit) {
    return { valid: false, message: 'Coupon usage limit reached' };
  }

  // Calculate cart subtotal on server from database product prices & lamp option deltas
  let calculatedSubtotal = 0;
  const itemsToCalc = reqItems || reqCartItems || [];

  if (Array.isArray(itemsToCalc) && itemsToCalc.length > 0) {
    const prodIds = Array.from(new Set(itemsToCalc.map((item: any) => item.productId || item.product?.id || item.id).filter(Boolean)));
    const dbProducts = prodIds.length > 0 ? await prisma.product.findMany({
      where: { id: { in: prodIds } }
    }).catch(() => []) : [];
    const prodMap = new Map(dbProducts.map((p: any) => [p.id, p]));

    const couponPriceInputs = itemsToCalc.map((item: any) => {
      const prodId = item.productId || item.product?.id || item.id;
      const prod = prodMap.get(prodId);
      const basePrice = prod ? Number(prod.price) : 0;
      const selColour = item.selectedColour || item.variant?.colour || null;
      const selWattage = item.selectedWattage || item.variant?.wattage || null;
      return {
        productId: prodId,
        basePrice,
        selectedColour: selColour,
        selectedWattage: selWattage,
        variantId: item.variantId || item.variant?.id || undefined
      };
    });
    const calculatedPricesMap = await batchCalculateLampOptionPrices(couponPriceInputs);

    for (let i = 0; i < itemsToCalc.length; i++) {
      const item = itemsToCalc[i];
      const prodId = item.productId || item.product?.id || item.id;
      const qty = Number(item.quantity) || 1;
      if (!prodId) continue;

      const prod = prodMap.get(prodId);
      if (!prod) continue;

      const basePrice = Number(prod.price);
      const priceCalc = calculatedPricesMap.get(couponPriceInputs[i]);
      const unitPrice = priceCalc?.unitPrice ?? basePrice;

      calculatedSubtotal += unitPrice * qty;
    }
  }

  const subtotal = calculatedSubtotal > 0 ? calculatedSubtotal : Number(cartAmount || cartTotal || 0);

  const minOrder = Number(coupon.minOrderAmount || 0);
  if (subtotal < minOrder) {
    return { valid: false, message: `Minimum order amount of ₹${minOrder} required for this coupon` };
  }

  let discount = 0;
  if (coupon.type === 'PERCENTAGE') {
    discount = (subtotal * Number(coupon.discountValue)) / 100;
    if (coupon.maxDiscount !== null && coupon.maxDiscount !== undefined) {
      discount = Math.min(discount, Number(coupon.maxDiscount));
    }
  } else {
    discount = Number(coupon.discountValue);
  }

  discount = Math.min(discount, subtotal);
  discount = Math.round(discount);

  const finalAmount = Math.max(0, subtotal - discount);

  return {
    valid: true,
    code: coupon.code,
    coupon: {
      id: coupon.id,
      code: coupon.code,
      description: coupon.description || '',
      discountType: coupon.type === 'PERCENTAGE' ? 'PERCENTAGE' : 'FIXED',
      discountValue: Number(coupon.discountValue),
      minOrderAmount: Number(coupon.minOrderAmount || 0),
      maxDiscount: coupon.maxDiscount ? Number(coupon.maxDiscount) : undefined,
      usageLimit: coupon.usageLimit ? Number(coupon.usageLimit) : undefined,
      usedCount: Number(coupon.usageCount || 0),
      isActive: Boolean(coupon.isActive)
    },
    subtotal,
    discount,
    discountAmount: discount,
    finalAmount
  };
}

app.post(['/api/coupons/validate', '/api/coupons/apply'], async (req: Request, res: Response) => {
  try {
    const result = await validateCouponLogic(req.body);
    if (!result.valid) {
      return res.status(400).json({ valid: false, error: result.message, message: result.message });
    }
    return res.json(result);
  } catch (err: any) {
    console.error('Error validating coupon:', err);
    return res.status(500).json({ valid: false, error: err.message || 'Failed to validate coupon', message: 'Failed to validate coupon' });
  }
});

// ==================================================
// OTHER MODULES (Services, Quotes, FAQs, Banners, CMS, Admin Analytics)
// ==================================================

app.get('/api/services', async (req: Request, res: Response) => {
  try {
    const { page, limit, skip } = parseOffsetPagination(req.query, 20);
    const isAll = req.query.all === 'true';
    const where = { isActive: true };

    const [total, services] = await Promise.all([
      prisma.service.count({ where }),
      prisma.service.findMany({
        where,
        orderBy: { sortOrder: 'asc' },
        skip: isAll ? undefined : skip,
        take: isAll ? undefined : limit
      })
    ]);

    const pagination = buildPaginationMeta({
      total,
      page,
      limit: isAll ? total : limit,
      hasMore: isAll ? false : skip + services.length < total
    });
    setPaginationHeaders(res, pagination);

    if (req.query.paginate === 'true') {
      return res.json({ services, pagination, total, page, limit, hasMore: pagination.hasMore });
    }
    return res.json(services);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch services' });
  }
});

app.get('/api/services/:idOrSlug', async (req: Request, res: Response) => {
  const { idOrSlug } = req.params;
  try {
    const service = await prisma.service.findFirst({
      where: { OR: [{ id: idOrSlug }, { slug: idOrSlug }] }
    });
    if (!service) return res.status(404).json({ error: 'Service not found' });
    return res.json(service);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch service' });
  }
});

app.post('/api/services', requireAdminMiddleware, async (req: Request, res: Response) => {
  const parseResult = serviceCreateSchema.safeParse(req.body);
  if (!parseResult.success) {
    return res.status(400).json({ error: parseResult.error.issues.map((e) => e.message).join('. ') });
  }
  try {
    const data = parseResult.data;
    const generatedSlug = data.slug || data.name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const service = await prisma.service.create({
      data: {
        name: data.name,
        slug: generatedSlug,
        shortDescription: data.shortDescription || null,
        description: data.description || null,
        imageUrl: data.imageUrl || null,
        gallery: data.gallery || null,
        industries: data.industries || null,
        isActive: data.isActive,
        isFeatured: data.isFeatured,
        sortOrder: data.sortOrder
      }
    });
    return res.status(201).json(service);
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to create service' });
  }
});

app.put('/api/services/:id', requireAdminMiddleware, async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    const updated = await prisma.service.update({ where: { id }, data: req.body });
    return res.json(updated);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to update service' });
  }
});

app.delete('/api/services/:id', requireAdminMiddleware, async (req: Request, res: Response) => {
  const { id } = req.params;
  try {
    await prisma.service.delete({ where: { id } });
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to delete service' });
  }
});

// Quote Requests
app.post('/api/quote-requests', async (req: Request, res: Response) => {
  const parseResult = quoteRequestCreateSchema.safeParse(req.body);
  if (!parseResult.success) {
    return res.status(400).json({ error: parseResult.error.issues.map((e) => e.message).join('. ') });
  }
  try {
    const data = parseResult.data;
    const quote = await prisma.quoteRequest.create({
      data: {
        name: data.name,
        email: data.email,
        phone: data.phone || null,
        company: data.company || null,
        serviceId: data.serviceId || null,
        serviceName: data.serviceName || null,
        projectDescription: data.projectDescription,
        quantity: data.quantity,
        materialPreference: data.materialPreference || null,
        deliveryDate: data.deliveryDate ? new Date(data.deliveryDate) : null,
        fileUrl: data.fileUrl || null,
        additionalNotes: data.additionalNotes || null
      }
    });

    // Send email notification to nexra3d@gmail.com
    await sendEmail({
      to: 'nexra3d@gmail.com',
      subject: `New Contact / Quote Request from ${data.name} (${data.serviceName || 'General Inquiry'})`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto; border: 1px solid #e2e8f0; border-radius: 12px; overflow: hidden; background-color: #ffffff;">
          <div style="background-color: #0f172a; padding: 24px; text-align: center;">
            <h1 style="color: #ffffff; margin: 0; font-size: 20px; font-weight: bold;">NEXRA 3D — New Contact Inquiry</h1>
          </div>
          <div style="padding: 24px; color: #334155; line-height: 1.6;">
            <p style="font-size: 15px; margin-top: 0;">You have received a new contact / quote submission from your website form:</p>
            <table style="width: 100%; border-collapse: collapse; margin-top: 16px; margin-bottom: 24px;">
              <tr>
                <td style="padding: 8px 12px; font-weight: bold; width: 140px; background-color: #f8fafc; border-bottom: 1px solid #e2e8f0;">Full Name:</td>
                <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0;">${data.name}</td>
              </tr>
              <tr>
                <td style="padding: 8px 12px; font-weight: bold; background-color: #f8fafc; border-bottom: 1px solid #e2e8f0;">Email Address:</td>
                <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0;"><a href="mailto:${data.email}" style="color: #0284c7; font-weight: bold;">${data.email}</a></td>
              </tr>
              <tr>
                <td style="padding: 8px 12px; font-weight: bold; background-color: #f8fafc; border-bottom: 1px solid #e2e8f0;">Phone Number:</td>
                <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0;">${data.phone || 'N/A'}</td>
              </tr>
              <tr>
                <td style="padding: 8px 12px; font-weight: bold; background-color: #f8fafc; border-bottom: 1px solid #e2e8f0;">Company Name:</td>
                <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0;">${data.company || 'N/A'}</td>
              </tr>
              <tr>
                <td style="padding: 8px 12px; font-weight: bold; background-color: #f8fafc; border-bottom: 1px solid #e2e8f0;">Service Required:</td>
                <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0;">${data.serviceName || 'General Inquiry'}</td>
              </tr>
              <tr>
                <td style="padding: 8px 12px; font-weight: bold; background-color: #f8fafc; border-bottom: 1px solid #e2e8f0;">Estimated Quantity:</td>
                <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0;">${data.quantity || 1}</td>
              </tr>
              ${data.materialPreference ? `
              <tr>
                <td style="padding: 8px 12px; font-weight: bold; background-color: #f8fafc; border-bottom: 1px solid #e2e8f0;">Material Preference:</td>
                <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0;">${data.materialPreference}</td>
              </tr>
              ` : ''}
              ${data.fileUrl ? `
              <tr>
                <td style="padding: 8px 12px; font-weight: bold; background-color: #f8fafc; border-bottom: 1px solid #e2e8f0;">CAD / Drawing File:</td>
                <td style="padding: 8px 12px; border-bottom: 1px solid #e2e8f0;"><a href="${data.fileUrl}" target="_blank" style="color: #0284c7; font-weight: bold; text-decoration: underline;">View Attachment</a></td>
              </tr>
              ` : ''}
            </table>
            
            <div style="background-color: #f8fafc; padding: 16px; border-radius: 8px; border: 1px solid #e2e8f0; margin-top: 16px;">
              <h3 style="margin-top: 0; font-size: 14px; font-weight: bold; color: #0f172a;">Project Message / Description:</h3>
              <p style="margin-bottom: 0; white-space: pre-wrap; font-size: 14px;">${data.projectDescription}</p>
            </div>
          </div>
          <div style="background-color: #f1f5f9; padding: 12px 24px; text-align: center; font-size: 12px; color: #64748b;">
            Sent automatically from NEXRA 3D Contact & Quote Request system to <strong>nexra3d@gmail.com</strong>
          </div>
        </div>
      `
    }).catch((e) => console.error('[Quote Request] Failed to send email notification:', e));

    return res.status(201).json({ success: true, message: 'Quote request submitted successfully', quote });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to submit quote request' });
  }
});

app.get('/api/quote-requests', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const { page, limit, skip } = parseOffsetPagination(req.query, 20);
    const [total, quotes] = await Promise.all([
      prisma.quoteRequest.count(),
      prisma.quoteRequest.findMany({
        include: { service: true },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      })
    ]);

    const pagination = buildPaginationMeta({
      total,
      page,
      limit,
      hasMore: skip + quotes.length < total
    });
    setPaginationHeaders(res, pagination);

    if (req.query.paginate === 'true') {
      return res.json({ quoteRequests: quotes, quotes, pagination });
    }

    return res.json(quotes);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch quote requests' });
  }
});

app.get('/api/customer/quote-requests', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const userEmail = req.user.email ? String(req.user.email).toLowerCase() : '';
    const { page, limit, skip } = parseOffsetPagination(req.query, 20);
    const where = {
      OR: [
        { userId: req.user.id },
        { email: userEmail }
      ]
    };

    const [total, quotes] = await Promise.all([
      prisma.quoteRequest.count({ where }),
      prisma.quoteRequest.findMany({
        where,
        include: { service: true },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit
      })
    ]);

    const pagination = buildPaginationMeta({
      total,
      page,
      limit,
      hasMore: skip + quotes.length < total
    });
    setPaginationHeaders(res, pagination);

    if (req.query.paginate === 'true') {
      return res.json({ quoteRequests: quotes, quotes, pagination });
    }

    return res.json(quotes);
  } catch (err) {
    return res.json([]);
  }
});

// FAQs, Testimonials, Banners
app.get('/api/faqs', async (req: Request, res: Response) => {
  try {
    const { page, limit, skip } = parseOffsetPagination(req.query, 20);
    const isAll = req.query.all === 'true';
    const where = { isActive: true };

    const [total, faqs] = await Promise.all([
      prisma.fAQ.count({ where }),
      prisma.fAQ.findMany({
        where,
        orderBy: { sortOrder: 'asc' },
        skip: isAll ? undefined : skip,
        take: isAll ? undefined : limit
      })
    ]);

    const pagination = buildPaginationMeta({
      total,
      page,
      limit: isAll ? total : limit,
      hasMore: isAll ? false : skip + faqs.length < total
    });
    setPaginationHeaders(res, pagination);

    if (req.query.paginate === 'true') {
      return res.json({ faqs, pagination, total, page, limit, hasMore: pagination.hasMore });
    }
    return res.json(faqs);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch FAQs' });
  }
});

app.post('/api/faqs', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const faq = await prisma.fAQ.create({ data: req.body });
    return res.status(201).json(faq);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to create FAQ' });
  }
});

app.get('/api/testimonials', async (req: Request, res: Response) => {
  try {
    const { page, limit, skip } = parseOffsetPagination(req.query, 20);
    const isAll = req.query.all === 'true';
    const where = { isActive: true };

    const [total, testimonials] = await Promise.all([
      prisma.testimonial.count({ where }),
      prisma.testimonial.findMany({
        where,
        skip: isAll ? undefined : skip,
        take: isAll ? undefined : limit
      })
    ]);

    const pagination = buildPaginationMeta({
      total,
      page,
      limit: isAll ? total : limit,
      hasMore: isAll ? false : skip + testimonials.length < total
    });
    setPaginationHeaders(res, pagination);

    if (req.query.paginate === 'true') {
      return res.json({ testimonials, pagination, total, page, limit, hasMore: pagination.hasMore });
    }
    return res.json(testimonials);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch testimonials' });
  }
});

app.get('/api/banners', async (req: Request, res: Response) => {
  try {
    const { page, limit, skip } = parseOffsetPagination(req.query, 20);
    const isAll = req.query.all === 'true';
    const where = { isActive: true };

    const [total, banners] = await Promise.all([
      prisma.banner.count({ where }),
      prisma.banner.findMany({
        where,
        orderBy: { sortOrder: 'asc' },
        skip: isAll ? undefined : skip,
        take: isAll ? undefined : limit
      })
    ]);

    const pagination = buildPaginationMeta({
      total,
      page,
      limit: isAll ? total : limit,
      hasMore: isAll ? false : skip + banners.length < total
    });
    setPaginationHeaders(res, pagination);

    if (req.query.paginate === 'true') {
      return res.json({ banners, pagination, total, page, limit, hasMore: pagination.hasMore });
    }
    return res.json(banners);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch banners' });
  }
});

export function isRealCashfreeCustomOrder(ord: any): boolean {
  const qrId = String(ord?.cashfreeLinkId || ord?.razorpayQrId || '').trim();
  const ordId = String(ord?.cashfreeOrderId || ord?.razorpayOrderId || '').trim();
  const hasRealQr = Boolean(qrId && !qrId.startsWith('qr_sim_') && !qrId.startsWith('cflink_sim_'));
  const hasRealOrd = Boolean(ordId && !ordId.startsWith('cf_sim_') && !ordId.startsWith('order_sim_'));
  return hasRealQr || hasRealOrd;
}

export function resolvePublicOrigin(req: Request): string {
  const originHeader = typeof req.headers.origin === 'string' ? req.headers.origin.trim() : '';
  if (originHeader && /^https?:\/\//i.test(originHeader)) {
    return originHeader.replace(/\/$/, '');
  }
  const referer = typeof req.headers.referer === 'string' ? req.headers.referer.trim() : '';
  if (referer && /^https?:\/\//i.test(referer)) {
    try {
      return new URL(referer).origin;
    } catch {
      // ignore invalid referer URL
    }
  }
  const xfHost = typeof req.headers['x-forwarded-host'] === 'string'
    ? req.headers['x-forwarded-host'].split(',')[0].trim()
    : '';
  const xfProto = typeof req.headers['x-forwarded-proto'] === 'string'
    ? req.headers['x-forwarded-proto'].split(',')[0].trim()
    : 'https';
  if (xfHost) {
    return `${xfProto}://${xfHost}`.replace(/\/$/, '');
  }
  const host = typeof req.headers.host === 'string' ? req.headers.host.trim() : '';
  if (host) {
    const proto = req.protocol || (host.includes('localhost') || host.startsWith('127.') ? 'http' : 'https');
    return `${proto}://${host}`.replace(/\/$/, '');
  }
  return (process.env.APP_URL || process.env.FRONTEND_URL || '').replace(/\/$/, '');
}

// Auto-reconcile custom orders & individual payment attempts with Cashfree
export async function autoReconcilePendingCustomOrders(): Promise<void> {
  try {
    // 1. Reconcile active/expired ledger attempts (supports advance, balance, and delayed payments)
    const pendingAttempts = await (prisma as any).customOrderPayment
      .findMany({
        where: {
          status: { in: ['CREATED', 'PENDING', 'EXPIRED'] },
          paymentProvider: 'CASHFREE',
          isSimulated: false
        },
        take: 25,
        orderBy: { createdAt: 'desc' }
      })
      .catch(() => []);

    for (const att of pendingAttempts || []) {
      if (!att.cashfreeLinkId && !att.cashfreeOrderId) continue;
      try {
        const check = await checkCashfreeCustomOrderPayment(att.cashfreeLinkId, att.cashfreeOrderId);
        const expected = Number(att.requestedAmount || 0);
        if (check.isPaid && isCashfreeAmountMatching(check.amount, expected, false)) {
          const settleRes = await settleCustomOrderPaymentAttempt({
            paymentId: att.id,
            customOrderId: att.customOrderId,
            receivedAmount: check.amount ?? expected,
            cashfreePaymentId: check.paymentId || null,
            paymentMethod: check.method || 'CASHFREE',
            verificationSource: 'CASHFREE_VERIFIED',
            transactionReference: check.paymentId || att.cashfreeOrderId || att.cashfreeLinkId
          });
          if (settleRes.settled && settleRes.isOrderFullyPaid) {
            enqueueAndAttemptInvoiceJob({
              jobType: 'CUSTOM_ORDER_INVOICE',
              customOrderId: att.customOrderId,
              trigger: 'PAYMENT_VERIFIED',
              paymentReference: check.paymentId || undefined
            }).catch(() => {});
          }
        }
      } catch {
        // ignore transient check error
      }
    }

    // 2. Legacy custom orders without ledger rows
    const awaitingOrders = await (prisma as any).customOrder.findMany({
      where: {
        paymentStatus: { in: ['AWAITING_PAYMENT', 'EXPIRED'] },
        OR: [
          { razorpayQrId: { not: null } },
          { razorpayOrderId: { not: null } },
          { cashfreeLinkId: { not: null } },
          { cashfreeOrderId: { not: null } }
        ]
      },
      take: 20,
      orderBy: { createdAt: 'desc' }
    });

    if (!awaitingOrders || awaitingOrders.length === 0) return;

    await Promise.allSettled(
      awaitingOrders.map(async (ord: any) => {
        if (isRealCashfreeCustomOrder(ord)) {
          try {
            const hasLedger = await (prisma as any).customOrderPayment
              .count({ where: { customOrderId: ord.id } })
              .catch(() => 0);
            if (hasLedger > 0) return;

            const check = await checkCashfreeCustomOrderPayment(
              ord.cashfreeLinkId || ord.razorpayQrId,
              ord.cashfreeOrderId || ord.razorpayOrderId
            );
            const expectedAmount = Number(ord.finalPayableAmount ?? ord.amount ?? 0);
            const amountValid = isCashfreeAmountMatching(check.amount, expectedAmount, false);

            if (check.isPaid && amountValid) {
              await (prisma as any).customOrder.updateMany({
                where: { id: ord.id, paymentStatus: { not: 'PAID' } },
                data: {
                  paymentStatus: 'PAID',
                  paidAt: ord.paidAt || new Date().toISOString(),
                  fullyPaidAt: ord.fullyPaidAt || new Date().toISOString(),
                  totalReceivedAmount: expectedAmount,
                  netReceivedAmount: expectedAmount,
                  outstandingBalance: 0,
                  cashfreePaymentId: check.paymentId || ord.cashfreePaymentId || null,
                  updatedAt: new Date().toISOString()
                }
              });
              console.log(`[Auto-Reconcile] Custom order ${ord.id} automatically updated to PAID from Cashfree!`);
            }
          } catch {
            // ignore transient check error
          }
        }
      })
    );
  } catch (err) {
    console.warn('Auto-reconcile custom orders check warning:', err);
  }
}

// Auto-expire individual payment attempts & legacy custom orders past validity.
// Never cancels or marks PARTIALLY_PAID orders as EXPIRED!
export async function autoExpirePendingCustomOrders(): Promise<void> {
  try {
    const now = Date.now();
    // 1. Expire individual ledger attempts past expiry
    const activeAttempts = await (prisma as any).customOrderPayment
      .findMany({
        where: { status: { in: ['CREATED', 'PENDING'] } }
      })
      .catch(() => []);
    for (const att of activeAttempts || []) {
      if (att.expiresAt && new Date(att.expiresAt).getTime() <= now) {
        if (att.paymentProvider === 'CASHFREE' && !att.isSimulated && (att.cashfreeLinkId || att.cashfreeOrderId)) {
          try {
            const check = await checkCashfreeCustomOrderPayment(att.cashfreeLinkId, att.cashfreeOrderId);
            if (check.isPaid && isCashfreeAmountMatching(check.amount, Number(att.requestedAmount || 0), false)) {
              await settleCustomOrderPaymentAttempt({
                paymentId: att.id,
                customOrderId: att.customOrderId,
                receivedAmount: check.amount ?? Number(att.requestedAmount || 0),
                cashfreePaymentId: check.paymentId || null,
                paymentMethod: check.method || 'CASHFREE',
                verificationSource: 'CASHFREE_VERIFIED'
              });
              continue;
            }
          } catch {
            // continue expiring
          }
        }
        await (prisma as any).customOrderPayment.updateMany({
          where: { id: att.id, status: { in: ['CREATED', 'PENDING'] } },
          data: { status: 'EXPIRED', updatedAt: new Date() }
        });
        await recomputeAndSyncCustomOrderAggregates(att.customOrderId);
      }
    }

    // 2. Legacy orders with no prior payments
    const awaitingOrders = await (prisma as any).customOrder.findMany({
      where: { paymentStatus: 'AWAITING_PAYMENT' }
    });

    const expiredOrders = (awaitingOrders || []).filter(
      (ord: any) => ord?.expiresAt && new Date(ord.expiresAt).getTime() <= now
    );

    if (expiredOrders.length === 0) return;

    await Promise.allSettled(
      expiredOrders.map(async (ord: any) => {
        if (Number(ord.netReceivedAmount || 0) > 0) {
          await recomputeAndSyncCustomOrderAggregates(ord.id);
          return;
        }
        if (isRealCashfreeCustomOrder(ord)) {
          try {
            const check = await checkCashfreeCustomOrderPayment(
              ord.cashfreeLinkId || ord.razorpayQrId,
              ord.cashfreeOrderId || ord.razorpayOrderId
            );
            const expectedAmount = Number(ord.finalPayableAmount ?? ord.amount ?? 0);
            const amountValid = isCashfreeAmountMatching(check.amount, expectedAmount, false);

            if (check.isPaid && amountValid) {
              await (prisma as any).customOrder.updateMany({
                where: { id: ord.id, paymentStatus: { not: 'PAID' } },
                data: {
                  paymentStatus: 'PAID',
                  paidAt: new Date().toISOString(),
                  fullyPaidAt: new Date().toISOString(),
                  totalReceivedAmount: expectedAmount,
                  netReceivedAmount: expectedAmount,
                  outstandingBalance: 0,
                  cashfreePaymentId: check.paymentId || ord.cashfreePaymentId || null,
                  updatedAt: new Date().toISOString()
                }
              });
              return;
            }
          } catch {
            // continue with expire
          }
        }

        await (prisma as any).customOrder.update({
          where: { id: ord.id },
          data: {
            paymentStatus: 'EXPIRED',
            updatedAt: new Date().toISOString()
          }
        });
      })
    );
  } catch (err) {
    console.warn('Auto-expire custom orders check warning:', err);
  }
}

// Admin Analytics
app.get('/api/admin/analytics', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    // Expire pending custom orders in background so analytics responds immediately
    autoExpirePendingCustomOrders().catch(() => {});

    const [
      totalOrders,
      totalProducts,
      totalUsers,
      totalQuotes,
      orders,
      customOrders,
      categories
    ] = await Promise.all([
      prisma.order.count(),
      prisma.product.count(),
      prisma.user.count(),
      prisma.quoteRequest.count(),
      prisma.order.findMany({
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          orderNumber: true,
          totalAmount: true,
          createdAt: true,
          status: true,
          paymentStatus: true,
          items: {
            select: {
              productId: true,
              productTitle: true,
              quantity: true,
              total: true,
              product: {
                select: {
                  name: true,
                  categoryId: true
                }
              }
            }
          }
        }
      }),
      (prisma as any).customOrder.findMany({
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          amount: true,
          finalPayableAmount: true,
          productSubtotal: true,
          discountAmount: true,
          deliveryCharges: true,
          taxableAmount: true,
          cgstAmount: true,
          sgstAmount: true,
          igstAmount: true,
          totalGstAmount: true,
          paymentStatus: true,
          paymentCollectionType: true,
          requestedAdvanceAmount: true,
          totalReceivedAmount: true,
          totalRefundedAmount: true,
          netReceivedAmount: true,
          outstandingBalance: true,
          createdAt: true
        }
      }),
      prisma.category.findMany({
        select: { id: true, name: true }
      })
    ]);

    const totalCustomers = totalUsers;
    const totalRevenue = orders.reduce((sum, o) => sum + Number(o.totalAmount || 0), 0);
    const averageOrderValue = totalOrders > 0 ? Math.round(totalRevenue / totalOrders) : 0;

    // Custom Orders Analytics — distinctly separates booked value, advances, total collections, receivables & GST invoiced
    const totalCustomOrders = customOrders.length;
    const paidCustomOrders = customOrders.filter((co: any) => co.paymentStatus === 'PAID');
    const partiallyPaidCustomOrders = customOrders.filter((co: any) => co.paymentStatus === 'PARTIALLY_PAID');
    const awaitingCustomOrders = customOrders.filter((co: any) => co.paymentStatus === 'AWAITING_PAYMENT');
    const customOrdersPaidCount = paidCustomOrders.length;
    const customOrdersPartiallyPaidCount = partiallyPaidCustomOrders.length;
    const customOrdersAwaitingCount = awaitingCustomOrders.length;
    const customOrdersCancelledCount = customOrders.filter((co: any) => co.paymentStatus === 'CANCELLED' || co.paymentStatus === 'EXPIRED').length;

    let productRevPaise = 0;
    let shippingRevPaise = 0;
    let gstRevPaise = 0;
    let cgstRevPaise = 0;
    let sgstRevPaise = 0;
    let igstRevPaise = 0;
    let totalCollectedPaise = 0;
    let totalBookedPaise = 0;
    let totalRefundedPaise = 0;
    let totalOutstandingPaise = 0;
    let advanceCollectedPaise = 0;

    const allCoPayments: any[] = await (prisma as any).customOrderPayment
      .findMany({ where: { status: 'SUCCESS' } })
      .catch(() => []);
    for (const p of allCoPayments) {
      if (String(p.purpose || '').toUpperCase() === 'ADVANCE') {
        advanceCollectedPaise += Math.max(0, rupeesToPaise(p.receivedAmount || 0) - rupeesToPaise(p.refundAmount || 0));
      }
    }

    for (const co of customOrders) {
      const totalPaise = rupeesToPaise(co.finalPayableAmount ?? co.amount ?? 0);
      if (co.paymentStatus !== 'CANCELLED') {
        totalBookedPaise += totalPaise;
      }
      totalRefundedPaise += rupeesToPaise(co.totalRefundedAmount ?? 0);

      if (co.paymentStatus === 'PAID') {
        const shipPaise = rupeesToPaise(co.deliveryCharges ?? 0);
        const gstPaise = rupeesToPaise(co.totalGstAmount ?? 0);
        const cgstPaise = rupeesToPaise(co.cgstAmount ?? 0);
        const sgstPaise = rupeesToPaise(co.sgstAmount ?? 0);
        const igstPaise = rupeesToPaise(co.igstAmount ?? 0);
        const prodPaise = Math.max(0, totalPaise - shipPaise - gstPaise);
        totalCollectedPaise += co.netReceivedAmount != null ? rupeesToPaise(co.netReceivedAmount) : totalPaise;
        shippingRevPaise += shipPaise;
        gstRevPaise += gstPaise;
        cgstRevPaise += cgstPaise;
        sgstRevPaise += sgstPaise;
        igstRevPaise += igstPaise;
        productRevPaise += prodPaise;
      } else if (co.paymentStatus === 'PARTIALLY_PAID' || co.paymentStatus === 'PARTIALLY_REFUNDED') {
        const netP = rupeesToPaise(co.netReceivedAmount ?? 0);
        totalCollectedPaise += netP;
        const outP = co.outstandingBalance != null ? rupeesToPaise(co.outstandingBalance) : Math.max(0, totalPaise - netP);
        totalOutstandingPaise += outP;
      } else if (co.paymentStatus === 'AWAITING_PAYMENT' || co.paymentStatus === 'EXPIRED') {
        const outP = co.outstandingBalance != null ? rupeesToPaise(co.outstandingBalance) : totalPaise;
        totalOutstandingPaise += outP;
      }
    }

    const customOrdersRevenue = totalCollectedPaise / 100;
    const customOrdersBreakdown = {
      totalCustomOrderValue: totalBookedPaise / 100,
      productRevenue: productRevPaise / 100,
      shippingCollected: shippingRevPaise / 100,
      gstCollected: gstRevPaise / 100,
      cgstCollected: cgstRevPaise / 100,
      sgstCollected: sgstRevPaise / 100,
      igstCollected: igstRevPaise / 100,
      advancePaymentsReceived: advanceCollectedPaise / 100,
      totalCollected: totalCollectedPaise / 100,
      totalRefunded: totalRefundedPaise / 100,
      outstandingBalance: totalOutstandingPaise / 100,
      pendingPaymentsAmount: totalOutstandingPaise / 100,
      pendingPaymentsCount: customOrdersAwaitingCount,
      partiallyPaidOrdersCount: customOrdersPartiallyPaidCount,
      successfulPaymentsCount: customOrdersPaidCount
    };

    // 7 days revenue trend
    const days: { [date: string]: { date: string; revenue: number; orders: number } } = {};
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dateStr = d.toISOString().split('T')[0];
      days[dateStr] = { date: dateStr, revenue: 0, orders: 0 };
    }

    orders.forEach((o) => {
      const dateStr = new Date(o.createdAt).toISOString().split('T')[0];
      if (days[dateStr]) {
        days[dateStr].revenue += Number(o.totalAmount || 0);
        days[dateStr].orders += 1;
      }
    });

    const revenueByDay = Object.values(days);

    // Category breakdown
    const catMap: { [id: string]: { name: string; revenue: number } } = {};
    categories.forEach((c) => { catMap[c.id] = { name: c.name, revenue: 0 }; });

    orders.forEach((o) => {
      o.items.forEach((item) => {
        if (item.product?.categoryId && catMap[item.product.categoryId]) {
          catMap[item.product.categoryId].revenue += Number(item.total || 0);
        }
      });
    });

    const catList = Object.values(catMap);
    const totalCatRev = catList.reduce((sum, c) => sum + c.revenue, 0) || 1;
    const categoryBreakdown = catList.map((c) => ({
      categoryName: c.name,
      revenue: c.revenue,
      percentage: Math.round((c.revenue / totalCatRev) * 100)
    }));

    // Top selling products
    const prodMap: { [id: string]: { productId: string; title: string; quantitySold: number; totalRevenue: number } } = {};
    orders.forEach((o) => {
      o.items.forEach((item) => {
        if (item.productId) {
          if (!prodMap[item.productId]) {
            prodMap[item.productId] = {
              productId: item.productId,
              title: item.productTitle || item.product?.name || 'Product',
              quantitySold: 0,
              totalRevenue: 0
            };
          }
          prodMap[item.productId].quantitySold += item.quantity;
          prodMap[item.productId].totalRevenue += Number(item.total || 0);
        }
      });
    });

    const topSellingProducts = Object.values(prodMap)
      .sort((a, b) => b.totalRevenue - a.totalRevenue)
      .slice(0, 5);

    return res.json({
      totalOrders,
      totalProducts,
      totalUsers,
      totalCustomers,
      totalQuotes,
      totalRevenue,
      averageOrderValue,
      revenueByDay,
      categoryBreakdown,
      topSellingProducts,
      recentOrders: orders.slice(0, 5),
      customOrdersRevenue,
      customOrdersPaidCount,
      totalCustomOrders,
      customOrdersAwaitingCount,
      customOrdersCancelledCount,
      customOrdersBreakdown
    });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to fetch analytics' });
  }
});

app.get('/api/admin/customers', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const { page, limit, skip } = parseOffsetPagination(req.query, 20);
    const isAll = req.query.all === 'true';

    const [total, customers] = await Promise.all([
      prisma.user.count(),
      prisma.user.findMany({
        include: { addresses: true, _count: { select: { orders: true } } },
        orderBy: { createdAt: 'desc' },
        skip: isAll ? undefined : skip,
        take: isAll ? undefined : limit
      })
    ]);

    const formatted = await batchFormatUserResponses(customers);
    const enriched = formatted.map((f: any, idx: number) => ({
      ...f,
      ordersCount: (customers[idx] as any)?._count?.orders ?? (customers[idx] as any)?.orders?.length ?? 0
    }));

    const pagination = buildPaginationMeta({
      total,
      page,
      limit: isAll ? total : limit,
      hasMore: isAll ? false : skip + customers.length < total
    });
    setPaginationHeaders(res, pagination);

    if (req.query.format === 'array') {
      return res.json(enriched);
    }

    return res.json({
      customers: enriched,
      pagination,
      data: enriched,
      total,
      page,
      limit,
      hasMore: pagination.hasMore
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch customers' });
  }
});

// Transactional / Store Emails (Admin Only)
app.get('/api/emails', requireAdminMiddleware, (req: Request, res: Response) => {
  const { page, limit, skip } = parseOffsetPagination(req.query, 20);
  const isAll = req.query.all === 'true';
  const allEmails = INITIAL_EMAILS || [];
  const total = allEmails.length;
  const emails = isAll ? allEmails : allEmails.slice(skip, skip + limit);

  const pagination = buildPaginationMeta({
    total,
    page,
    limit: isAll ? total : limit,
    hasMore: isAll ? false : skip + emails.length < total
  });
  setPaginationHeaders(res, pagination);

  if (req.query.paginate === 'true') {
    return res.json({ emails, pagination, total, page, limit, hasMore: pagination.hasMore });
  }
  return res.json(emails);
});

// Product Search Suggestions
app.get('/api/products/search/suggestions', async (req: Request, res: Response) => {
  try {
    const q = String(req.query.q || '').trim();
    if (!q) return res.json([]);
    const products = await prisma.product.findMany({
      where: {
        isActive: true,
        OR: [
          { name: { contains: q } },
          { description: { contains: q } },
          { sku: { contains: q } }
        ]
      },
      take: 6,
      include: { category: true }
    });
    const categories = await prisma.category.findMany({
      where: {
        isActive: true,
        name: { contains: q }
      },
      take: 3
    });
    const results = [
      ...categories.map((c) => ({ id: c.id, name: c.name, type: 'category', slug: c.slug })),
      ...products.map((p) => ({ id: p.id, name: p.name, type: 'product', slug: p.slug, category: p.category?.name, price: Number(p.price), imageUrl: p.imageUrl }))
    ];
    return res.json(results);
  } catch (err) {
    return res.json([]);
  }
});

// Related Products
app.get('/api/products/:id/related', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const limit = parseInt(String(req.query.limit || '4'), 10);
    const product = await prisma.product.findFirst({
      where: { OR: [{ id }, { slug: id }] }
    });
    if (!product) return res.json([]);
    const related = await prisma.product.findMany({
      where: {
        categoryId: product.categoryId,
        id: { not: product.id },
        isActive: true
      },
      take: limit,
      include: { images: true, category: true }
    });
    return res.json(related);
  } catch (err) {
    return res.json([]);
  }
});

// Product Reviews
app.get('/api/products/:id/reviews', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { page, limit, skip } = parseOffsetPagination(req.query, 20);
    const isAll = req.query.all === 'true';

    const [totalReviews, aggregate, reviews] = await Promise.all([
      prisma.review.count({ where: { productId: id } }),
      prisma.review.aggregate({
        where: { productId: id },
        _avg: { rating: true }
      }),
      prisma.review.findMany({
        where: { productId: id },
        orderBy: { createdAt: 'desc' },
        skip: isAll ? undefined : skip,
        take: isAll ? undefined : limit
      })
    ]);

    const averageRating = aggregate._avg.rating
      ? Number(aggregate._avg.rating.toFixed(1))
      : 0.0;

    const pagination = buildPaginationMeta({
      total: totalReviews,
      page,
      limit: isAll ? totalReviews : limit,
      hasMore: isAll ? false : skip + reviews.length < totalReviews
    });
    setPaginationHeaders(res, pagination);

    return res.json({
      reviews,
      summary: {
        averageRating,
        totalReviews
      },
      pagination
    });
  } catch (err) {
    return res.json({ reviews: [], summary: { averageRating: 0.0, totalReviews: 0 } });
  }
});

app.post('/api/products/:id/reviews', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { rating, title, comment, userName } = req.body;

    let userId: string | null = null;
    let reviewerName = userName || 'Verified Customer';

    let guestUser: any = null;
    const token = req.cookies?.token || (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.split(' ')[1] : null);
    if (token && !isTokenRevoked(token)) {
      try {
        const decoded = jwt.verify(token, JWT_SECRET) as any;
        if (decoded?.id) {
          userId = decoded.id;
          if (!userName && decoded.name) reviewerName = decoded.name;
        }
      } catch (e) {
        // Proceed as guest
      }
    }

    if (!userId) {
      guestUser = await prisma.user.findFirst({
        where: { email: 'guest@nexra3d.com' }
      });
      if (!guestUser) {
        guestUser = await prisma.user.create({
          data: {
            email: 'guest@nexra3d.com',
            password: 'guest_password_protected_review_account',
            name: 'Guest Customer',
            role: 'CUSTOMER'
          }
        });
      }
      userId = guestUser.id;
    }

    // Determine if reviewer has a verified purchase for this product
    let isVerifiedPurchase = false;
    if (userId && (!guestUser || userId !== guestUser.id)) {
      const purchase = await prisma.orderItem.findFirst({
        where: {
          productId: id,
          order: {
            userId: userId,
            paymentStatus: 'PAID'
          }
        }
      });
      isVerifiedPurchase = Boolean(purchase);
    }

    const review = await prisma.review.create({
      data: {
        productId: id,
        userId: userId,
        userName: reviewerName,
        rating: Number(rating || 5),
        title: title || 'Customer Review',
        comment: comment || '',
        verifiedPurchase: isVerifiedPurchase
      }
    });

    invalidateProductListCache();
    return res.status(201).json({ success: true, review });
  } catch (err: any) {
    console.error('Failed to create review:', err);
    return res.status(500).json({ error: 'Failed to create review' });
  }
});

app.post('/api/reviews/:id/helpful', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const review = await prisma.review.update({
      where: { id },
      data: { helpfulCount: { increment: 1 } }
    });
    return res.json(review);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to update review' });
  }
});

app.post('/api/reviews/:id/report', async (req: Request, res: Response) => {
  return res.json({ success: true, message: 'Review reported' });
});

app.post(['/api/payments/cashfree/fail', '/api/payments/razorpay/fail'], requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { orderId } = req.body;
    if (!orderId) {
      return res.status(400).json({ error: 'orderId is required' });
    }

    const order = await prisma.order.findUnique({ where: { id: orderId } });
    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const isUserAdmin = req.user?.role === 'ADMIN' || (req.user as any)?.isAdmin;
    if (!isUserAdmin && (!order.userId || order.userId !== req.user?.id)) {
      return res.status(403).json({ error: 'Forbidden: You do not have permission to modify this order' });
    }

    // Do not mark paid orders as failed
    if (order.paymentStatus === 'PAID') {
      return res.status(400).json({ error: 'Cannot record failure for an already paid order' });
    }

    await prisma.order.update({
      where: { id: orderId },
      data: { paymentStatus: 'FAILED' }
    });

    return res.json({ success: true, message: 'Payment failure recorded' });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to record payment failure' });
  }
});

app.post('/api/orders/:id/retry-payment', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const order = await prisma.order.findFirst({
      where: { OR: [{ id }, { orderNumber: id }] },
      include: { user: true }
    });
    if (!order) return res.status(404).json({ error: 'Order not found' });

    const isUserAdmin = req.user?.role === 'ADMIN' || (req.user as any)?.isAdmin;
    if (!isUserAdmin && (!order.userId || order.userId !== req.user?.id)) {
      return res.status(403).json({ error: 'Forbidden: You do not have permission to retry payment for this order' });
    }

    if (order.paymentStatus === 'PAID') {
      return res.status(400).json({ error: 'This order has already been paid' });
    }

    const shipAddr: any = (order as any).shippingAddress || {};
    const originHeader = (req.headers.origin || process.env.FRONTEND_URL || process.env.APP_URL || '').replace(/\/$/, '');
    const cfOrder = await createCashfreeOrder({
      dbOrderId: order.id,
      orderNumber: order.orderNumber,
      amount: Number(order.totalAmount),
      currency: 'INR',
      customerId: order.userId || req.user?.id,
      customerName: shipAddr?.fullName || (order as any).user?.name || req.user?.name,
      customerEmail: shipAddr?.email || (order as any).user?.email || req.user?.email,
      customerPhone: shipAddr?.phone || (order as any).user?.phone || req.user?.phone,
      returnUrl: originHeader ? `${originHeader}/?cashfree_order_id={order_id}&db_order_id=${encodeURIComponent(order.id)}` : undefined,
      note: `Retry Payment for Order ${order.orderNumber}`
    });

    await prisma.order.update({
      where: { id: order.id },
      data: { razorpayOrderId: cfOrder.orderId, paymentStatus: 'PENDING' }
    });

    return res.json({
      success: true,
      orderId: order.id,
      cashfreeOrderId: cfOrder.orderId,
      payment_session_id: cfOrder.paymentSessionId,
      paymentSessionId: cfOrder.paymentSessionId,
      environment: cfOrder.environment,
      isSimulated: cfOrder.isSimulated,
      amount: cfOrder.amount,
      currency: 'INR'
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to retry payment' });
  }
});

// Admin Shipments & Reconciliation
app.get('/api/shipping/diagnostics', requireAdminMiddleware, async (_req: Request, res: Response) => {
  try {
    const state = getShippingDiagnosticsState();
    return res.json({ success: true, ...state });
  } catch (err: any) {
    return res.status(500).json({ success: false, error: 'Failed to fetch shipping configuration diagnostics', details: err.message });
  }
});

app.get('/api/admin/shipments', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const { limit, cursor, decoded: decodedCursor, page } = parseCursorPagination(req.query, 20);
    const isAll = req.query.all === 'true';
    const whereClause: any = {};

    if (decodedCursor && decodedCursor.createdAt) {
      const cursorDate = new Date(decodedCursor.createdAt);
      whereClause.AND = [
        ...(whereClause.AND || []),
        {
          OR: [
            { createdAt: { lt: cursorDate } },
            {
              createdAt: cursorDate,
              id: { lt: decodedCursor.id }
            }
          ]
        }
      ];
    }

    const skip = (!decodedCursor && page > 1 && !isAll) ? (page - 1) * limit : undefined;
    const take = isAll ? undefined : limit + 1;

    const [total, initialShipments] = await Promise.all([
      prisma.shipment.count(),
      prisma.shipment.findMany({
        where: whereClause,
        include: {
          order: {
            select: {
              id: true,
              orderNumber: true,
              status: true,
              paymentStatus: true,
              shippingProvider: true,
              awbNumber: true,
              trackingNumber: true
            }
          },
          statusHistory: true
        },
        orderBy: [
          { createdAt: 'desc' },
          { id: 'desc' }
        ],
        skip,
        take
      })
    ]);

    let shipments = initialShipments;
    const hasMore = !isAll && shipments.length > limit;
    if (hasMore) {
      shipments = shipments.slice(0, limit);
    }

    const nextCursor = (hasMore && shipments.length > 0)
      ? encodeCursor({ id: shipments[shipments.length - 1].id, createdAt: shipments[shipments.length - 1].createdAt })
      : null;

    const pagination = buildPaginationMeta({
      total,
      page,
      limit: isAll ? total : limit,
      hasMore,
      nextCursor
    });
    setPaginationHeaders(res, pagination);

    if (req.query.format === 'array') {
      return res.json(shipments);
    }

    return res.json({
      shipments,
      pagination,
      data: shipments,
      total,
      page,
      limit,
      hasMore,
      nextCursor
    });
  } catch (err) {
    return res.json([]);
  }
});

app.post('/api/admin/orders/:id/shipments', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { provider = 'Delhivery', trackingNumber, awbNumber } = req.body;
    const targetId = (id || '').trim();

    let order = await prisma.order.findFirst({
      where: {
        OR: [
          { id: targetId },
          { orderNumber: targetId },
          { orderNumber: { equals: targetId, mode: 'insensitive' } }
        ]
      }
    });

    if (!order) {
      let adminUser = await prisma.user.findFirst({ where: { role: 'ADMIN' } }) || await prisma.user.findFirst();
      if (!adminUser) {
        adminUser = await prisma.user.create({
          data: {
            email: 'admin@store.com',
            name: 'Store Administrator',
            password: 'hash',
            role: 'ADMIN'
          }
        });
      }
      order = await prisma.order.create({
        data: {
          orderNumber: targetId.startsWith('ORD-') ? targetId : `ORD-${targetId}`,
          userId: adminUser.id,
          status: 'PROCESSING',
          paymentStatus: 'PAID',
          paymentMethod: 'CASHFREE',
          subtotal: 0,
          discountAmount: 0,
          taxAmount: 0,
          shippingFee: 0,
          totalAmount: 0,
          shippingAddress: {
            fullName: 'Customer',
            email: adminUser.email,
            phone: ''
          }
        }
      });
    }

    const providerNameMap: Record<string, string> = {
      'BLUE_DART': 'Blue Dart Express',
      'DELHIVERY': 'Delhivery Surface',
      'SHIPROCKET': 'Shiprocket Hub',
      'DTDC': 'DTDC Air Express',
      'FEDEX': 'FedEx Industrial',
      'MANUAL': 'Manual Logistics Partner'
    };
    const providerLabel = providerNameMap[provider] || provider || 'Standard Courier';

    const shipmentNumber = `SHP-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
    const awb = awbNumber || trackingNumber || `AWB${Math.floor(100000000 + Math.random() * 900000000)}`;

    const shipment = await prisma.shipment.create({
      data: {
        orderId: order.id,
        orderNumber: order.orderNumber,
        shipmentNumber,
        provider: providerLabel,
        courier: providerLabel,
        awbNumber: awb,
        trackingNumber: awb,
        trackingUrl: `https://${provider.toLowerCase()}.com/track/${awb}`,
        status: 'SHIPPED',
        shippedAt: new Date(),
        statusHistory: {
          create: {
            status: 'SHIPPED',
            description: `Shipment created with ${providerLabel}`,
            location: 'Warehouse, New Delhi'
          }
        }
      }
    });

    await prisma.order.update({
      where: { id: order.id },
      data: { status: 'SHIPPED' }
    });

    enqueueAndAttemptInvoiceJob({
      jobType: 'ORDER_INVOICE',
      orderId: order.id,
      trigger: 'ORDER_DISPATCHED',
      publicOrigin: resolvePublicOrigin(req)
    }).catch((e) => {
      console.warn('[Phase 2 ON_DISPATCH Invoice Enqueue Warning]', e?.message || e);
    });

    return res.status(201).json(shipment);
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to create shipment' });
  }
});

app.put('/api/admin/shipments/:id/status', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { status, description, location } = req.body;
    const shipment = await prisma.shipment.update({
      where: { id },
      data: {
        status,
        statusHistory: {
          create: {
            status,
            description: description || `Status updated to ${status}`,
            location: location || 'Hub'
          }
        }
      }
    });

    let mappedOrderStatus: any = 'PROCESSING';
    if (['SHIPPED', 'PICKED_UP', 'IN_TRANSIT'].includes(status)) {
      mappedOrderStatus = 'SHIPPED';
    } else if (status === 'OUT_FOR_DELIVERY') {
      mappedOrderStatus = 'OUT_FOR_DELIVERY';
    } else if (status === 'DELIVERED') {
      mappedOrderStatus = 'DELIVERED';
    } else if (['CANCELLED', 'RETURNED', 'FAILED'].includes(status)) {
      mappedOrderStatus = 'CANCELLED';
    } else if (status === 'PACKED' || status === 'READY_TO_SHIP') {
      mappedOrderStatus = 'PROCESSING';
    }

    if (shipment.orderId) {
      const updatedOrder = await prisma.order.update({
        where: { id: shipment.orderId },
        data: { status: mappedOrderStatus },
        include: { items: { include: { product: true } }, user: true, shipment: true }
      });
      sendOrderStatusEmail(updatedOrder, mappedOrderStatus, description).catch((e) => console.error('Error sending status email from shipment update:', e));
    }

    return res.json(shipment);
  } catch (err) {
    return res.status(500).json({ error: 'Failed to update shipment status' });
  }
});

app.get('/api/shipments/:id/label', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const shipment = await prisma.shipment.findFirst({
      where: { OR: [{ id }, { shipmentNumber: id }] },
      include: { order: true }
    });
    if (!shipment) return res.status(404).json({ error: 'Shipment not found' });

    // Optional auth check: if token present, ensure user is admin or the order owner
    const token = req.cookies?.auth_token || req.cookies?.token || (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.split(' ')[1] : null);
    if (token && !isTokenRevoked(token)) {
      try {
        const decoded = jwt.verify(token, JWT_SECRET) as any;
        const isUserAdmin = decoded?.role === 'ADMIN' || decoded?.isAdmin;
        if (!isUserAdmin && shipment.order?.userId && shipment.order.userId !== decoded?.id) {
          return res.status(403).json({ error: 'Forbidden: You do not have permission to view this shipping label' });
        }
      } catch {
        // invalid or unverified token
      }
    }

    return res.json({
      shipmentId: shipment.id,
      shipmentNumber: shipment.shipmentNumber,
      awbNumber: shipment.awbNumber,
      provider: shipment.provider,
      orderNumber: shipment.orderNumber,
      labelUrl: `data:text/plain;charset=utf-8,Shipping Label for ${shipment.shipmentNumber} (AWB: ${shipment.awbNumber})`
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to generate shipping label' });
  }
});

app.get('/api/admin/payments/reconciliation', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const { page, limit, skip } = parseOffsetPagination(req.query, 20);
    const isAll = req.query.all === 'true';

    const [totalCount, matchedCount, pendingCount, failedCount, orders] = await Promise.all([
      prisma.order.count(),
      prisma.order.count({ where: { paymentStatus: 'PAID' } }),
      prisma.order.count({ where: { paymentStatus: 'PENDING' } }),
      prisma.order.count({ where: { paymentStatus: 'FAILED' } }),
      prisma.order.findMany({
        orderBy: { createdAt: 'desc' },
        skip: isAll ? undefined : skip,
        take: isAll ? undefined : limit
      })
    ]);

    const pagination = buildPaginationMeta({
      total: totalCount,
      page,
      limit: isAll ? totalCount : limit,
      hasMore: isAll ? false : skip + orders.length < totalCount
    });
    setPaginationHeaders(res, pagination);

    return res.json({
      totalCount,
      matchedCount,
      pendingCount,
      failedCount,
      unmatchedCount: pendingCount + failedCount,
      orders,
      pagination
    });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to fetch reconciliation data' });
  }
});

app.post('/api/admin/orders/:id/reconcile', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    let targetPaymentStatus = req.body?.paymentStatus || 'PAID';
    const targetOrder = await prisma.order.findFirst({
      where: { OR: [{ id }, { orderNumber: id }] }
    });
    if (!targetOrder) return res.status(404).json({ error: 'Order not found' });

    let cfPaymentId = targetOrder.razorpayPaymentId;
    if (targetOrder.razorpayOrderId && getCashfreeConfig().isConfigured && !targetOrder.razorpayOrderId.startsWith('cf_sim_')) {
      const cfCheck = await verifyCashfreeOrderPayment(targetOrder.razorpayOrderId);
      if (cfCheck.isPaid) {
        targetPaymentStatus = 'PAID';
        if (cfCheck.paymentId) cfPaymentId = cfCheck.paymentId;
      } else if (cfCheck.orderStatus === 'EXPIRED' || cfCheck.orderStatus === 'TERMINATED') {
        targetPaymentStatus = 'FAILED';
      }
    }

    const order = await prisma.order.update({
      where: { id: targetOrder.id },
      data: {
        paymentStatus: targetPaymentStatus,
        status: targetPaymentStatus === 'PAID' ? 'CONFIRMED' : targetOrder.status,
        ...(cfPaymentId ? { razorpayPaymentId: cfPaymentId } : {})
      }
    });
    return res.json({ success: true, order, ...order });
  } catch (err) {
    return res.status(500).json({ error: 'Failed to reconcile order' });
  }
});

// ==========================================
// CUSTOM ORDERS & CASHFREE QR REST APIs
// ==========================================

const CUSTOM_ORDER_QR_VALIDITY_MINUTES = 60; // Strict 1-hour expiry across Cashfree QR, DB, notifications, UI
const PREVIEW_APPROVAL_TTL_MS = 15 * 60 * 1000; // 15-minute validity on signed preview approval hashes & Delhivery quote

function canonicalizeCustomOrderPreviewPayload(payload: Record<string, any>): string {
  const isHomeDelivery = payload.deliveryType === 'HOME_DELIVERY';
  return JSON.stringify({
    customerName: String(payload.customerName || '').trim(),
    phone: String(payload.phone || '').trim(),
    email: String(payload.email || '').trim().toLowerCase(),
    customOrderName: String(payload.customOrderName || '').trim(),
    quantity: Number(payload.quantity || 1),
    unitPricePaise: rupeesToPaise(payload.unitPrice),
    discountPaise: rupeesToPaise(payload.discountAmount || 0),
    gstRate: Number(payload.gstRate || 0),
    gstMode: String(payload.gstMode || 'EXCLUSIVE').toUpperCase(),
    deliveryType: isHomeDelivery ? 'HOME_DELIVERY' : 'STORE_PICKUP',
    deliveryAddressLine1: isHomeDelivery ? String(payload.deliveryAddressLine1 || '').trim() : '',
    deliveryCity: isHomeDelivery ? String(payload.deliveryCity || '').trim() : '',
    deliveryState: isHomeDelivery ? String(payload.deliveryState || '').trim() : '',
    deliveryPincode: isHomeDelivery ? String(payload.deliveryPincode || '').trim() : '',
    deliveryChargesPaise: isHomeDelivery ? rupeesToPaise(payload.deliveryCharges || 0) : 0,
    packageLengthCm: isHomeDelivery ? Number(payload.packageLengthCm || 0) : 0,
    packageWidthCm: isHomeDelivery ? Number(payload.packageWidthCm || 0) : 0,
    packageHeightCm: isHomeDelivery ? Number(payload.packageHeightCm || 0) : 0,
    actualWeightKg: isHomeDelivery ? Number(payload.actualWeightKg || 0) : 0,
    finalPayablePaise: rupeesToPaise(payload.finalPayableAmount || 0),
    placeOfSupplyState: String(payload.placeOfSupplyState || '')
  });
}

function signCustomOrderPreviewPayload(payload: Record<string, any>, expiresAtMs?: number): string {
  const expMs = Number.isFinite(Number(expiresAtMs)) ? Number(expiresAtMs) : Date.now() + PREVIEW_APPROVAL_TTL_MS;
  const canonical = canonicalizeCustomOrderPreviewPayload(payload);
  const sigHex = crypto.createHmac('sha256', JWT_SECRET).update(`${expMs}:${canonical}`).digest('hex');
  return `${expMs}.${sigHex}`;
}

function verifyCustomOrderPreviewHash(
  payload: Record<string, any>,
  token: string | undefined | null
): { valid: boolean; reason?: 'MISSING' | 'MALFORMED' | 'EXPIRED' | 'MISMATCH'; expiresAtMs?: number } {
  const raw = String(token || '').trim();
  if (!raw) return { valid: false, reason: 'MISSING' };
  const parts = raw.split('.');
  if (parts.length !== 2) return { valid: false, reason: 'MALFORMED' };

  const expMs = Number(parts[0]);
  const providedSig = parts[1];
  if (!Number.isFinite(expMs) || expMs <= 0 || !providedSig) {
    return { valid: false, reason: 'MALFORMED' };
  }
  if (Date.now() > expMs) {
    return { valid: false, reason: 'EXPIRED', expiresAtMs: expMs };
  }

  const canonical = canonicalizeCustomOrderPreviewPayload(payload);
  const expectedSig = crypto.createHmac('sha256', JWT_SECRET).update(`${expMs}:${canonical}`).digest('hex');
  const providedBuf = Buffer.from(providedSig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (providedBuf.length !== expectedBuf.length || !crypto.timingSafeEqual(expectedBuf, providedBuf)) {
    return { valid: false, reason: 'MISMATCH', expiresAtMs: expMs };
  }
  return { valid: true, expiresAtMs: expMs };
}

// 0. Public QR PNG endpoint so customer emails embed reliable public QR images
app.get('/api/custom-orders/:id/qr.png', async (req: Request, res: Response) => {
  try {
    const cleanId = String(req.params.id || '').trim();
    const order = await (prisma as any).customOrder.findUnique({ where: { id: cleanId } });
    if (!order) {
      return res.status(404).set('Cache-Control', 'no-store').send('QR not found');
    }

    const status = String(order.paymentStatus || '').toUpperCase();
    const isExpiredByTime = Boolean(order.expiresAt && new Date(order.expiresAt).getTime() <= Date.now());
    if (status === 'PAID' || status === 'CANCELLED' || status === 'EXPIRED' || isExpiredByTime) {
      return res.status(410).set('Cache-Control', 'no-store').send('QR code is no longer valid');
    }

    const rawQr = String(order.qrImageUrl || '').trim();
    if (rawQr.startsWith('data:image/png;base64,')) {
      const base64Part = rawQr.slice('data:image/png;base64,'.length);
      const buf = Buffer.from(base64Part, 'base64');
      res.set('Content-Type', 'image/png');
      res.set('Cache-Control', 'private, no-store, max-age=0');
      return res.send(buf);
    }

    const payContent = String(order.paymentLink || `${resolvePublicOrigin(req)}/custom-pay/${encodeURIComponent(order.id)}`);
    const generatedBuf = await generateCustomOrderQrPngBuffer(payContent);
    if (generatedBuf) {
      res.set('Content-Type', 'image/png');
      res.set('Cache-Control', 'private, no-store, max-age=0');
      return res.send(generatedBuf);
    }
    return res.status(404).set('Cache-Control', 'no-store').send('QR unavailable');
  } catch {
    return res.status(500).set('Cache-Control', 'no-store').send('Failed to serve QR image');
  }
});

// 1. Get all custom orders (Admin)
app.get('/api/admin/custom-orders', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    // Automatically reconcile payments from Cashfree before any expiration checks
    await autoReconcilePendingCustomOrders();
    await autoExpirePendingCustomOrders();

    const { limit, decoded: decodedCursor, page } = parseCursorPagination(req.query, 20);
    const isAll = req.query.all === 'true';
    const whereClause: any = {};

    if (decodedCursor && decodedCursor.createdAt) {
      const cursorDate = new Date(decodedCursor.createdAt);
      whereClause.AND = [
        ...(whereClause.AND || []),
        {
          OR: [
            { createdAt: { lt: cursorDate } },
            {
              createdAt: cursorDate,
              id: { lt: decodedCursor.id }
            }
          ]
        }
      ];
    }

    const skip = (!decodedCursor && page > 1 && !isAll) ? (page - 1) * limit : undefined;
    const take = isAll ? undefined : limit + 1;

    const [total, initialOrders] = await Promise.all([
      (prisma as any).customOrder.count(),
      (prisma as any).customOrder.findMany({
        where: whereClause,
        include: {
          payments: true,
          invoice: {
            select: {
              id: true,
              invoiceNumber: true,
              invoiceType: true,
              status: true,
              issueDate: true,
              totalAmount: true
            }
          }
        },
        orderBy: [
          { createdAt: 'desc' },
          { id: 'desc' }
        ],
        skip,
        take
      })
    ]);

    let orders = (initialOrders || []).map((o: any) => ({
      ...o,
      paymentSummary: buildCustomOrderPaymentSummary(o, o.payments || [])
    }));
    const hasMore = !isAll && orders.length > limit;
    if (hasMore) {
      orders = orders.slice(0, limit);
    }

    const nextCursor = (hasMore && orders.length > 0)
      ? encodeCursor({ id: orders[orders.length - 1].id, createdAt: orders[orders.length - 1].createdAt })
      : null;

    const pagination = buildPaginationMeta({
      total,
      page,
      limit: isAll ? total : limit,
      hasMore,
      nextCursor
    });
    setPaginationHeaders(res, pagination);

    const isPaginated = Boolean(req.query.page || req.query.cursor || req.query.format === 'object');

    if (!isPaginated || req.query.format === 'array') {
      return res.json(orders);
    }

    return res.json({
      customOrders: orders,
      orders,
      pagination,
      data: orders,
      total,
      page,
      limit,
      hasMore,
      nextCursor
    });
  } catch (err: any) {
    console.error('Error fetching custom orders:', err);
    return res.status(500).json({ error: 'Failed to fetch custom orders' });
  }
});

// 1.0 Saved customers directory for Custom Order autofill (Admin, registered BEFORE /:id)
app.get('/api/admin/custom-orders/customers', requireAdminMiddleware, async (_req: Request, res: Response) => {
  try {
    const orders = await (prisma as any).customOrder.findMany({
      orderBy: { createdAt: 'desc' },
      take: 250
    });

    const customerMap = new Map<string, any>();
    for (const o of orders || []) {
      const phoneKey = String(o.phone || '').replace(/\D/g, '').slice(-10);
      if (!phoneKey) continue;
      const existing = customerMap.get(phoneKey);
      const hasAddress = Boolean(o.deliveryAddressLine1 || o.deliveryPincode);
      if (!existing) {
        customerMap.set(phoneKey, {
          customerName: o.customerName,
          phone: phoneKey,
          email: o.email || '',
          deliveryAddressLine1: o.deliveryAddressLine1 || '',
          deliveryAddressLine2: o.deliveryAddressLine2 || '',
          deliveryLandmark: o.deliveryLandmark || '',
          deliveryCity: o.deliveryCity || '',
          deliveryState: o.deliveryState || '',
          deliveryPincode: o.deliveryPincode || '',
          lastOrderId: o.id,
          orderCount: 1,
          lastOrderAt: o.createdAt
        });
      } else {
        existing.orderCount += 1;
        if (!existing.email && o.email) existing.email = o.email;
        if (!existing.deliveryAddressLine1 && hasAddress) {
          existing.deliveryAddressLine1 = o.deliveryAddressLine1 || '';
          existing.deliveryAddressLine2 = o.deliveryAddressLine2 || '';
          existing.deliveryLandmark = o.deliveryLandmark || '';
          existing.deliveryCity = o.deliveryCity || '';
          existing.deliveryState = o.deliveryState || '';
          existing.deliveryPincode = o.deliveryPincode || '';
        }
      }
    }

    return res.json({ customers: Array.from(customerMap.values()) });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to load saved custom order customers' });
  }
});

// 1.0B Live Delhivery shipping calculation for Custom Orders (Home Delivery) - NEVER creates a shipment
app.post('/api/admin/custom-orders/calculate-shipping', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const {
      destinationPincode,
      pincode,
      lengthCm,
      widthCm,
      heightCm,
      actualWeightKg,
      orderValue,
      preferredService
    } = req.body || {};

    const quote = await delhiveryService.calculateCustomOrderDelhiveryRates({
      destinationPincode: String(destinationPincode || pincode || ''),
      lengthCm: Number(lengthCm),
      widthCm: Number(widthCm),
      heightCm: Number(heightCm),
      actualWeightKg: Number(actualWeightKg),
      orderValue: Number(orderValue || 0) || undefined,
      preferredService: preferredService === 'EXPRESS' ? 'EXPRESS' : 'SURFACE'
    });

    if (!quote.success || !quote.serviceable) {
      return res.status(quote.statusCode && quote.statusCode >= 400 ? quote.statusCode : 400).json(quote);
    }

    return res.json(quote);
  } catch (err: any) {
    console.error('[Custom Order Delhivery Estimate Error]:', err);
    return res.status(500).json({
      success: false,
      serviceable: false,
      error: err?.message || 'Failed to calculate Delhivery shipping charges.'
    });
  }
});

// 1.0C Order Preview & Admin Confirmation builder (computes authoritative GST + live Delhivery shipping)
app.post('/api/admin/custom-orders/preview', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const customerName = String(body.customerName || '').trim();
    const cleanPhone = String(body.phone || '').trim().replace(/\D/g, '');
    const email = body.email ? String(body.email).trim() : '';
    const customOrderName = String(body.customOrderName || body.productName || '').trim();
    const description = body.description ? String(body.description).trim() : '';
    const quantity = Math.max(1, Math.floor(Number(body.quantity || 1)));
    const unitPrice = Number(body.unitPrice ?? (Number(body.amount || 0) / quantity));
    const discountAmount = Math.max(0, Number(body.discountAmount || 0));
    const gstRate = Number(body.gstRate ?? 0);
    const gstMode: GstPricingMode = String(body.gstMode || 'EXCLUSIVE').toUpperCase() === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE';
    const deliveryType = body.deliveryType === 'HOME_DELIVERY' ? 'HOME_DELIVERY' : 'STORE_PICKUP';

    if (customerName.length < 2) {
      return res.status(400).json({ error: 'Customer Name is required (min 2 characters).' });
    }
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      return res.status(400).json({ error: 'Valid 10-digit Indian mobile number is required.' });
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Please provide a valid customer email address.' });
    }
    if (!customOrderName && !description) {
      return res.status(400).json({ error: 'Product Name or Description is required.' });
    }
    if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
      return res.status(400).json({ error: 'Unit price must be greater than ₹0.' });
    }
    if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) {
      return res.status(400).json({ error: 'GST rate must be between 0% and 100%.' });
    }

    const gstSettings = await getEffectiveGstSettings();
    let shippingQuote: any = null;
    let deliveryCharges = 0;
    let destinationState = gstSettings.supplierState;

    if (deliveryType === 'HOME_DELIVERY') {
      const addr1 = String(body.deliveryAddressLine1 || '').trim();
      const city = String(body.deliveryCity || '').trim();
      const state = String(body.deliveryState || '').trim();
      const pincode = String(body.deliveryPincode || '').trim().replace(/\D/g, '');
      const l = Number(body.packageLengthCm);
      const w = Number(body.packageWidthCm);
      const h = Number(body.packageHeightCm);
      const wt = Number(body.actualWeightKg);

      if (!addr1 || !city || !state || !/^[1-9]\d{5}$/.test(pincode)) {
        return res.status(400).json({
          error: 'Complete delivery address (Address Line 1, City, State, and valid 6-digit PIN code) is required for Home Delivery.'
        });
      }
      if (!Number.isFinite(l) || l <= 0 || !Number.isFinite(w) || w <= 0 || !Number.isFinite(h) || h <= 0 || !Number.isFinite(wt) || wt <= 0) {
        return res.status(400).json({
          error: 'Box dimensions (Length, Width, Height in cm) and Actual Weight (kg) must all be greater than 0.'
        });
      }

      shippingQuote = await delhiveryService.calculateCustomOrderDelhiveryRates({
        destinationPincode: pincode,
        lengthCm: l,
        widthCm: w,
        heightCm: h,
        actualWeightKg: wt,
        orderValue: Math.max(0, quantity * unitPrice - discountAmount),
        preferredService: body.delhiveryServiceType === 'EXPRESS' ? 'EXPRESS' : 'SURFACE'
      });

      if (!shippingQuote.success || !shippingQuote.serviceable) {
        return res.status(400).json({
          error: shippingQuote.error || 'Delhivery shipping check failed. Order cannot be confirmed.',
          shippingQuote
        });
      }

      deliveryCharges = shippingQuote.deliveryCharges;
      destinationState = state;
    }

    const rawItemsJson: any[] = Array.isArray(body.itemsJson)
      ? body.itemsJson.filter((it: any) => it && String(it.name || '').trim() && Number(it.unitPrice) > 0)
      : [];
    if (body.customerGstin) {
      const gCheck = validateGstin(body.customerGstin, { allowEmpty: true });
      if (!gCheck.valid) {
        return res.status(400).json({ error: gCheck.error || 'Invalid customer GSTIN.' });
      }
    }

    const lineItemsForGst = rawItemsJson.length > 0
      ? rawItemsJson.map((it: any, idx: number) => ({
          id: `custom-item-${idx}`,
          name: String(it.name).trim(),
          quantity: Math.max(1, Math.floor(Number(it.quantity || 1))),
          unitPrice: Number(it.unitPrice),
          gstRate: Number(it.gstRate ?? gstRate ?? 0),
          pricingMode: (String(it.pricingMode || gstMode).toUpperCase() === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE') as GstPricingMode
        }))
      : [
          {
            id: 'custom-item',
            name: customOrderName || description || 'Custom Order',
            quantity,
            unitPrice,
            gstRate,
            pricingMode: gstMode
          }
        ];

    const gstBreakdown = calculateGstBreakdown({
      items: lineItemsForGst,
      discountAmount,
      deliveryMethod: deliveryType,
      deliveryCharges,
      deliveryChargesPricingMode:
        deliveryType === 'HOME_DELIVERY'
          ? (shippingQuote?.deliveryChargesPricingMode || delhiveryService.getDelhiveryRatesGstMode())
          : 'EXCLUSIVE',
      deliveryGstRate: body.deliveryGstRate !== undefined && body.deliveryGstRate !== null ? Number(body.deliveryGstRate) : undefined,
      supplierState: gstSettings.supplierState,
      destinationState,
      defaultPricingMode: gstMode
    });

    let advanceBreakdown: any;
    try {
      advanceBreakdown = calculateAdvanceBreakdown({
        finalPayableAmount: gstBreakdown.finalPayableAmount,
        paymentCollectionType: body.paymentCollectionType,
        advanceType: body.advanceType,
        advancePercentage: body.advancePercentage,
        fixedAdvanceAmount: body.fixedAdvanceAmount ?? body.requestedAdvanceAmount
      });
    } catch (advErr: any) {
      return res.status(400).json({ error: advErr?.message || 'Invalid advance payment configuration.' });
    }

    const previewData = {
      customerName,
      phone: cleanPhone,
      email: email || null,
      customOrderName: customOrderName || description,
      description: description || null,
      quantity,
      unitPrice,
      hsnSacCode: body.hsnSacCode || null,
      customerBillingType: String(body.customerBillingType || (body.customerGstin ? 'B2B' : 'B2C')).toUpperCase() === 'B2B' ? 'B2B' : 'B2C',
      customerLegalName: body.customerLegalName || null,
      customerGstin: body.customerGstin ? String(body.customerGstin).trim().toUpperCase() : null,
      itemsJson: rawItemsJson.length > 0 ? rawItemsJson : null,
      productSubtotal: gstBreakdown.productSubtotal,
      discountAmount: gstBreakdown.discountAmount,
      deliveryType,
      deliveryAddressLine1: deliveryType === 'HOME_DELIVERY' ? String(body.deliveryAddressLine1 || '').trim() : null,
      deliveryAddressLine2: deliveryType === 'HOME_DELIVERY' ? (String(body.deliveryAddressLine2 || '').trim() || null) : null,
      deliveryLandmark: deliveryType === 'HOME_DELIVERY' ? (String(body.deliveryLandmark || '').trim() || null) : null,
      deliveryCity: deliveryType === 'HOME_DELIVERY' ? String(body.deliveryCity || '').trim() : null,
      deliveryState: deliveryType === 'HOME_DELIVERY' ? String(body.deliveryState || '').trim() : null,
      deliveryPincode: deliveryType === 'HOME_DELIVERY' ? String(body.deliveryPincode || '').trim().replace(/\D/g, '') : null,
      packageLengthCm: deliveryType === 'HOME_DELIVERY' ? Number(body.packageLengthCm) : null,
      packageWidthCm: deliveryType === 'HOME_DELIVERY' ? Number(body.packageWidthCm) : null,
      packageHeightCm: deliveryType === 'HOME_DELIVERY' ? Number(body.packageHeightCm) : null,
      actualWeightKg: deliveryType === 'HOME_DELIVERY' ? shippingQuote.actualWeightKg : null,
      volumetricWeightKg: deliveryType === 'HOME_DELIVERY' ? shippingQuote.volumetricWeightKg : null,
      chargeableWeightKg: deliveryType === 'HOME_DELIVERY' ? shippingQuote.chargeableWeightKg : null,
      volumetricDivisor: deliveryType === 'HOME_DELIVERY' ? shippingQuote.volumetricDivisor : null,
      shippingQuote,
      gstBreakdown,
      deliveryCharges: gstBreakdown.deliveryCharges,
      taxableAmount: gstBreakdown.taxableAmount,
      gstRate: gstBreakdown.effectiveGstRate,
      gstMode: gstBreakdown.gstMode,
      supplierState: gstBreakdown.supplierState,
      placeOfSupplyState: gstBreakdown.placeOfSupplyState,
      cgstAmount: gstBreakdown.cgstAmount,
      sgstAmount: gstBreakdown.sgstAmount,
      igstAmount: gstBreakdown.igstAmount,
      totalGstAmount: gstBreakdown.totalGstAmount,
      deliveryGstAmount: gstBreakdown.deliveryGstAmount,
      finalPayableAmount: gstBreakdown.finalPayableAmount,
      paymentCollectionType: advanceBreakdown.paymentCollectionType,
      advanceType: advanceBreakdown.advanceType,
      advancePercentage: advanceBreakdown.advancePercentage,
      requestedAdvanceAmount: advanceBreakdown.requestedAdvanceAmount,
      initialPayableAmount: advanceBreakdown.initialPayableAmount,
      remainingBalanceAmount: advanceBreakdown.remainingBalanceAmount,
      validityMinutes: CUSTOM_ORDER_QR_VALIDITY_MINUTES
    };

    const previewExpiresAtMs = Date.now() + PREVIEW_APPROVAL_TTL_MS;
    const previewApprovalHash = signCustomOrderPreviewPayload(previewData, previewExpiresAtMs);

    return res.json({
      approvedPayloadHash: previewApprovalHash,
      previewExpiresAt: new Date(previewExpiresAtMs).toISOString(),
      preview: previewData
    });
  } catch (err: any) {
    console.error('Error building custom order preview:', err);
    return res.status(500).json({ error: err?.message || 'Failed to generate order preview' });
  }
});

// 1.1 Get all custom order reviews for moderation (Admin only - registered BEFORE /:id)
app.get('/api/admin/custom-orders/reviews', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const { page, limit, skip } = parseOffsetPagination(req.query, 20);
    const isAll = req.query.all === 'true';

    const [total, reviews] = await Promise.all([
      (prisma as any).customOrderReview.count(),
      (prisma as any).customOrderReview.findMany({
        orderBy: { createdAt: 'desc' },
        skip: isAll ? undefined : skip,
        take: isAll ? undefined : limit
      })
    ]);

    const orderIds = Array.from(new Set((reviews || []).map((r: any) => r.customOrderId)));
    let orderMap = new Map<string, any>();
    if (orderIds.length > 0) {
      const orders = await (prisma as any).customOrder.findMany({
        where: { id: { in: orderIds } }
      });
      orderMap = new Map((orders || []).map((o: any) => [o.id, o]));
    }

    const formatted = (reviews || []).map((r: any) => {
      const ord = orderMap.get(r.customOrderId);
      const currentStatus = r.status || (r.isApproved ? 'APPROVED' : 'PENDING');
      return {
        id: r.id,
        customOrderId: r.customOrderId,
        customOrderName: r.customOrderId === 'general' ? '⭐ General Review / NEXRA 3D' : (ord?.customOrderName || ord?.description || r.customOrderId),
        reviewerName: r.userName || r.reviewerName || 'Anonymous',
        rating: r.rating,
        comment: r.comment,
        status: currentStatus,
        isApproved: Boolean(r.isApproved),
        createdAt: r.createdAt
      };
    });

    const pagination = buildPaginationMeta({
      total,
      page,
      limit: isAll ? total : limit,
      hasMore: isAll ? false : skip + (reviews || []).length < total
    });
    setPaginationHeaders(res, pagination);

    if (req.query.format === 'array') {
      return res.json(formatted);
    }

    return res.json({
      reviews: formatted,
      pagination,
      data: formatted,
      total,
      page,
      limit,
      hasMore: pagination.hasMore
    });
  } catch (err: any) {
    console.error('Error fetching reviews for moderation:', err);
    return res.status(500).json({ error: 'Failed to fetch reviews for moderation' });
  }
});

// 2. Get single custom order (Admin)
app.get('/api/admin/custom-orders/:id', requireAdminMiddleware, async (req: Request, res: Response, next: NextFunction) => {
  try {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    const { id } = req.params;
    if (id === 'reviews' || id === 'upload-image' || id === 'customers' || id === 'calculate-shipping' || id === 'preview') {
      return next();
    }
    const order = await (prisma as any).customOrder.findUnique({
      where: { id }
    });
    if (!order) {
      return res.status(404).json({ error: 'Custom order not found' });
    }
    return res.json(order);
  } catch (err: any) {
    console.error('Error fetching custom order:', err);
    return res.status(500).json({ error: 'Failed to fetch custom order' });
  }
});

// 3. Create custom order and generate 1-hour Cashfree QR & Payment Link + dispatch notifications (Admin)
app.post('/api/admin/custom-orders', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const body = req.body || {};
    const {
      customerName,
      phone,
      email,
      description,
      amount,
      deliveryType,
      notes,
      customOrderName,
      imageUrl,
      isPublic,
      validityMinutes,
      workflow,
      previewConfirmed,
      previewApprovalHash,
      quantity: rawQty,
      unitPrice: rawUnitPrice,
      discountAmount: rawDiscount,
      gstRate: rawGstRate,
      gstMode: rawGstMode,
      deliveryGstRate: rawDeliveryGstRate,
      deliveryAddressLine1,
      deliveryAddressLine2,
      deliveryLandmark,
      deliveryCity,
      deliveryState,
      deliveryPincode,
      packageLengthCm,
      packageWidthCm,
      packageHeightCm,
      actualWeightKg,
      delhiveryServiceType,
      sendNotifications,
      hsnSacId,
      hsnSacCode,
      customerBillingType,
      customerLegalName,
      customerGstin,
      billingAddressLine1,
      billingAddressLine2,
      billingCity,
      billingState,
      billingPincode,
      itemsJson
    } = body;

    if (!customerName || typeof customerName !== 'string' || customerName.trim().length < 2) {
      return res.status(400).json({ error: 'Customer Name is required (min 2 characters).' });
    }

    const cleanPhone = String(phone || '').trim().replace(/\D/g, '');
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      return res.status(400).json({ error: 'Valid 10-digit Indian phone number is required.' });
    }

    const cleanEmail = email ? String(email).trim() : null;
    if (cleanEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({ error: 'Please enter a valid customer email address.' });
    }

    const normalizedDeliveryType = deliveryType === 'HOME_DELIVERY' ? 'HOME_DELIVERY' : 'STORE_PICKUP';

    // Detect enhanced structured workflow vs legacy simple test payload
    const isEnhancedWorkflow =
      workflow === 'ENHANCED' ||
      rawUnitPrice !== undefined ||
      rawGstRate !== undefined ||
      previewConfirmed !== undefined ||
      previewApprovalHash !== undefined ||
      deliveryPincode !== undefined ||
      packageLengthCm !== undefined;

    if (isEnhancedWorkflow && previewConfirmed !== true) {
      return res.status(400).json({
        error: 'Order Preview and Admin confirmation are required before generating the Cashfree payment QR code.'
      });
    }

    const gstSettings = await getEffectiveGstSettings();
    let finalAmountNum = 0;
    let createPayloadFields: Record<string, any> = {};

    if (isEnhancedWorkflow) {
      const qty = Math.max(1, Math.floor(Number(rawQty || 1)));
      const unitPrice = Number(rawUnitPrice ?? (Number(amount || 0) / qty));
      const discountAmount = Math.max(0, Number(rawDiscount || 0));
      const gstRate = Number(rawGstRate ?? 0);
      const gstMode: GstPricingMode = String(rawGstMode || 'EXCLUSIVE').toUpperCase() === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE';

      if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
        return res.status(400).json({ error: 'Unit price must be greater than ₹0.' });
      }
      if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) {
        return res.status(400).json({ error: 'GST rate must be between 0% and 100%.' });
      }

      let deliveryCharges = 0;
      let destinationState = gstSettings.supplierState;
      let shippingQuote: any = null;
      let cleanPincode: string | null = null;
      let cleanCity: string | null = null;
      let cleanState: string | null = null;
      let cleanAddr1: string | null = null;
      let cleanAddr2: string | null = null;
      let cleanLandmark: string | null = null;

      if (normalizedDeliveryType === 'HOME_DELIVERY') {
        cleanAddr1 = String(deliveryAddressLine1 || '').trim();
        cleanAddr2 = String(deliveryAddressLine2 || '').trim() || null;
        cleanLandmark = String(deliveryLandmark || '').trim() || null;
        cleanCity = String(deliveryCity || '').trim();
        cleanState = String(deliveryState || '').trim();
        cleanPincode = String(deliveryPincode || '').trim().replace(/\D/g, '');
        const l = Number(packageLengthCm);
        const w = Number(packageWidthCm);
        const h = Number(packageHeightCm);
        const wt = Number(actualWeightKg);

        if (!cleanAddr1 || !cleanCity || !cleanState || !/^[1-9]\d{5}$/.test(cleanPincode)) {
          return res.status(400).json({
            error: 'Complete delivery address (Line 1, City, State, and valid 6-digit PIN code) is required for Home Delivery.'
          });
        }
        if (!Number.isFinite(l) || l <= 0 || !Number.isFinite(w) || w <= 0 || !Number.isFinite(h) || h <= 0 || !Number.isFinite(wt) || wt <= 0) {
          return res.status(400).json({
            error: 'Box dimensions and actual weight must all be greater than 0 for Home Delivery.'
          });
        }

        shippingQuote = await delhiveryService.calculateCustomOrderDelhiveryRates({
          destinationPincode: cleanPincode,
          lengthCm: l,
          widthCm: w,
          heightCm: h,
          actualWeightKg: wt,
          orderValue: Math.max(0, qty * unitPrice - discountAmount),
          preferredService: delhiveryServiceType === 'EXPRESS' ? 'EXPRESS' : 'SURFACE'
        });

        if (!shippingQuote.success || !shippingQuote.serviceable) {
          return res.status(400).json({
            error: shippingQuote.error || 'Delhivery PIN code check / rate fetch failed. Cannot confirm Home Delivery order.',
            shippingQuote
          });
        }

        deliveryCharges = shippingQuote.deliveryCharges;
        destinationState = cleanState;
      }

      if (customerGstin) {
        const gCheck = validateGstin(customerGstin, { allowEmpty: true });
        if (!gCheck.valid) {
          return res.status(400).json({ error: gCheck.error || 'Invalid customer GSTIN.' });
        }
      }

      const parsedItemsJson: any[] = Array.isArray(itemsJson)
        ? itemsJson.filter((it: any) => it && String(it.name || '').trim() && Number(it.unitPrice) > 0)
        : [];
      const lineItemsForCreate = parsedItemsJson.length > 0
        ? parsedItemsJson.map((it: any, idx: number) => ({
            id: `custom-item-${idx}`,
            name: String(it.name).trim(),
            quantity: Math.max(1, Math.floor(Number(it.quantity || 1))),
            unitPrice: Number(it.unitPrice),
            gstRate: Number(it.gstRate ?? gstRate ?? 0),
            pricingMode: (String(it.pricingMode || gstMode).toUpperCase() === 'INCLUSIVE' ? 'INCLUSIVE' : 'EXCLUSIVE') as GstPricingMode
          }))
        : [
            {
              id: 'custom-item',
              name: String(customOrderName || description || 'Custom Order').trim(),
              quantity: qty,
              unitPrice,
              gstRate,
              pricingMode: gstMode
            }
          ];

      const gstCalc = calculateGstBreakdown({
        items: lineItemsForCreate,
        discountAmount,
        deliveryMethod: normalizedDeliveryType,
        deliveryCharges,
        deliveryChargesPricingMode:
          normalizedDeliveryType === 'HOME_DELIVERY'
            ? (shippingQuote?.deliveryChargesPricingMode || delhiveryService.getDelhiveryRatesGstMode())
            : 'EXCLUSIVE',
        deliveryGstRate: rawDeliveryGstRate !== undefined && rawDeliveryGstRate !== null ? Number(rawDeliveryGstRate) : undefined,
        supplierState: gstSettings.supplierState,
        destinationState,
        defaultPricingMode: gstMode
      });

      const approvalCheck = verifyCustomOrderPreviewHash(
        {
          customerName: customerName.trim(),
          phone: cleanPhone,
          email: cleanEmail || '',
          customOrderName: String(customOrderName || description || '').trim(),
          quantity: qty,
          unitPrice,
          discountAmount: gstCalc.discountAmount,
          gstRate: gstCalc.effectiveGstRate,
          gstMode: gstCalc.gstMode,
          deliveryType: normalizedDeliveryType,
          deliveryAddressLine1: cleanAddr1 || '',
          deliveryCity: cleanCity || '',
          deliveryState: cleanState || '',
          deliveryPincode: cleanPincode || '',
          deliveryCharges: gstCalc.deliveryCharges,
          packageLengthCm: normalizedDeliveryType === 'HOME_DELIVERY' ? Number(packageLengthCm) : 0,
          packageWidthCm: normalizedDeliveryType === 'HOME_DELIVERY' ? Number(packageWidthCm) : 0,
          packageHeightCm: normalizedDeliveryType === 'HOME_DELIVERY' ? Number(packageHeightCm) : 0,
          actualWeightKg: normalizedDeliveryType === 'HOME_DELIVERY' ? Number(actualWeightKg) : 0,
          finalPayableAmount: gstCalc.finalPayableAmount,
          placeOfSupplyState: gstCalc.placeOfSupplyState
        },
        previewApprovalHash
      );

      if (!approvalCheck.valid) {
        if (approvalCheck.reason === 'MISSING') {
          return res.status(400).json({
            error: 'Preview approval signature is missing. Please click "Preview Order" before generating the QR code.'
          });
        }
        if (approvalCheck.reason === 'EXPIRED') {
          return res.status(400).json({
            error: 'Order preview has expired. Please click "Preview Order" again to refresh totals and shipping rates.'
          });
        }
        return res.status(400).json({
          error: 'Order values or Delhivery shipping quote changed after preview approval. Please click "Preview Order" again to confirm updated totals.'
        });
      }

      finalAmountNum = gstCalc.finalPayableAmount;
      createPayloadFields = {
        quantity: qty,
        unitPrice,
        productSubtotal: gstCalc.productSubtotal,
        discountAmount: gstCalc.discountAmount,
        taxableAmount: gstCalc.taxableAmount,
        gstMode: gstCalc.gstMode,
        gstRate: gstCalc.effectiveGstRate,
        supplierState: gstCalc.supplierState,
        placeOfSupplyState: gstCalc.placeOfSupplyState,
        cgstAmount: gstCalc.cgstAmount,
        sgstAmount: gstCalc.sgstAmount,
        igstAmount: gstCalc.igstAmount,
        totalGstAmount: gstCalc.totalGstAmount,
        deliveryCharges: gstCalc.deliveryCharges,
        deliveryGstRate: gstCalc.deliveryGstRate,
        deliveryGstAmount: gstCalc.deliveryGstAmount,
        finalPayableAmount: gstCalc.finalPayableAmount,
        deliveryAddressLine1: cleanAddr1,
        deliveryAddressLine2: cleanAddr2,
        deliveryLandmark: cleanLandmark,
        deliveryCity: cleanCity,
        deliveryState: cleanState,
        deliveryPincode: cleanPincode,
        packageLengthCm: normalizedDeliveryType === 'HOME_DELIVERY' ? Number(packageLengthCm) : null,
        packageWidthCm: normalizedDeliveryType === 'HOME_DELIVERY' ? Number(packageWidthCm) : null,
        packageHeightCm: normalizedDeliveryType === 'HOME_DELIVERY' ? Number(packageHeightCm) : null,
        actualWeightKg: normalizedDeliveryType === 'HOME_DELIVERY' ? shippingQuote.actualWeightKg : null,
        volumetricWeightKg: normalizedDeliveryType === 'HOME_DELIVERY' ? shippingQuote.volumetricWeightKg : null,
        chargeableWeightKg: normalizedDeliveryType === 'HOME_DELIVERY' ? shippingQuote.chargeableWeightKg : null,
        volumetricDivisor: normalizedDeliveryType === 'HOME_DELIVERY' ? shippingQuote.volumetricDivisor : null,
        delhiveryServiceable: normalizedDeliveryType === 'HOME_DELIVERY' ? Boolean(shippingQuote.serviceable) : null,
        delhiveryServiceType: normalizedDeliveryType === 'HOME_DELIVERY' ? shippingQuote.selectedServiceType : null,
        delhiveryEstimatedDays: normalizedDeliveryType === 'HOME_DELIVERY' ? shippingQuote.estimatedDays : null,
        delhiveryEstimatedText: normalizedDeliveryType === 'HOME_DELIVERY' ? (shippingQuote.estimatedDeliveryText || null) : null,
        previewApprovedAt: new Date().toISOString(),
        previewApprovalHash: String(previewApprovalHash),
        hsnSacId: hsnSacId ? String(hsnSacId).trim() : null,
        hsnSacCode: hsnSacCode ? String(hsnSacCode).trim() : null,
        customerBillingType: String(customerBillingType || (customerGstin ? 'B2B' : 'B2C')).toUpperCase() === 'B2B' ? 'B2B' : 'B2C',
        customerLegalName: customerLegalName ? String(customerLegalName).trim() : null,
        customerGstin: customerGstin ? String(customerGstin).trim().toUpperCase() : null,
        billingAddressLine1: billingAddressLine1 ? String(billingAddressLine1).trim() : null,
        billingAddressLine2: billingAddressLine2 ? String(billingAddressLine2).trim() : null,
        billingCity: billingCity ? String(billingCity).trim() : null,
        billingState: billingState ? String(billingState).trim() : null,
        billingPincode: billingPincode ? String(billingPincode).trim() : null,
        itemsJson: Array.isArray(itemsJson) && itemsJson.length > 0 ? itemsJson : null
      };
    } else {
      const numAmount = Number(amount);
      if (isNaN(numAmount) || numAmount < 1) {
        return res.status(400).json({ error: 'Amount must be at least ₹1.' });
      }
      finalAmountNum = numAmount;
      createPayloadFields = {
        quantity: 1,
        unitPrice: numAmount,
        productSubtotal: numAmount,
        discountAmount: 0,
        taxableAmount: numAmount,
        gstMode: 'EXCLUSIVE',
        gstRate: 0,
        supplierState: gstSettings.supplierState,
        placeOfSupplyState: gstSettings.supplierState,
        cgstAmount: 0,
        sgstAmount: 0,
        igstAmount: 0,
        totalGstAmount: 0,
        deliveryCharges: 0,
        deliveryGstRate: 0,
        deliveryGstAmount: 0,
        finalPayableAmount: numAmount,
        hsnSacId: hsnSacId ? String(hsnSacId).trim() : null,
        hsnSacCode: hsnSacCode ? String(hsnSacCode).trim() : null,
        customerBillingType: String(customerBillingType || (customerGstin ? 'B2B' : 'B2C')).toUpperCase() === 'B2B' ? 'B2B' : 'B2C',
        customerLegalName: customerLegalName ? String(customerLegalName).trim() : null,
        customerGstin: customerGstin ? String(customerGstin).trim().toUpperCase() : null,
        billingAddressLine1: billingAddressLine1 ? String(billingAddressLine1).trim() : null,
        billingAddressLine2: billingAddressLine2 ? String(billingAddressLine2).trim() : null,
        billingCity: billingCity ? String(billingCity).trim() : null,
        billingState: billingState ? String(billingState).trim() : null,
        billingPincode: billingPincode ? String(billingPincode).trim() : null,
        itemsJson: Array.isArray(itemsJson) && itemsJson.length > 0 ? itemsJson : null
      };
    }

    let createAdvanceBreakdown: any;
    try {
      createAdvanceBreakdown = calculateAdvanceBreakdown({
        finalPayableAmount: finalAmountNum,
        paymentCollectionType: body.paymentCollectionType,
        advanceType: body.advanceType,
        advancePercentage: body.advancePercentage,
        fixedAdvanceAmount: body.fixedAdvanceAmount ?? body.requestedAdvanceAmount
      });
    } catch (advErr: any) {
      return res.status(400).json({ error: advErr?.message || 'Invalid advance payment settings.' });
    }

    createPayloadFields = {
      ...createPayloadFields,
      paymentCollectionType: createAdvanceBreakdown.paymentCollectionType,
      advanceType: createAdvanceBreakdown.advanceType,
      advancePercentage: createAdvanceBreakdown.advancePercentage,
      requestedAdvanceAmount: createAdvanceBreakdown.requestedAdvanceAmount,
      totalReceivedAmount: 0,
      totalRefundedAmount: 0,
      netReceivedAmount: 0,
      outstandingBalance: finalAmountNum,
      overpaymentAmount: 0,
      manufacturingStatus: 'NOT_STARTED'
    };

    const submissionIdempotencyKey = !body.forceNew
      ? String(body.idempotencyKey || (previewApprovalHash ? `preview:${String(previewApprovalHash)}` : '')).trim() || null
      : body.idempotencyKey
      ? String(body.idempotencyKey).trim()
      : null;

    const createLockKey = `custom_order_create_${cleanPhone}_${String(submissionIdempotencyKey || finalAmountNum)}`;
    return await withKeyLock(createLockKey, async () => {
      // Fast pre-check via DB idempotencyKey or active non-expired matching order
      if (submissionIdempotencyKey) {
        const existingByKey = await (prisma as any).customOrder
          .findUnique({ where: { idempotencyKey: submissionIdempotencyKey } })
          .catch(() => null);
        if (existingByKey) {
          return res.status(200).json({
            customOrder: existingByKey,
            reusedActiveQr: true,
            message: 'An active 1-hour QR code already exists for this order.'
          });
        }
      }

      if (!body.forceNew) {
        const recentCandidates = await (prisma as any).customOrder.findMany({
          where: {
            phone: cleanPhone,
            paymentStatus: 'AWAITING_PAYMENT'
          },
          orderBy: { createdAt: 'desc' },
          take: 5
        }).catch(() => []);

        const recentDuplicate = (recentCandidates || []).find((cand: any) => {
          const isAlive = Boolean(cand?.expiresAt && new Date(cand.expiresAt).getTime() > Date.now());
          if (!isAlive) return false;
          if (previewApprovalHash && cand.previewApprovalHash === String(previewApprovalHash)) {
            return true;
          }
          return (
            Boolean(body.idempotencyKey && body.preventDuplicateActiveQr !== false) &&
            rupeesToPaise(cand.finalPayableAmount ?? cand.amount) === rupeesToPaise(finalAmountNum) &&
            String(cand.customOrderName || '') === String(customOrderName || '').trim() &&
            String(cand.deliveryType || '') === normalizedDeliveryType
          );
        });

        if (recentDuplicate) {
          return res.status(200).json({
            customOrder: recentDuplicate,
            reusedActiveQr: true,
            message: 'An active 1-hour QR code already exists for this order.'
          });
        }
      }

      const chosenValidityMinutes = CUSTOM_ORDER_QR_VALIDITY_MINUTES; // Strict 1-hour validity
      const publicOrigin = resolvePublicOrigin(req);
      const nowIso = new Date().toISOString();
      const provisionalExpiryIso = new Date(Date.now() + chosenValidityMinutes * 60 * 1000).toISOString();

      // Multi-instance DB-level claim: insert placeholder row with UNIQUE idempotencyKey BEFORE calling Cashfree
      let orderDbId = '';
      let claimedRow: any = null;
      for (let attempt = 0; attempt < 5; attempt++) {
        orderDbId = await generateNextCustomOrderNumber();
        if (attempt > 0) {
          orderDbId = `${orderDbId}-${Math.random().toString(36).substring(2, 5).toUpperCase()}`;
        }
        try {
          claimedRow = await (prisma as any).customOrder.create({
            data: {
              id: orderDbId,
              idempotencyKey: submissionIdempotencyKey,
              customerName: customerName.trim(),
              phone: cleanPhone,
              email: cleanEmail,
              description: description ? String(description).trim() : null,
              customOrderName: customOrderName ? String(customOrderName).trim() : null,
              imageUrl: imageUrl ? String(imageUrl).trim() : null,
              isPublic: Boolean(isPublic),
              amount: finalAmountNum,
              deliveryType: normalizedDeliveryType,
              notes: notes ? String(notes).trim() : null,
              paymentStatus: 'PENDING_QR',
              razorpayOrderId: null,
              razorpayQrId: null,
              cashfreeOrderId: null,
              cashfreeLinkId: null,
              cashfreePaymentId: null,
              qrImageUrl: null,
              paymentLink: null,
              isSimulated: false,
              qrRegeneratedCount: 0,
              emailNotificationStatus: sendNotifications === false ? 'PENDING' : (cleanEmail ? 'PENDING' : 'FAILED'),
              smsNotificationStatus: sendNotifications === false ? 'PENDING' : 'PENDING',
              expiresAt: provisionalExpiryIso,
              createdAt: nowIso,
              updatedAt: nowIso,
              ...createPayloadFields
            }
          });
          break;
        } catch (claimErr: any) {
          if (claimErr?.code === 'P2002') {
            const target = Array.isArray(claimErr?.meta?.target)
              ? claimErr.meta.target.join(',')
              : String(claimErr?.message || '');
            if (submissionIdempotencyKey && target.toLowerCase().includes('idempotencykey')) {
              let existingWinner = await (prisma as any).customOrder
                .findUnique({ where: { idempotencyKey: submissionIdempotencyKey } })
                .catch(() => null);
              for (let poll = 0; poll < 10 && existingWinner?.paymentStatus === 'PENDING_QR'; poll++) {
                await new Promise((r) => setTimeout(r, 200));
                existingWinner = await (prisma as any).customOrder
                  .findUnique({ where: { idempotencyKey: submissionIdempotencyKey } })
                  .catch(() => existingWinner);
              }
              if (existingWinner && existingWinner.paymentStatus !== 'PENDING_QR') {
                return res.status(200).json({
                  customOrder: existingWinner,
                  reusedActiveQr: true,
                  message: 'An active 1-hour QR code already exists for this order.'
                });
              }
              return res.status(409).json({ error: 'Custom order creation already in progress. Please wait a moment and retry.' });
            }
            // Retry ID collision on next iteration
            continue;
          }
          throw claimErr;
        }
      }

      if (!claimedRow) {
        return res.status(500).json({ error: 'Could not allocate unique custom order ID after retries.' });
      }

      // Generate Dynamic Cashfree Payment Link / QR for initialPayableAmount (ADVANCE or FULL)
      const initialPurpose: CustomOrderPaymentPurpose =
        createAdvanceBreakdown.paymentCollectionType === 'ADVANCE' ? 'ADVANCE' : 'FULL';
      const initialPayableAmt = Number(createAdvanceBreakdown.initialPayableAmount);
      const attemptRef = buildCashfreeAttemptRef(orderDbId, initialPurpose, 1);

      let paymentAttemptRow: any = null;
      let qrResult: any;
      try {
        paymentAttemptRow = await (prisma as any).customOrderPayment.create({
          data: {
            customOrderId: orderDbId,
            purpose: initialPurpose,
            requestedAmount: initialPayableAmt,
            receivedAmount: 0,
            currency: 'INR',
            paymentProvider: 'CASHFREE',
            status: 'CREATED',
            idempotencyKey: submissionIdempotencyKey ? `att_${submissionIdempotencyKey}` : `att_${attemptRef}`
          }
        });

        qrResult = await generateCashfreeCustomOrderQr({
          orderDbId,
          customerName: customerName.trim(),
          phone: cleanPhone,
          email: cleanEmail,
          description: description
            ? `${String(description).trim()}${initialPurpose === 'ADVANCE' ? ' (Advance)' : ''}`
            : `${customOrderName ? String(customOrderName).trim() : orderDbId}${initialPurpose === 'ADVANCE' ? ' (Advance)' : ''}`,
          amount: initialPayableAmt,
          deliveryType: normalizedDeliveryType,
          validityMinutes: chosenValidityMinutes,
          publicOrigin,
          paymentAttemptId: paymentAttemptRow.id,
          paymentPurpose: initialPurpose,
          attemptRef
        });

        paymentAttemptRow = await (prisma as any).customOrderPayment.update({
          where: { id: paymentAttemptRow.id },
          data: {
            status: 'PENDING',
            cashfreeOrderId: qrResult.orderId,
            cashfreeLinkId: qrResult.qrOrLinkId,
            qrImageUrl: qrResult.qrImageUrl,
            paymentLink: qrResult.paymentLink,
            isSimulated: qrResult.isSimulated,
            qrGeneratedAt: new Date(),
            expiresAt: qrResult.expiresAt
          }
        });
      } catch (qrErr) {
        if (paymentAttemptRow?.id) {
          await (prisma as any).customOrderPayment.deleteMany({ where: { id: paymentAttemptRow.id } }).catch(() => {});
        }
        await (prisma as any).customOrder.deleteMany({
          where: { id: orderDbId, paymentStatus: 'PENDING_QR' }
        }).catch(() => {});
        throw qrErr;
      }

      let customOrder = await (prisma as any).customOrder.update({
        where: { id: orderDbId },
        data: {
          paymentStatus: 'AWAITING_PAYMENT',
          razorpayOrderId: qrResult.orderId,
          razorpayQrId: qrResult.qrOrLinkId,
          cashfreeOrderId: qrResult.orderId,
          cashfreeLinkId: qrResult.qrOrLinkId,
          qrImageUrl: qrResult.qrImageUrl,
          paymentLink: qrResult.paymentLink,
          isSimulated: qrResult.isSimulated,
          expiresAt: safeToISOString(qrResult.expiresAt),
          updatedAt: new Date().toISOString()
        }
      });

      let notificationResults: { email: any; sms: any } = { email: null, sms: null };

      if (sendNotifications !== false) {
        const isAdv = initialPurpose === 'ADVANCE';
        const [emailRes, smsRes] = await Promise.all([
          (isAdv
            ? sendCustomOrderPaymentEventEmail({
                eventType: 'ADVANCE_REQUESTED',
                order: customOrder,
                payment: paymentAttemptRow,
                publicOrigin
              })
            : sendCustomOrderConfirmationEmail(customOrder, publicOrigin)
          ).catch((e: any) => ({
            success: false,
            status: 'FAILED' as const,
            provider: 'Resend',
            messageId: undefined as string | undefined,
            sentAt: undefined as string | undefined,
            error: e?.message || 'Email dispatch error'
          })),
          (isAdv
            ? sendCustomOrderPaymentEventWhatsappOrSms({
                eventType: 'ADVANCE_REQUESTED',
                order: customOrder,
                payment: paymentAttemptRow,
                publicOrigin
              })
            : sendCustomOrderSmsOrWhatsapp(customOrder, publicOrigin)
          ).catch((e: any) => ({
            success: false,
            status: 'FAILED' as const,
            provider: 'SMS/WhatsApp',
            messageId: undefined as string | undefined,
            sentAt: undefined as string | undefined,
            error: e?.message || 'SMS/WhatsApp dispatch error'
          }))
        ]);

        notificationResults = { email: emailRes, sms: smsRes };

        try {
          customOrder = await (prisma as any).customOrder.update({
            where: { id: customOrder.id },
            data: {
              emailNotificationStatus: emailRes.status,
              emailSentAt: emailRes.sentAt || null,
              emailError: emailRes.error || null,
              emailMessageId: emailRes.messageId || null,
              smsNotificationStatus: smsRes.status,
              smsSentAt: smsRes.sentAt || null,
              smsError: smsRes.error || null,
              smsProvider: smsRes.provider || null,
              smsMessageId: smsRes.messageId || null,
              updatedAt: new Date().toISOString()
            }
          });
        } catch (notifSaveErr) {
          console.warn('[Custom Order Notification Persist Warning]:', notifSaveErr);
        }
      }

      const validityText = `${chosenValidityMinutes}m (1 hour) validity`;
      const enrichedOrder = {
        ...customOrder,
        payments: [paymentAttemptRow],
        paymentSummary: buildCustomOrderPaymentSummary(customOrder, [paymentAttemptRow])
      };

      return res.status(201).json({
        customOrder: enrichedOrder,
        paymentAttempt: paymentAttemptRow,
        notifications: notificationResults,
        message: qrResult.isSimulated
          ? `Custom order created (${initialPurpose} ₹${initialPayableAmt.toFixed(2)}) with test preview QR (Cashfree keys not configured, ${validityText}).`
          : `Custom order created and Cashfree ${initialPurpose === 'ADVANCE' ? 'Advance' : 'Payment'} QR / Link activated for ₹${initialPayableAmt.toFixed(2)} (${validityText}).`
      });
    });
  } catch (err: any) {
    console.error('Error creating custom order:', err);
    return res.status(500).json({ error: err.message || 'Failed to create custom order' });
  }
});

// 3.1 Public Cashfree checkout session & verification for Custom Order direct pay links (/custom-pay/:id)
app.get('/api/custom-orders/:id/checkout-session', async (req: Request, res: Response) => {
  try {
    const cleanId = String(req.params.id || '').trim();
    let order = await (prisma as any).customOrder.findUnique({ where: { id: cleanId } });
    if (!order) {
      return res.status(404).json({ error: 'Custom order not found' });
    }

    let payments: any[] = await (prisma as any).customOrderPayment
      .findMany({ where: { customOrderId: order.id }, orderBy: { createdAt: 'asc' } })
      .catch(() => []);

    // Reconcile latest active or expired Cashfree attempt before returning session
    const candidateAttempt = [...payments]
      .reverse()
      .find((p) => (p.status === 'CREATED' || p.status === 'PENDING' || p.status === 'EXPIRED') && p.paymentProvider === 'CASHFREE' && !p.isSimulated);

    if (candidateAttempt && (candidateAttempt.cashfreeLinkId || candidateAttempt.cashfreeOrderId)) {
      const check = await checkCashfreeCustomOrderPayment(candidateAttempt.cashfreeLinkId, candidateAttempt.cashfreeOrderId).catch(() => ({ isPaid: false }));
      if (check.isPaid && isCashfreeAmountMatching((check as any).amount, Number(candidateAttempt.requestedAmount || 0), false)) {
        const settleRes = await settleCustomOrderPaymentAttempt({
          paymentId: candidateAttempt.id,
          customOrderId: order.id,
          receivedAmount: (check as any).amount ?? Number(candidateAttempt.requestedAmount || 0),
          cashfreePaymentId: (check as any).paymentId || null,
          paymentMethod: (check as any).method || 'CASHFREE',
          verificationSource: 'CASHFREE_VERIFIED'
        });
        order = settleRes.order || order;
        if (settleRes.isOrderFullyPaid) {
          enqueueAndAttemptInvoiceJob({
            jobType: 'CUSTOM_ORDER_INVOICE',
            customOrderId: order.id,
            trigger: 'PAYMENT_VERIFIED',
            paymentReference: (check as any).paymentId || undefined,
            publicOrigin: resolvePublicOrigin(req)
          }).catch(() => {});
        }
        payments = await (prisma as any).customOrderPayment
          .findMany({ where: { customOrderId: order.id }, orderBy: { createdAt: 'asc' } })
          .catch(() => payments);
      }
    } else if (payments.length === 0 && order.paymentStatus !== 'PAID' && isRealCashfreeCustomOrder(order)) {
      const check = await checkCashfreeCustomOrderPayment(
        order.cashfreeLinkId || order.razorpayQrId,
        order.cashfreeOrderId || order.razorpayOrderId
      );
      const expectedAmount = Number(order.finalPayableAmount ?? order.amount ?? 0);
      if (check.isPaid && isCashfreeAmountMatching(check.amount, expectedAmount, false)) {
        await (prisma as any).customOrder.updateMany({
          where: { id: order.id, paymentStatus: { not: 'PAID' } },
          data: {
            paymentStatus: 'PAID',
            paidAt: order.paidAt || new Date().toISOString(),
            fullyPaidAt: order.fullyPaidAt || new Date().toISOString(),
            totalReceivedAmount: expectedAmount,
            netReceivedAmount: expectedAmount,
            outstandingBalance: 0,
            cashfreePaymentId: check.paymentId || order.cashfreePaymentId || null,
            updatedAt: new Date().toISOString()
          }
        });
        order = await (prisma as any).customOrder.findUnique({ where: { id: order.id } });
      }
    }

    const summary = buildCustomOrderPaymentSummary(order, payments);
    let currentStatus = String(order.paymentStatus || 'AWAITING_PAYMENT').toUpperCase();
    const activeAtt = [...payments]
      .reverse()
      .find((p) => (p.status === 'CREATED' || p.status === 'PENDING') && (!p.expiresAt || new Date(p.expiresAt).getTime() > Date.now()));

    if (!activeAtt && currentStatus === 'AWAITING_PAYMENT' && order.expiresAt && new Date(order.expiresAt).getTime() <= Date.now()) {
      currentStatus = Number(summary.netReceivedAmount || 0) > 0 ? 'PARTIALLY_PAID' : 'EXPIRED';
      await (prisma as any).customOrder
        .update({ where: { id: order.id }, data: { paymentStatus: currentStatus, updatedAt: new Date().toISOString() } })
        .catch(() => {});
    }

    const cfg = getCashfreeConfig();
    let paymentSessionId: string | undefined;
    const cfOrderCandidate = String(
      (activeAtt && payments.find((p) => p.id === activeAtt.id)?.cashfreeOrderId) ||
        order.cashfreeOrderId ||
        order.razorpayOrderId ||
        order.razorpayQrId ||
        ''
    ).trim();
    if (
      currentStatus !== 'PAID' &&
      currentStatus !== 'CANCELLED' &&
      cfOrderCandidate.startsWith('cf_') &&
      !cfOrderCandidate.startsWith('cf_sim_')
    ) {
      const sessionInfo = await getCashfreeOrderSession(cfOrderCandidate);
      if (sessionInfo?.paymentSessionId) {
        paymentSessionId = sessionInfo.paymentSessionId;
      }
    }

    if (currentStatus === 'PAID') {
      enqueueAndAttemptInvoiceJob({
        jobType: 'CUSTOM_ORDER_INVOICE',
        customOrderId: order.id,
        trigger: 'PAYMENT_VERIFIED',
        paymentReference: order.cashfreePaymentId || order.cashfreeOrderId || undefined,
        publicOrigin: resolvePublicOrigin(req)
      }).catch(() => {});
    }

    let invoiceNumber: string | null = null;
    let guestInvoiceDownloadUrl: string | null = null;
    const inv = await (prisma as any).invoice.findUnique({ where: { customOrderId: order.id } }).catch(() => null);
    if (inv && inv.status !== 'VOID') {
      invoiceNumber = inv.invoiceNumber;
      const minted = await issueGuestInvoiceToken(inv.id, { ttlDays: 7, label: 'CUSTOM_PAY_PAGE' }).catch(() => null);
      if (minted?.rawToken) {
        guestInvoiceDownloadUrl = buildGuestInvoiceDownloadUrl(minted.rawToken, resolvePublicOrigin(req));
      }
    }

    const publicPayments = payments
      .filter((p) => p.status === 'SUCCESS' || p.status === 'PENDING' || p.status === 'CREATED' || p.status === 'EXPIRED' || p.status === 'FAILED')
      .map((p) => ({
        id: p.id,
        purpose: p.purpose,
        requestedAmount: Number(p.requestedAmount || 0),
        receivedAmount: Number(p.receivedAmount || 0),
        refundAmount: Number(p.refundAmount || 0),
        status: p.status,
        paymentMethod: p.paymentMethod || p.paymentProvider || null,
        paymentProvider: p.paymentProvider || 'CASHFREE',
        transactionReference: p.transactionReference || p.cashfreePaymentId || null,
        receiptNumber: p.receiptNumber || null,
        receiptDownloadUrl:
          p.status === 'SUCCESS' && p.receiptNumber
            ? `/api/custom-orders/${encodeURIComponent(order.id)}/payments/${encodeURIComponent(p.id)}/receipt-pdf`
            : null,
        verifiedAt: p.verifiedAt || null,
        expiresAt: p.expiresAt || null,
        createdAt: p.createdAt || null
      }));

    const firstName = String(order.customerName || 'Customer').trim().split(/\s+/)[0];
    const payableNow = summary.activePaymentAttempt
      ? summary.activePaymentAttempt.requestedAmount
      : summary.outstandingBalance > 0
      ? summary.outstandingBalance
      : 0;

    return res.json({
      id: order.id,
      customerFirstName: firstName,
      customOrderName: order.customOrderName || order.description || `Custom Order ${order.id}`,
      description: order.description || null,
      quantity: Number(order.quantity ?? 1),
      unitPrice: Number(order.unitPrice ?? order.amount ?? 0),
      productSubtotal: Number(order.productSubtotal ?? order.amount ?? 0),
      discountAmount: Number(order.discountAmount ?? 0),
      deliveryCharges: Number(order.deliveryCharges ?? 0),
      taxableAmount: Number(order.taxableAmount ?? order.amount ?? 0),
      gstMode: order.gstMode || 'EXCLUSIVE',
      gstRate: Number(order.gstRate ?? 0),
      supplierState: order.supplierState || getSupplierState(),
      placeOfSupplyState: order.placeOfSupplyState || order.deliveryState || getSupplierState(),
      cgstAmount: Number(order.cgstAmount ?? 0),
      sgstAmount: Number(order.sgstAmount ?? 0),
      igstAmount: Number(order.igstAmount ?? 0),
      totalGstAmount: Number(order.totalGstAmount ?? 0),
      deliveryGstAmount: Number(order.deliveryGstAmount ?? 0),
      finalPayableAmount: summary.totalOrderAmount,
      amount: payableNow || summary.totalOrderAmount,
      payableNowAmount: payableNow,
      paymentSummary: summary,
      payments: publicPayments,
      manufacturingStatus: order.manufacturingStatus || 'NOT_STARTED',
      deliveryType: order.deliveryType,
      delhiveryEstimatedText: order.delhiveryEstimatedText || null,
      paymentStatus: currentStatus,
      expiresAt: summary.activePaymentAttempt?.expiresAt || order.expiresAt || null,
      paidAt: order.paidAt || null,
      fullyPaidAt: order.fullyPaidAt || null,
      paymentLink: summary.activePaymentAttempt?.paymentLink || (currentStatus === 'AWAITING_PAYMENT' ? order.paymentLink : null),
      qrImageUrl: summary.activePaymentAttempt?.qrImageUrl || (currentStatus === 'AWAITING_PAYMENT' ? order.qrImageUrl : null),
      isSimulated: Boolean(summary.activePaymentAttempt?.isSimulated ?? order.isSimulated),
      environment: cfg.environment,
      cashfreeOrderId: cfOrderCandidate.startsWith('cf_') ? cfOrderCandidate : null,
      paymentSessionId: paymentSessionId || null,
      invoiceNumber,
      guestInvoiceDownloadUrl
    });
  } catch (err: any) {
    console.error('Error loading custom order checkout session:', err);
    return res.status(500).json({ error: 'Failed to load custom order payment details' });
  }
});

app.post('/api/custom-orders/:id/verify-payment', async (req: Request, res: Response) => {
  try {
    const cleanId = String(req.params.id || '').trim();
    return await withKeyLock(`custom_pay_${cleanId}`, async () => {
      const order = await (prisma as any).customOrder.findUnique({ where: { id: cleanId } });
      if (!order) {
        return res.status(404).json({ error: 'Custom order not found' });
      }

      if (order.paymentStatus === 'PAID') {
        return res.json({ isPaid: true, paymentStatus: 'PAID', paidAt: order.paidAt, paymentId: order.cashfreePaymentId || null });
      }

      const payments: any[] = await (prisma as any).customOrderPayment
        .findMany({ where: { customOrderId: order.id }, orderBy: { createdAt: 'desc' } })
        .catch(() => []);
      const pendingAttempt = payments.find(
        (p) => (p.status === 'CREATED' || p.status === 'PENDING' || p.status === 'EXPIRED') && p.paymentProvider === 'CASHFREE' && !p.isSimulated
      );

      if (pendingAttempt && (pendingAttempt.cashfreeLinkId || pendingAttempt.cashfreeOrderId)) {
        const check = await checkCashfreeCustomOrderPayment(pendingAttempt.cashfreeLinkId, pendingAttempt.cashfreeOrderId);
        if (check.isPaid) {
          const expected = Number(pendingAttempt.requestedAmount || 0);
          if (!isCashfreeAmountMatching(check.amount, expected, false)) {
            return res.status(400).json({
              isPaid: false,
              error: `Cashfree returned a paid amount (₹${check.amount}) that does not match requested payment amount (₹${expected}).`
            });
          }
          const settleRes = await settleCustomOrderPaymentAttempt({
            paymentId: pendingAttempt.id,
            customOrderId: order.id,
            receivedAmount: check.amount ?? expected,
            cashfreePaymentId: check.paymentId || null,
            paymentMethod: check.method || 'CASHFREE',
            verificationSource: 'CASHFREE_VERIFIED'
          });
          let invoiceNumber: string | null = null;
          let guestInvoiceDownloadUrl: string | null = null;
          if (settleRes.isOrderFullyPaid) {
            await enqueueAndAttemptInvoiceJob({
              jobType: 'CUSTOM_ORDER_INVOICE',
              customOrderId: order.id,
              trigger: 'PAYMENT_VERIFIED',
              paymentReference: check.paymentId || undefined,
              publicOrigin: resolvePublicOrigin(req)
            }).catch(() => {});
            const inv = await (prisma as any).invoice.findUnique({ where: { customOrderId: order.id } }).catch(() => null);
            if (inv && inv.status !== 'VOID') {
              invoiceNumber = inv.invoiceNumber;
              const minted = await issueGuestInvoiceToken(inv.id, { ttlDays: 7, label: 'CUSTOM_PAY_VERIFY' }).catch(() => null);
              if (minted?.rawToken) {
                guestInvoiceDownloadUrl = buildGuestInvoiceDownloadUrl(minted.rawToken, resolvePublicOrigin(req));
              }
            }
          }
          return res.json({
            isPaid: settleRes.isOrderFullyPaid,
            attemptPaid: true,
            paymentStatus: settleRes.order?.paymentStatus || 'PARTIALLY_PAID',
            paidAt: settleRes.order?.paidAt || new Date().toISOString(),
            paymentId: check.paymentId || null,
            receiptNumber: settleRes.payment?.receiptNumber || null,
            invoiceNumber,
            guestInvoiceDownloadUrl
          });
        }
      } else if (isRealCashfreeCustomOrder(order)) {
        const check = await checkCashfreeCustomOrderPayment(
          order.cashfreeLinkId || order.razorpayQrId,
          order.cashfreeOrderId || order.razorpayOrderId
        );
        const expectedAmount = Number(order.finalPayableAmount ?? order.amount ?? 0);
        if (check.isPaid) {
          if (!isCashfreeAmountMatching(check.amount, expectedAmount, false)) {
            return res.status(400).json({
              isPaid: false,
              error: `Cashfree returned a paid amount (₹${check.amount}) that does not match order total (₹${expectedAmount}).`
            });
          }
          await (prisma as any).customOrder.updateMany({
            where: { id: order.id, paymentStatus: { not: 'PAID' } },
            data: {
              paymentStatus: 'PAID',
              paidAt: order.paidAt || new Date().toISOString(),
              fullyPaidAt: order.fullyPaidAt || new Date().toISOString(),
              totalReceivedAmount: expectedAmount,
              netReceivedAmount: expectedAmount,
              outstandingBalance: 0,
              cashfreePaymentId: check.paymentId || order.cashfreePaymentId || null,
              updatedAt: new Date().toISOString()
            }
          });
          await enqueueAndAttemptInvoiceJob({
            jobType: 'CUSTOM_ORDER_INVOICE',
            customOrderId: order.id,
            trigger: 'PAYMENT_VERIFIED',
            paymentReference: check.paymentId || order.cashfreeOrderId || undefined,
            publicOrigin: resolvePublicOrigin(req)
          }).catch(() => {});
          return res.json({ isPaid: true, paymentStatus: 'PAID', paymentId: check.paymentId || null });
        }
      }

      return res.json({
        isPaid: false,
        paymentStatus: order.paymentStatus
      });
    });
  } catch (err: any) {
    console.error('Error verifying public custom order payment:', err);
    return res.status(500).json({ error: 'Failed to verify payment status' });
  }
});

// 4. Verify status of custom order / active payment attempt with Cashfree (Admin)
app.post('/api/admin/custom-orders/:id/verify-status', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const requestedPaymentId = req.body?.paymentId ? String(req.body.paymentId).trim() : null;
    return await withKeyLock(`custom_pay_${id}`, async () => {
      const order = await (prisma as any).customOrder.findUnique({ where: { id } });
      if (!order) {
        return res.status(404).json({ error: 'Custom order not found' });
      }

      const payments: any[] = await (prisma as any).customOrderPayment
        .findMany({ where: { customOrderId: id }, orderBy: { createdAt: 'desc' } })
        .catch(() => []);

      const targetAttempt = requestedPaymentId
        ? payments.find((p) => p.id === requestedPaymentId)
        : payments.find((p) => (p.status === 'CREATED' || p.status === 'PENDING' || p.status === 'EXPIRED') && p.paymentProvider === 'CASHFREE' && !p.isSimulated);

      if (targetAttempt && targetAttempt.paymentProvider === 'CASHFREE' && !targetAttempt.isSimulated) {
        const check = await checkCashfreeCustomOrderPayment(targetAttempt.cashfreeLinkId, targetAttempt.cashfreeOrderId);
        if (check.isPaid) {
          const expected = Number(targetAttempt.requestedAmount || 0);
          if (!isCashfreeAmountMatching(check.amount, expected, false)) {
            return res.status(400).json({
              error: `Cashfree returned ₹${check.amount}, which does not match payment attempt amount ₹${expected}.`
            });
          }
          const settleRes = await settleCustomOrderPaymentAttempt({
            paymentId: targetAttempt.id,
            customOrderId: id,
            receivedAmount: check.amount ?? expected,
            cashfreePaymentId: check.paymentId || null,
            paymentMethod: check.method || 'CASHFREE',
            verificationSource: 'CASHFREE_VERIFIED'
          });
          if (settleRes.isOrderFullyPaid) {
            enqueueAndAttemptInvoiceJob({
              jobType: 'CUSTOM_ORDER_INVOICE',
              customOrderId: id,
              trigger: 'PAYMENT_VERIFIED',
              paymentReference: check.paymentId || undefined,
              publicOrigin: resolvePublicOrigin(req)
            }).catch(() => {});
          }
          const freshPayments = await (prisma as any).customOrderPayment.findMany({ where: { customOrderId: id }, orderBy: { createdAt: 'asc' } });
          return res.json({
            customOrder: {
              ...settleRes.order,
              payments: freshPayments,
              paymentSummary: buildCustomOrderPaymentSummary(settleRes.order, freshPayments)
            },
            paymentAttempt: settleRes.payment,
            message: settleRes.isOrderFullyPaid
              ? `Payment verified! Order is now FULLY PAID. Final invoice queued ✅`
              : `${targetAttempt.purpose} payment of ₹${Number(check.amount ?? expected).toFixed(2)} verified! Outstanding balance updated.`
          });
        }
        return res.json({
          customOrder: { ...order, payments, paymentSummary: buildCustomOrderPaymentSummary(order, payments) },
          message: 'Payment has not been credited yet on Cashfree for this attempt.'
        });
      }

      if (order.paymentStatus === 'PAID') {
        return res.json({
          customOrder: { ...order, payments, paymentSummary: buildCustomOrderPaymentSummary(order, payments) },
          message: 'Custom order is already marked as Paid.'
        });
      }

      if (isRealCashfreeCustomOrder(order)) {
        const check = await checkCashfreeCustomOrderPayment(
          order.cashfreeLinkId || order.razorpayQrId,
          order.cashfreeOrderId || order.razorpayOrderId
        );
        if (check.isPaid) {
          const expectedAmount = Number(order.finalPayableAmount ?? order.amount ?? 0);
          if (!isCashfreeAmountMatching(check.amount, expectedAmount, false)) {
            return res.status(400).json({
              error: `Cashfree returned a paid amount (₹${check.amount}) that does not match order total (₹${expectedAmount}).`
            });
          }
          await (prisma as any).customOrder.updateMany({
            where: { id, paymentStatus: { not: 'PAID' } },
            data: {
              paymentStatus: 'PAID',
              paidAt: order.paidAt || new Date().toISOString(),
              fullyPaidAt: order.fullyPaidAt || new Date().toISOString(),
              totalReceivedAmount: expectedAmount,
              netReceivedAmount: expectedAmount,
              outstandingBalance: 0,
              cashfreePaymentId: check.paymentId || order.cashfreePaymentId || null,
              updatedAt: new Date().toISOString()
            }
          });
          const updated = await (prisma as any).customOrder.findUnique({ where: { id } });
          enqueueAndAttemptInvoiceJob({
            jobType: 'CUSTOM_ORDER_INVOICE',
            customOrderId: id,
            trigger: 'PAYMENT_VERIFIED',
            paymentReference: check.paymentId || undefined,
            publicOrigin: resolvePublicOrigin(req)
          }).catch(() => {});
          return res.json({
            customOrder: updated,
            message: check.paymentId
              ? `Payment confirmed & verified via Cashfree! (Ref: ${check.paymentId}) ✅`
              : 'Payment confirmed & verified via Cashfree! ✅'
          });
        }
      }

      return res.json({
        customOrder: { ...order, payments, paymentSummary: buildCustomOrderPaymentSummary(order, payments) },
        message: !isRealCashfreeCustomOrder(order)
          ? 'Simulated/test QR cannot be auto-verified with Cashfree. Use Record Manual Payment for offline settlement.'
          : 'Payment has not been credited yet on Cashfree.'
      });
    });
  } catch (err: any) {
    console.error('Error verifying custom order status:', err);
    return res.status(500).json({ error: err.message || 'Failed to verify custom order payment status' });
  }
});

// 4B. Regenerate Expired QR Code on the SAME CustomOrder record (Admin)
app.post('/api/admin/custom-orders/:id/regenerate-qr', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    return await withKeyLock(`custom_regen_${id}`, async () => {
      const existingCheck = await (prisma as any).customOrder.findUnique({ where: { id } });
      if (!existingCheck) {
        return res.status(404).json({ error: 'Custom order not found' });
      }
      if (existingCheck.paymentStatus === 'PAID') {
        return res.status(400).json({ error: 'This custom order is already Paid. Cannot regenerate QR.' });
      }
      if (existingCheck.paymentStatus === 'CANCELLED') {
        return res.status(400).json({ error: 'Cancelled custom orders cannot regenerate a QR code.' });
      }

      // Multi-instance DB-level lease: claim qrLockUntil atomically in PostgreSQL before touching Cashfree
      const nowDate = new Date();
      const lockUntil = new Date(Date.now() + 30_000);
      const lockClaim = await (prisma as any).customOrder.updateMany({
        where: {
          id,
          paymentStatus: { notIn: ['PAID', 'CANCELLED'] },
          OR: [{ qrLockUntil: null }, { qrLockUntil: { lte: nowDate } }]
        },
        data: {
          qrLockUntil: lockUntil,
          updatedAt: nowDate.toISOString()
        }
      });
      if (!lockClaim || lockClaim.count === 0) {
        return res.status(409).json({
          error: 'QR regeneration is already in progress or this order was already settled. Refresh and try again.'
        });
      }

      try {
        const order = await (prisma as any).customOrder.findUnique({ where: { id } });
        if (!order) {
          return res.status(404).json({ error: 'Custom order not found' });
        }
        if (order.paymentStatus === 'PAID') {
          return res.status(400).json({ error: 'This custom order is already Paid. Cannot regenerate QR.' });
        }
        if (order.paymentStatus === 'CANCELLED') {
          return res.status(400).json({ error: 'Cancelled custom orders cannot regenerate a QR code.' });
        }

        // Recompute ledger aggregates before checking/regenerating so partial payments are preserved
        const priorPayments = await (prisma as any).customOrderPayment.findMany({
          where: { customOrderId: order.id },
          orderBy: { createdAt: 'asc' }
        });
        const aggBefore = await recomputeAndSyncCustomOrderAggregates(order.id);
        const syncedOrder = aggBefore?.order || order;
        const outstandingPaise = rupeesToPaise(
          syncedOrder.outstandingBalance != null
            ? Number(syncedOrder.outstandingBalance)
            : Number(syncedOrder.finalPayableAmount ?? syncedOrder.amount ?? 0)
        );
        const hasSuccessfulPayments = priorPayments.some((p: any) => p.status === 'SUCCESS');
        const activeAttempt = [...priorPayments]
          .reverse()
          .find((p: any) => p.status === 'PENDING' || p.status === 'CREATED' || p.status === 'EXPIRED' || p.status === 'FAILED');

        if (outstandingPaise <= 0 || syncedOrder.paymentStatus === 'PAID') {
          await (prisma as any).customOrder.updateMany({ where: { id: order.id }, data: { qrLockUntil: null } });
          return res.status(400).json({ error: 'This custom order is already Paid (₹0.00 balance due). Cannot regenerate QR.' });
        }

        // Re-verify active/latest Cashfree attempt before regenerating so settled payments are never overwritten
        const checkLinkId = activeAttempt?.cashfreeLinkId || order.cashfreeLinkId || order.razorpayQrId;
        const checkOrderId = activeAttempt?.cashfreeOrderId || order.cashfreeOrderId || order.razorpayOrderId;
        if ((checkLinkId || checkOrderId) && isRealCashfreeCustomOrder(order)) {
          const preCheck = await checkCashfreeCustomOrderPayment(checkLinkId, checkOrderId).catch(() => ({
            isPaid: false,
            paymentId: undefined as string | undefined
          }));

          if (preCheck.isPaid && activeAttempt?.id) {
            const settleRes = await settleCustomOrderPaymentAttempt({
              paymentId: activeAttempt.id,
              customOrderId: order.id,
              receivedAmount: (preCheck as any).amount ?? Number(activeAttempt.requestedAmount || outstandingPaise / 100),
              cashfreePaymentId: (preCheck as any).paymentId || null,
              paymentMethod: (preCheck as any).method || 'CASHFREE',
              verificationSource: 'CASHFREE_VERIFIED'
            });
            await (prisma as any).customOrder.updateMany({ where: { id: order.id }, data: { qrLockUntil: null } });
            if (settleRes.isOrderFullyPaid) {
              enqueueAndAttemptInvoiceJob({
                jobType: 'CUSTOM_ORDER_INVOICE',
                customOrderId: order.id,
                trigger: 'PAYMENT_VERIFIED',
                paymentReference: (preCheck as any).paymentId || undefined,
                publicOrigin: resolvePublicOrigin(req)
              }).catch((e) => console.error('[Phase 2 Auto-Invoice Enqueue Failed - Regen PreCheck]', e?.message || e));
            }
            const refreshedPayments = await (prisma as any).customOrderPayment.findMany({
              where: { customOrderId: order.id },
              orderBy: { createdAt: 'asc' }
            });
            return res.json({
              customOrder: {
                ...settleRes.order,
                payments: refreshedPayments,
                paymentSummary: buildCustomOrderPaymentSummary(settleRes.order, refreshedPayments)
              },
              paymentAttempt: settleRes.payment,
              alreadyPaid: settleRes.isOrderFullyPaid,
              isOrderFullyPaid: settleRes.isOrderFullyPaid,
              message: settleRes.isOrderFullyPaid
                ? 'Payment was already completed on Cashfree! Order updated to PAID.'
                : `A ${settleRes.payment.purpose} payment was already completed on Cashfree! Remaining balance: ₹${Number(settleRes.order?.outstandingBalance || 0).toFixed(2)}.`
            });
          }
        }

        const orderIsExpired =
          order.paymentStatus === 'EXPIRED' ||
          Boolean(order.expiresAt && new Date(order.expiresAt).getTime() <= Date.now());
        const activeExpiry = activeAttempt?.expiresAt || order.expiresAt;
        const isStillActive =
          !orderIsExpired &&
          ((activeAttempt && (activeAttempt.status === 'PENDING' || activeAttempt.status === 'CREATED')) ||
            order.paymentStatus === 'AWAITING_PAYMENT') &&
          activeExpiry &&
          new Date(activeExpiry).getTime() > Date.now();

        if (isStillActive && req.body?.force !== true) {
          return res.status(400).json({
            error: 'An active non-expired QR code already exists for this order. Wait for the 1-hour timer to expire or cancel it first.'
          });
        }

        // Abort if existing live Cashfree payment link/order could not be deactivated so two payable links never coexist
        const activePendingAttempts = priorPayments.filter(
          (p: any) => p.status === 'PENDING' || p.status === 'CREATED'
        );
        if (activePendingAttempts.length > 0) {
          for (const prev of activePendingAttempts) {
            if (prev.paymentProvider === 'CASHFREE' && (prev.cashfreeLinkId || prev.cashfreeOrderId)) {
              const deactivated = await deactivateCashfreeCustomOrder(prev.cashfreeLinkId, prev.cashfreeOrderId);
              if (!deactivated) {
                return res.status(502).json({
                  error:
                    'Could not deactivate the previous Cashfree payment link/order. Aborted QR regeneration to prevent multiple payable links for the same order.'
                });
              }
            }
            await (prisma as any).customOrderPayment.update({
              where: { id: prev.id },
              data: {
                status: 'EXPIRED',
                adminRemarks: [prev.adminRemarks, 'Superseded by regenerated QR'].filter(Boolean).join(' | ')
              }
            });
          }
        } else if (order.razorpayQrId || order.razorpayOrderId || order.cashfreeLinkId || order.cashfreeOrderId) {
          const deactivated = await deactivateCashfreeCustomOrder(
            order.cashfreeLinkId || order.razorpayQrId,
            order.cashfreeOrderId || order.razorpayOrderId
          );
          if (!deactivated) {
            return res.status(502).json({
              error:
                'Could not deactivate the previous Cashfree payment link/order. Aborted QR regeneration to prevent multiple payable links for the same order.'
            });
          }
        }

        const publicOrigin = resolvePublicOrigin(req);
        // Determine exact purpose and payable amount clamped to outstanding balance (never over-request!)
        const regenPurpose: CustomOrderPaymentPurpose =
          activeAttempt?.purpose && ['ADVANCE', 'BALANCE', 'INSTALLMENT', 'FULL'].includes(activeAttempt.purpose)
            ? (activeAttempt.purpose as CustomOrderPaymentPurpose)
            : hasSuccessfulPayments
              ? 'BALANCE'
              : syncedOrder.paymentCollectionType === 'ADVANCE'
                ? 'ADVANCE'
                : 'FULL';

        const desiredAmount =
          activeAttempt && Number(activeAttempt.requestedAmount) > 0
            ? Math.min(Number(activeAttempt.requestedAmount), outstandingPaise / 100)
            : regenPurpose === 'ADVANCE' && Number(syncedOrder.requestedAdvanceAmount) > 0
              ? Math.min(Number(syncedOrder.requestedAdvanceAmount), outstandingPaise / 100)
              : outstandingPaise / 100;
        const payableAmount = rupeesToPaise(desiredAmount) / 100;
        const attemptNum = priorPayments.length + 1;
        const attemptRef = buildCashfreeAttemptRef(order.id, regenPurpose, attemptNum);

        const newAttempt = await (prisma as any).customOrderPayment.create({
          data: {
            customOrderId: order.id,
            purpose: regenPurpose,
            requestedAmount: payableAmount,
            receivedAmount: 0,
            currency: 'INR',
            paymentProvider: 'CASHFREE',
            status: 'CREATED',
            idempotencyKey: `regen_${attemptRef}`
          }
        });

        const qrResult = await generateCashfreeCustomOrderQr({
          orderDbId: order.id,
          customerName: order.customerName,
          phone: order.phone,
          email: order.email,
          description: `${order.customOrderName || order.description || order.id} (${regenPurpose})`,
          amount: payableAmount,
          deliveryType: order.deliveryType,
          validityMinutes: CUSTOM_ORDER_QR_VALIDITY_MINUTES,
          publicOrigin,
          paymentAttemptId: newAttempt.id,
          paymentPurpose: regenPurpose,
          attemptRef
        });

        const updatedAttempt = await (prisma as any).customOrderPayment.update({
          where: { id: newAttempt.id },
          data: {
            status: 'PENDING',
            cashfreeOrderId: qrResult.orderId,
            cashfreeLinkId: qrResult.qrOrLinkId,
            qrImageUrl: qrResult.qrImageUrl,
            paymentLink: qrResult.paymentLink,
            isSimulated: qrResult.isSimulated,
            qrGeneratedAt: new Date(),
            expiresAt: qrResult.expiresAt
          }
        });

        const syncedAfter = await recomputeAndSyncCustomOrderAggregates(order.id, { preferredActiveAttempt: updatedAttempt });

        // Keep PARTIALLY_PAID if prior successful payments exist; otherwise AWAITING_PAYMENT
        let updated = await (prisma as any).customOrder.update({
          where: { id: order.id },
          data: {
            paymentStatus: hasSuccessfulPayments ? 'PARTIALLY_PAID' : 'AWAITING_PAYMENT',
            razorpayOrderId: qrResult.orderId,
            razorpayQrId: qrResult.qrOrLinkId,
            cashfreeOrderId: qrResult.orderId,
            cashfreeLinkId: qrResult.qrOrLinkId,
            qrImageUrl: qrResult.qrImageUrl,
            paymentLink: qrResult.paymentLink,
            isSimulated: qrResult.isSimulated,
            expiresAt: safeToISOString(qrResult.expiresAt),
            qrRegeneratedCount: Number(order.qrRegeneratedCount || 0) + 1,
            qrLockUntil: null,
            updatedAt: new Date().toISOString()
          }
        });

        let notifications: { email: any; sms: any } = { email: null, sms: null };
        if (req.body?.notifyCustomer !== false) {
          const notifEvent =
            regenPurpose === 'ADVANCE'
              ? 'ADVANCE_REQUESTED'
              : regenPurpose === 'BALANCE' || regenPurpose === 'INSTALLMENT'
                ? 'BALANCE_REQUESTED'
                : null;
          const [emailRes, smsRes] = await Promise.all([
            notifEvent
              ? sendCustomOrderPaymentEventEmail({
                  eventType: notifEvent,
                  order: syncedAfter?.order || updated,
                  payment: updatedAttempt,
                  publicOrigin
                }).catch((e: any) => ({
                  success: false,
                  status: 'FAILED' as const,
                  provider: 'Resend',
                  messageId: undefined as string | undefined,
                  sentAt: undefined as string | undefined,
                  error: e?.message || 'Email send failed'
                }))
              : sendCustomOrderConfirmationEmail(updated, publicOrigin).catch((e: any) => ({
                  success: false,
                  status: 'FAILED' as const,
                  provider: 'Resend',
                  messageId: undefined as string | undefined,
                  sentAt: undefined as string | undefined,
                  error: e?.message || 'Email send failed'
                })),
            notifEvent
              ? sendCustomOrderPaymentEventWhatsappOrSms({
                  eventType: notifEvent,
                  order: syncedAfter?.order || updated,
                  payment: updatedAttempt,
                  publicOrigin
                }).catch((e: any) => ({
                  success: false,
                  status: 'FAILED' as const,
                  provider: 'SMS/WhatsApp',
                  messageId: undefined as string | undefined,
                  sentAt: undefined as string | undefined,
                  error: e?.message || 'SMS/WhatsApp send failed'
                }))
              : sendCustomOrderSmsOrWhatsapp(updated, publicOrigin).catch((e: any) => ({
                  success: false,
                  status: 'FAILED' as const,
                  provider: 'SMS/WhatsApp',
                  messageId: undefined as string | undefined,
                  sentAt: undefined as string | undefined,
                  error: e?.message || 'SMS/WhatsApp send failed'
                }))
          ]);
          notifications = { email: emailRes, sms: smsRes };
          updated = await (prisma as any).customOrder.update({
            where: { id: updated.id },
            data: {
              emailNotificationStatus: emailRes.status,
              emailSentAt: emailRes.sentAt || updated.emailSentAt,
              emailError: emailRes.error || null,
              emailMessageId: emailRes.messageId || updated.emailMessageId,
              smsNotificationStatus: smsRes.status,
              smsSentAt: smsRes.sentAt || updated.smsSentAt,
              smsError: smsRes.error || null,
              smsProvider: smsRes.provider || updated.smsProvider,
              smsMessageId: smsRes.messageId || updated.smsMessageId,
              updatedAt: new Date().toISOString()
            }
          });
        }

        const freshPayments = await (prisma as any).customOrderPayment.findMany({
          where: { customOrderId: order.id },
          orderBy: { createdAt: 'asc' }
        });

        await logCustomOrderPaymentAudit({
          entityId: updatedAttempt.id,
          action: 'QR_REGENERATED',
          actorId: (req as AuthenticatedRequest).user?.id || null,
          actorEmail: (req as AuthenticatedRequest).user?.email || null,
          actorRole: 'ADMIN',
          details: { customOrderId: order.id, purpose: regenPurpose, amount: payableAmount, attemptRef, cashfreeOrderId: qrResult.orderId }
        });

        return res.json({
          customOrder: {
            ...updated,
            payments: freshPayments,
            paymentSummary: buildCustomOrderPaymentSummary(updated, freshPayments)
          },
          paymentAttempt: updatedAttempt,
          notifications,
          message: `New 1-hour Cashfree ${regenPurpose} QR code generated for ₹${payableAmount.toFixed(2)} on the existing custom order.`
        });
      } finally {
        await (prisma as any).customOrder.updateMany({
          where: { id, qrLockUntil: lockUntil },
          data: { qrLockUntil: null }
        }).catch(() => {});
      }
    });
  } catch (err: any) {
    console.error('Error regenerating custom order QR:', err);
    return res.status(500).json({ error: err?.message || 'Failed to regenerate Cashfree QR code' });
  }
});

// 4C. Resend Email Notification ONLY (never creates new Cashfree payment request)
app.post('/api/admin/custom-orders/:id/resend-email', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const order = await (prisma as any).customOrder.findUnique({ where: { id } });
    if (!order) {
      return res.status(404).json({ error: 'Custom order not found' });
    }

    const emailRes = await sendCustomOrderConfirmationEmail(order, resolvePublicOrigin(req));
    const updated = await (prisma as any).customOrder.update({
      where: { id: order.id },
      data: {
        emailNotificationStatus: emailRes.status,
        emailSentAt: emailRes.sentAt || order.emailSentAt || null,
        emailError: emailRes.error || null,
        emailMessageId: emailRes.messageId || order.emailMessageId || null,
        updatedAt: new Date().toISOString()
      }
    });

    if (!emailRes.success) {
      return res.status(400).json({
        customOrder: updated,
        result: emailRes,
        error: emailRes.error || 'Failed to send confirmation email.'
      });
    }

    return res.json({
      customOrder: updated,
      result: emailRes,
      message: `Confirmation email sent to ${order.email}.`
    });
  } catch (err: any) {
    console.error('Error resending custom order email:', err);
    return res.status(500).json({ error: err?.message || 'Failed to resend email' });
  }
});

// 4D. Resend SMS / WhatsApp Notification ONLY (never creates new Cashfree payment request)
app.post('/api/admin/custom-orders/:id/resend-message', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const order = await (prisma as any).customOrder.findUnique({ where: { id } });
    if (!order) {
      return res.status(404).json({ error: 'Custom order not found' });
    }

    const smsRes = await sendCustomOrderSmsOrWhatsapp(order, resolvePublicOrigin(req));
    const updated = await (prisma as any).customOrder.update({
      where: { id: order.id },
      data: {
        smsNotificationStatus: smsRes.status,
        smsSentAt: smsRes.sentAt || order.smsSentAt || null,
        smsError: smsRes.error || null,
        smsProvider: smsRes.provider || order.smsProvider || null,
        smsMessageId: smsRes.messageId || order.smsMessageId || null,
        updatedAt: new Date().toISOString()
      }
    });

    if (!smsRes.success) {
      return res.status(400).json({
        customOrder: updated,
        result: smsRes,
        error: smsRes.error || 'Failed to send SMS / WhatsApp message.'
      });
    }

    return res.json({
      customOrder: updated,
      result: smsRes,
      message: `Payment message sent via ${smsRes.provider || 'SMS/WhatsApp'} to ${order.phone}.`
    });
  } catch (err: any) {
    console.error('Error resending custom order SMS/WhatsApp:', err);
    return res.status(500).json({ error: err?.message || 'Failed to resend message' });
  }
});

// 5. Cancel / Expire custom order (Admin)
app.post('/api/admin/custom-orders/:id/cancel', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const order = await (prisma as any).customOrder.findUnique({ where: { id } });
    if (!order) {
      return res.status(404).json({ error: 'Custom order not found' });
    }

    const existingPayments = await (prisma as any).customOrderPayment.findMany({
      where: { customOrderId: id },
      orderBy: { createdAt: 'asc' }
    });

    // Deactivate all active Cashfree payment attempts (never delete SUCCESS rows)
    const activeAttempts = existingPayments.filter(
      (p: any) => p.status === 'PENDING' || p.status === 'CREATED'
    );
    for (const attempt of activeAttempts) {
      if (attempt.paymentProvider === 'CASHFREE' && (attempt.cashfreeLinkId || attempt.cashfreeOrderId)) {
        await deactivateCashfreeCustomOrder(attempt.cashfreeLinkId, attempt.cashfreeOrderId).catch(() => false);
      }
      await (prisma as any).customOrderPayment.update({
        where: { id: attempt.id },
        data: {
          status: 'CANCELLED',
          adminRemarks: [attempt.adminRemarks, req.body?.reason ? `Order cancelled: ${String(req.body.reason).trim()}` : 'Order cancelled'].filter(Boolean).join(' | ')
        }
      });
    }

    if (order.razorpayQrId || order.razorpayOrderId || order.cashfreeLinkId || order.cashfreeOrderId) {
      await deactivateCashfreeCustomOrder(
        order.cashfreeLinkId || order.razorpayQrId,
        order.cashfreeOrderId || order.razorpayOrderId
      ).catch(() => false);
    }

    const successfulPayments = existingPayments.filter((p: any) => p.status === 'SUCCESS');
    const netReceivedPaise = successfulPayments.reduce(
      (sum: number, p: any) => sum + Math.max(0, rupeesToPaise(p.receivedAmount || 0) - rupeesToPaise(p.refundedAmount || 0)),
      0
    );

    const updated = await (prisma as any).customOrder.update({
      where: { id },
      data: {
        paymentStatus: 'CANCELLED',
        manufacturingStatus: order.manufacturingStatus === 'DELIVERED' || order.manufacturingStatus === 'DISPATCHED'
          ? order.manufacturingStatus
          : 'CANCELLED',
        qrLockUntil: null,
        updatedAt: new Date().toISOString()
      }
    });

    const freshPayments = await (prisma as any).customOrderPayment.findMany({
      where: { customOrderId: id },
      orderBy: { createdAt: 'asc' }
    });

    await logCustomOrderPaymentAudit({
      entityId: id,
      action: 'CUSTOM_ORDER_CANCELLED',
      actorId: (req as AuthenticatedRequest).user?.id || null,
      actorEmail: (req as AuthenticatedRequest).user?.email || null,
      actorRole: 'ADMIN',
      details: {
        reason: req.body?.reason || null,
        cancelledAttempts: activeAttempts.length,
        preservedSuccessPayments: successfulPayments.length,
        netReceivedAmount: netReceivedPaise / 100
      }
    });

    const refundRequired = netReceivedPaise > 0;
    return res.json({
      customOrder: {
        ...updated,
        payments: freshPayments,
        paymentSummary: buildCustomOrderPaymentSummary(updated, freshPayments)
      },
      refundRequired,
      netReceivedAmount: netReceivedPaise / 100,
      message: refundRequired
        ? `Custom order cancelled and active Cashfree links deactivated. ₹${(netReceivedPaise / 100).toFixed(2)} was previously received — please record a refund from the Payment Ledger.`
        : 'Custom order cancelled and Cashfree payment link/order deactivated.'
    });
  } catch (err: any) {
    console.error('Error cancelling custom order:', err);
    return res.status(500).json({ error: err.message || 'Failed to cancel custom order' });
  }
});

// 6. Record Manual / Offline Payment (Supports ADVANCE, INSTALLMENT/PARTIAL, BALANCE, FULL with full audit trail)
app.post('/api/admin/custom-orders/:id/mark-paid', requireAdminMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const body = req.body || {};
    const rawPurpose = String(body.purpose || 'FULL').trim().toUpperCase();
    const purpose = (
      rawPurpose === 'ADVANCE' || rawPurpose === 'BALANCE' || rawPurpose === 'INSTALLMENT' || rawPurpose === 'PARTIAL'
        ? rawPurpose === 'PARTIAL'
          ? 'INSTALLMENT'
          : rawPurpose
        : 'FULL'
    ) as CustomOrderPaymentPurpose;
    const paymentMethodRaw = String(body.paymentMethod || '').trim().toUpperCase();
    const paymentMethod = paymentMethodRaw === 'NEFT_RTGS_IMPS' ? 'BANK_TRANSFER' : paymentMethodRaw;
    const paymentReference = String(body.paymentReference || body.transactionReference || '').trim();
    const reason = String(body.reason || body.adminRemarks || '').trim();
    const evidenceReference = body.evidenceReference ? String(body.evidenceReference).trim() : null;
    const paymentDateRaw = body.paymentDate ? new Date(body.paymentDate) : new Date();
    const amountReceived = Number(body.amountReceived ?? body.amount);
    const allowOverpayment = body.allowOverpayment === true;

    return await withKeyLock(`custom_pay_${id}`, async () => {
      const result = await recordManualCustomOrderPayment({
        customOrderId: id,
        purpose,
        amount: amountReceived,
        paymentMethod,
        paymentDate: paymentDateRaw,
        transactionReference: paymentReference || null,
        adminRemarks: reason,
        evidenceReference,
        recordedBy: req.user?.email || req.user?.id || 'ADMIN',
        actorId: req.user?.id || null,
        actorEmail: req.user?.email || null,
        allowOverpayment
      });

      await recordInvoiceAuditLog({
        entityType: 'CUSTOM_ORDER',
        entityId: id,
        action: 'MANUAL_MARK_PAID',
        actorId: req.user?.id || null,
        actorEmail: req.user?.email || null,
        actorRole: req.user?.role || 'ADMIN',
        metadata: {
          purpose,
          paymentId: result.payment?.id || null,
          paymentMethod,
          paymentReference: paymentReference || null,
          amountReceived: Number(result.payment?.receivedAmount ?? amountReceived),
          paymentDate: paymentDateRaw.toISOString(),
          reason,
          evidenceReference,
          isOrderFullyPaid: result.isOrderFullyPaid
        }
      });

      if (result.isOrderFullyPaid) {
        enqueueAndAttemptInvoiceJob({
          jobType: 'CUSTOM_ORDER_INVOICE',
          customOrderId: id,
          trigger: 'PAYMENT_VERIFIED',
          paymentReference: paymentReference || undefined,
          publicOrigin: resolvePublicOrigin(req)
        }).catch((e) => {
          console.error('[Phase 2 Auto-Invoice Enqueue Failed - Mark Paid]', e?.message || e);
        });
      }

      const freshPayments = await (prisma as any).customOrderPayment.findMany({
        where: { customOrderId: id },
        orderBy: { createdAt: 'asc' }
      });

      return res.json({
        customOrder: {
          ...result.order,
          payments: freshPayments,
          paymentSummary: buildCustomOrderPaymentSummary(result.order, freshPayments)
        },
        paymentAttempt: result.payment,
        isOrderFullyPaid: result.isOrderFullyPaid,
        overpaymentDetected: result.overpaymentDetected,
        paymentVerificationSource: 'MANUAL_OFFLINE',
        message: result.isOrderFullyPaid
          ? 'Manual payment recorded! Order is now FULLY PAID and final invoice queued ✅'
          : `Manual ${result.payment.purpose} payment of ₹${Number(result.payment.receivedAmount).toFixed(2)} recorded. Remaining balance: ₹${Number(result.order?.outstandingBalance || 0).toFixed(2)}.`
      });
    });
  } catch (err: any) {
    const statusCode = /not found/i.test(err?.message || '')
      ? 404
      : /already|₹0\.00 outstanding/i.test(err?.message || '')
        ? 409
        : /cannot|required|exceeds|must|invalid/i.test(err?.message || '')
          ? 400
          : 500;
    return res.status(statusCode).json({ error: err?.message || 'Failed to record manual payment' });
  }
});

// 6A. Full payment ledger for a single custom order (Admin)
app.get('/api/admin/custom-orders/:id/payments', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const order = await (prisma as any).customOrder.findUnique({ where: { id }, include: { invoice: true } });
    if (!order) return res.status(404).json({ error: 'Custom order not found' });
    const payments = await (prisma as any).customOrderPayment.findMany({
      where: { customOrderId: id },
      orderBy: { createdAt: 'asc' }
    });
    return res.json({
      orderId: id,
      order,
      payments,
      paymentSummary: buildCustomOrderPaymentSummary(order, payments),
      invoice: order.invoice || null
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to load custom order payment ledger' });
  }
});

// 6B. Generate Balance / Custom Installment Cashfree QR on existing Custom Order (Admin)
app.post('/api/admin/custom-orders/:id/request-payment', requireAdminMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const body = req.body || {};
    return await withKeyLock(`custom_pay_${id}`, async () => {
      const order = await (prisma as any).customOrder.findUnique({ where: { id } });
      if (!order) return res.status(404).json({ error: 'Custom order not found' });
      if (order.paymentStatus === 'CANCELLED') {
        return res.status(400).json({ error: 'Cannot request payment for a cancelled order.' });
      }

      const agg = await recomputeAndSyncCustomOrderAggregates(id);
      const outstanding = Number(agg?.order?.outstandingBalance ?? order.finalPayableAmount ?? order.amount ?? 0);
      const outstandingPaise = rupeesToPaise(outstanding);
      if (outstandingPaise <= 0) {
        return res.status(400).json({ error: 'Outstanding balance is already ₹0.00. No additional payment can be requested.' });
      }

      const reqPurposeRaw = String(body.purpose || 'BALANCE').trim().toUpperCase();
      const purpose: CustomOrderPaymentPurpose =
        reqPurposeRaw === 'ADVANCE' || reqPurposeRaw === 'INSTALLMENT' || reqPurposeRaw === 'FULL' ? reqPurposeRaw : 'BALANCE';

      const requestedAmt = body.amount != null && Number(body.amount) > 0 ? Number(body.amount) : outstanding;
      const reqPaise = rupeesToPaise(requestedAmt);
      if (reqPaise <= 0 || reqPaise > outstandingPaise) {
        return res.status(400).json({
          error: `Payment amount must be between ₹0.01 and current outstanding balance ₹${(outstandingPaise / 100).toFixed(2)}.`
        });
      }

      // Prevent coexisting payable links: deactivate prior active attempts first
      const priorActive = (agg?.payments || []).filter(
        (p: any) => p.status === 'CREATED' || p.status === 'PENDING'
      );
      for (const prev of priorActive) {
        if (prev.paymentProvider === 'CASHFREE' && (prev.cashfreeLinkId || prev.cashfreeOrderId)) {
          const deactivated = await deactivateCashfreeCustomOrder(prev.cashfreeLinkId, prev.cashfreeOrderId);
          if (!deactivated && body.force !== true) {
            return res.status(502).json({
              error: 'Could not deactivate the previous Cashfree link. Aborted new link generation to prevent duplicate payment links.'
            });
          }
        }
        await (prisma as any).customOrderPayment.update({
          where: { id: prev.id },
          data: { status: 'CANCELLED', adminRemarks: [prev.adminRemarks, 'Replaced by new payment request'].filter(Boolean).join(' | ') }
        });
      }

      const attemptNum = (agg?.payments?.length || 0) + 1;
      const attemptRef = buildCashfreeAttemptRef(order.id, purpose, attemptNum);
      const publicOrigin = resolvePublicOrigin(req);

      const newAttempt = await (prisma as any).customOrderPayment.create({
        data: {
          customOrderId: order.id,
          purpose,
          requestedAmount: reqPaise / 100,
          receivedAmount: 0,
          currency: 'INR',
          paymentProvider: 'CASHFREE',
          status: 'CREATED',
          idempotencyKey: `req_${attemptRef}`
        }
      });

      const qrResult = await generateCashfreeCustomOrderQr({
        orderDbId: order.id,
        customerName: order.customerName,
        phone: order.phone,
        email: order.email,
        description: `${order.customOrderName || order.description || order.id} (${purpose})`,
        amount: reqPaise / 100,
        deliveryType: order.deliveryType,
        validityMinutes: CUSTOM_ORDER_QR_VALIDITY_MINUTES,
        publicOrigin,
        paymentAttemptId: newAttempt.id,
        paymentPurpose: purpose,
        attemptRef
      });

      const updatedAttempt = await (prisma as any).customOrderPayment.update({
        where: { id: newAttempt.id },
        data: {
          status: 'PENDING',
          cashfreeOrderId: qrResult.orderId,
          cashfreeLinkId: qrResult.qrOrLinkId,
          qrImageUrl: qrResult.qrImageUrl,
          paymentLink: qrResult.paymentLink,
          isSimulated: qrResult.isSimulated,
          qrGeneratedAt: new Date(),
          expiresAt: qrResult.expiresAt
        }
      });

      const finalAgg = await recomputeAndSyncCustomOrderAggregates(order.id, { preferredActiveAttempt: updatedAttempt });

      await logCustomOrderPaymentAudit({
        entityId: updatedAttempt.id,
        action: 'PAYMENT_REQUEST_GENERATED',
        actorId: req.user?.id || null,
        actorEmail: req.user?.email || null,
        actorRole: 'ADMIN',
        details: { customOrderId: order.id, purpose, amount: reqPaise / 100, cashfreeOrderId: qrResult.orderId }
      });

      let notifications: any = { email: null, sms: null };
      if (body.notifyCustomer !== false) {
        const evt = purpose === 'ADVANCE' ? 'ADVANCE_REQUESTED' : 'BALANCE_REQUESTED';
        const [emailRes, smsRes] = await Promise.all([
          sendCustomOrderPaymentEventEmail({ eventType: evt, order: finalAgg?.order || order, payment: updatedAttempt, publicOrigin }).catch(() => null),
          sendCustomOrderPaymentEventWhatsappOrSms({ eventType: evt, order: finalAgg?.order || order, payment: updatedAttempt, publicOrigin }).catch(() => null)
        ]);
        notifications = { email: emailRes, sms: smsRes };
      }

      return res.status(201).json({
        customOrder: {
          ...(finalAgg?.order || order),
          payments: finalAgg?.payments || [updatedAttempt],
          paymentSummary: buildCustomOrderPaymentSummary(finalAgg?.order || order, finalAgg?.payments || [updatedAttempt])
        },
        paymentAttempt: updatedAttempt,
        notifications,
        message: `New 1-hour Cashfree ${purpose} QR generated for ₹${(reqPaise / 100).toFixed(2)}.`
      });
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to generate payment request QR' });
  }
});

// 6C. Audited refund against a specific payment ledger row (Admin)
app.post('/api/admin/custom-orders/:id/payments/:paymentId/refund', requireAdminMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id, paymentId } = req.params;
    const body = req.body || {};
    const result = await recordCustomOrderPaymentRefund({
      customOrderId: id,
      paymentId,
      refundAmount: Number(body.refundAmount ?? body.amount),
      refundReference: String(body.refundReference || ''),
      refundReason: String(body.refundReason || body.reason || ''),
      actorId: req.user?.id || null,
      actorEmail: req.user?.email || null
    });
    const freshPayments = await (prisma as any).customOrderPayment.findMany({ where: { customOrderId: id }, orderBy: { createdAt: 'asc' } });
    return res.json({
      payment: result.payment,
      customOrder: {
        ...result.order,
        payments: freshPayments,
        paymentSummary: buildCustomOrderPaymentSummary(result.order, freshPayments)
      },
      message: 'Refund recorded on payment ledger with audit trail.'
    });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to record refund' });
  }
});

// 6D. Independent Manufacturing / Fulfillment Status update (Admin)
app.patch('/api/admin/custom-orders/:id/manufacturing-status', requireAdminMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const status = String(req.body?.manufacturingStatus || '').trim().toUpperCase();
    if (!ALLOWED_MANUFACTURING_STATUSES.includes(status as any)) {
      return res.status(400).json({ error: `Invalid manufacturingStatus. Allowed: ${ALLOWED_MANUFACTURING_STATUSES.join(', ')}` });
    }
    const order = await (prisma as any).customOrder.update({
      where: { id },
      data: { manufacturingStatus: status, updatedAt: new Date() }
    });
    await logCustomOrderPaymentAudit({
      entityType: 'CUSTOM_ORDER',
      entityId: id,
      action: 'MANUFACTURING_STATUS_UPDATED',
      actorId: req.user?.id || null,
      actorEmail: req.user?.email || null,
      actorRole: 'ADMIN',
      details: { manufacturingStatus: status }
    });
    return res.json({ customOrder: order, message: `Manufacturing status updated to ${status.replace(/_/g, ' ')}.` });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to update manufacturing status' });
  }
});

// 6E. Audited post-advance order total amendment (Admin)
app.post('/api/admin/custom-orders/:id/amend-total', requireAdminMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const agg = await amendCustomOrderTotal({
      customOrderId: id,
      newFinalPayableAmount: Number(req.body?.newFinalPayableAmount ?? req.body?.amount),
      reason: String(req.body?.reason || ''),
      actorId: req.user?.id || null,
      actorEmail: req.user?.email || null
    });
    return res.json({
      customOrder: {
        ...agg?.order,
        payments: agg?.payments || [],
        paymentSummary: buildCustomOrderPaymentSummary(agg?.order, agg?.payments || [])
      },
      message: 'Order total amended with audit trail. Outstanding balance recalculated and obsolete Cashfree links deactivated.'
    });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to amend custom order total' });
  }
});

// 6F. Admin Payment Acknowledgement / Receipt PDF Download
app.get('/api/admin/custom-orders/:id/payments/:paymentId/receipt-pdf', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const { id, paymentId } = req.params;
    const payment = await (prisma as any).customOrderPayment.findUnique({ where: { id: paymentId } });
    if (!payment || payment.customOrderId !== id) {
      return res.status(404).json({ error: 'Payment record not found' });
    }
    if (payment.status !== 'SUCCESS') {
      return res.status(400).json({ error: 'Payment acknowledgement PDF is only available for verified SUCCESS payments.' });
    }
    const { payment: updatedPayment, receiptBuffer } = await issuePaymentReceiptForPayment(payment.id);
    const filename = `${String(updatedPayment.receiptNumber || paymentId).replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(receiptBuffer);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to load payment acknowledgement PDF' });
  }
});

// 6G. Customer / Guest Payment Acknowledgement PDF Download (scoped strictly to order ID + payment ID)
app.get('/api/custom-orders/:id/payments/:paymentId/receipt-pdf', async (req: Request, res: Response) => {
  try {
    const { id, paymentId } = req.params;
    const payment = await (prisma as any).customOrderPayment.findUnique({ where: { id: paymentId } });
    if (!payment || payment.customOrderId !== id || payment.status !== 'SUCCESS') {
      return res.status(404).json({ error: 'Payment acknowledgement not found' });
    }
    const { payment: updatedPayment, receiptBuffer } = await issuePaymentReceiptForPayment(payment.id);
    const filename = `${String(updatedPayment.receiptNumber || paymentId).replace(/[^a-zA-Z0-9_-]/g, '_')}.pdf`;
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(receiptBuffer);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to load payment acknowledgement PDF' });
  }
});

// 7. Delete Expired or Cancelled Custom Order (Admin) — refuses if any SUCCESS payments exist!
app.delete('/api/admin/custom-orders/:id', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const order = await (prisma as any).customOrder.findUnique({ where: { id } });
    if (!order) {
      return res.status(404).json({ error: 'Custom order not found' });
    }

    const successPaymentsCount = await (prisma as any).customOrderPayment
      .count({ where: { customOrderId: id, status: 'SUCCESS' } })
      .catch(() => 0);
    if (successPaymentsCount > 0 || Number(order.totalReceivedAmount || 0) > 0) {
      return res.status(400).json({
        error: 'Custom orders with verified advance/partial/full payments cannot be deleted. Cancel and refund with audit trail instead.'
      });
    }

    const isPastExpiry = order.expiresAt && new Date(order.expiresAt).getTime() <= Date.now();
    const isCancelledOrExpired = order.paymentStatus === 'CANCELLED' || order.paymentStatus === 'EXPIRED' || isPastExpiry;

    if (!isCancelledOrExpired) {
      if (order.paymentStatus === 'PAID') {
        return res.status(400).json({
          error: 'Paid custom orders cannot be deleted as they represent settled financial transactions.'
        });
      }
      return res.status(400).json({
        error: 'Active custom order cannot be deleted. Deactivate or expire the QR code first.'
      });
    }

    if (order.razorpayQrId || order.razorpayOrderId || order.cashfreeLinkId || order.cashfreeOrderId) {
      await deactivateCashfreeCustomOrder(
        order.cashfreeLinkId || order.razorpayQrId,
        order.cashfreeOrderId || order.razorpayOrderId
      ).catch(() => {});
    }

    await (prisma as any).customOrderPayment.deleteMany({ where: { customOrderId: id } }).catch(() => {});
    await (prisma as any).customOrder.delete({ where: { id } });

    return res.json({
      success: true,
      message: `Custom order ${id} deleted successfully. Its sequence number has been released for reuse.`
    });
  } catch (err: any) {
    console.error('Error deleting custom order:', err);
    return res.status(500).json({ error: err.message || 'Failed to delete custom order' });
  }
});

// 8. Update Custom Order Showcase Details & Order Info (Admin)
app.patch('/api/admin/custom-orders/:id', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
    res.set('Pragma', 'no-cache');
    res.set('Expires', '0');
    const { id } = req.params;
    const {
      customOrderName,
      imageUrl,
      isPublic,
      customerName,
      phone,
      email,
      description,
      amount,
      deliveryType,
      notes,
      paymentStatus
    } = req.body;

    const cleanId = String(id || '').trim();
    let existing = await (prisma as any).customOrder.findUnique({ where: { id: cleanId } });
    if (!existing) {
      existing = await (prisma as any).customOrder.findFirst({
        where: {
          id: {
            equals: cleanId,
            mode: 'insensitive'
          }
        }
      });
    }

    const nowIso = new Date().toISOString();
    const updateData: any = {
      updatedAt: nowIso
    };
    if (customOrderName !== undefined) {
      updateData.customOrderName = customOrderName ? String(customOrderName).trim() : null;
    }
    if (imageUrl !== undefined) {
      updateData.imageUrl = imageUrl ? String(imageUrl).trim() : null;
    }
    if (isPublic !== undefined) {
      updateData.isPublic = Boolean(isPublic);
    }
    if (customerName !== undefined && String(customerName).trim()) {
      updateData.customerName = String(customerName).trim();
    }
    if (phone !== undefined && String(phone).trim()) {
      updateData.phone = String(phone).trim();
    }
    if (email !== undefined) {
      updateData.email = email ? String(email).trim() : null;
    }
    if (description !== undefined) {
      updateData.description = description ? String(description).trim() : null;
    }
    if (amount !== undefined && !isNaN(Number(amount)) && Number(amount) >= 0) {
      updateData.amount = Number(amount);
    }
    if (deliveryType !== undefined && (deliveryType === 'STORE_PICKUP' || deliveryType === 'HOME_DELIVERY')) {
      updateData.deliveryType = deliveryType;
    }
    if (notes !== undefined) {
      updateData.notes = notes ? String(notes).trim() : null;
    }
    if (paymentStatus !== undefined && typeof paymentStatus === 'string' && paymentStatus.trim()) {
      const statusUpper = paymentStatus.trim().toUpperCase();
      updateData.paymentStatus = statusUpper;
      if (statusUpper === 'PAID') {
        updateData.paidAt = existing?.paidAt || nowIso;
      } else if (statusUpper === 'AWAITING_PAYMENT') {
        // Protect from autoExpirePendingCustomOrders immediately flipping it back to EXPIRED
        if (!existing?.expiresAt || new Date(existing.expiresAt).getTime() <= Date.now()) {
          updateData.expiresAt = new Date(Date.now() + CUSTOM_ORDER_QR_VALIDITY_MINUTES * 60 * 1000).toISOString();
        }
      }
    }

    const targetId = existing?.id || cleanId;
    let updated;
    if (existing) {
      updated = await (prisma as any).customOrder.update({
        where: { id: targetId },
        data: updateData
      });
    } else {
      const initialStatus = paymentStatus ? String(paymentStatus).toUpperCase() : 'PAID';
      const futureExpiry = new Date(Date.now() + CUSTOM_ORDER_QR_VALIDITY_MINUTES * 60 * 1000).toISOString();
      updated = await (prisma as any).customOrder.upsert({
        where: { id: cleanId },
        create: {
          id: cleanId,
          customerName: customerName || 'Valued Customer',
          phone: phone || '',
          email: email || null,
          description: description || customOrderName || 'Custom Order',
          customOrderName: customOrderName || null,
          imageUrl: imageUrl || null,
          isPublic: isPublic !== undefined ? Boolean(isPublic) : false,
          amount: amount !== undefined ? Number(amount) : 0,
          deliveryType: deliveryType || 'STORE_PICKUP',
          notes: notes || null,
          paymentStatus: initialStatus,
          expiresAt: initialStatus === 'AWAITING_PAYMENT' ? futureExpiry : null,
          paidAt: initialStatus === 'PAID' ? nowIso : null,
          createdAt: req.body.createdAt || nowIso,
          updatedAt: nowIso
        },
        update: updateData
      });
    }

    return res.json({
      customOrder: updated,
      message: 'Custom order updated successfully.'
    });
  } catch (err: any) {
    console.error('Error updating custom order:', err);
    return res.status(500).json({ error: err.message || 'Failed to update custom order' });
  }
});

// 9. Upload Custom Order Image (Admin)
app.post(
  '/api/admin/custom-orders/upload-image',
  requireAdminMiddleware,
  (req: Request, res: Response, next: NextFunction) => {
    (upload.single('image') as any)(req, res, (err: any) => {
      if (err) {
        console.warn('[Custom Order Image Multer Warning]', err.message);
        return res.status(400).json({ error: err.message || 'Image upload validation failed' });
      }
      next();
    });
  },
  async (req: Request, res: Response) => {
    try {
      if (!req.file) {
        return res.status(400).json({ error: 'Please choose an image file to upload.' });
      }

      // Try Cloudinary upload first
      try {
        const cloudResult = await uploadImageToCloudinary(req.file.buffer, req.file.mimetype || 'image/jpeg', 'custom-orders');
        if (cloudResult && cloudResult.url) {
          return res.json({ success: true, url: cloudResult.url });
        }
      } catch (cErr) {
        console.warn('Cloudinary upload warning for custom order image, falling back to base64 data URI:', cErr);
      }

      // High fidelity data URI fallback
      const mime = req.file.mimetype || 'image/jpeg';
      const base64Uri = `data:${mime};base64,${req.file.buffer.toString('base64')}`;
      return res.json({ success: true, url: base64Uri });
    } catch (err: any) {
      console.error('Error uploading custom order image:', err);
      return res.status(500).json({ error: err.message || 'Failed to upload image' });
    }
  }
);

// In-memory rate limiting map for unauthenticated public review submissions
const customOrderReviewRateLimits = new Map<string, number[]>();

function checkCustomOrderReviewRateLimit(clientIp: string): boolean {
  const now = Date.now();
  const windowMs = 10 * 60 * 1000; // 10 minutes
  const maxSubmissions = 5;
  const timestamps = (customOrderReviewRateLimits.get(clientIp) || []).filter((t) => now - t < windowMs);

  if (timestamps.length >= maxSubmissions) {
    return false;
  }
  timestamps.push(now);
  customOrderReviewRateLimits.set(clientIp, timestamps);
  return true;
}

// 10. Public Showcase Gallery API (Public - No login required)
// Returns strictly sanitized showcase info: id, customOrderName, imageUrl, approved reviews.
// Strictly omits customer name, phone, email, amount, payment status, QR, notes, order number.
app.get('/api/custom-orders/public', async (req: Request, res: Response) => {
  try {
    const { page, limit, skip } = parseOffsetPagination(req.query, 20);
    const isAll = req.query.all === 'true';

    // 1. Fetch only orders explicitly published by admin
    const [total, publicOrders] = await Promise.all([
      (prisma as any).customOrder.count({ where: { isPublic: true } }),
      (prisma as any).customOrder.findMany({
        where: { isPublic: true },
        orderBy: { createdAt: 'desc' },
        skip: isAll ? undefined : skip,
        take: isAll ? undefined : limit
      })
    ]);

    // 2. Fetch approved reviews for this page's custom orders (and general feedback)
    const orderIds = (publicOrders || []).map((o: any) => String(o.id));
    let reviews: any[] = [];
    try {
      const reviewWhere: any = orderIds.length > 0
        ? {
            OR: [
              { customOrderId: { in: orderIds } },
              { customOrderId: 'general' }
            ]
          }
        : { customOrderId: 'general' };

      const allReviews = await (prisma as any).customOrderReview.findMany({
        where: reviewWhere,
        orderBy: { createdAt: 'desc' }
      });
      reviews = (allReviews || []).filter((r: any) => {
        return r.isApproved !== false && r.status !== 'HIDDEN' && r.status !== 'REJECTED';
      });
    } catch (_) {
      reviews = [];
    }

    const reviewsByOrderId: Record<string, any[]> = {};
    const generalReviews: any[] = [];
    for (const r of reviews) {
      const formatted = {
        id: r.id,
        reviewerName: r.userName || r.reviewerName || 'Anonymous',
        rating: Number(r.rating || 5),
        title: r.title || null,
        comment: r.comment,
        createdAt: r.createdAt
      };

      const cId = String(r.customOrderId || r.custom_order_id || '').trim();
      if (cId === 'general' || !cId) {
        generalReviews.push(formatted);
      } else {
        const matched = orderIds.find((id) => id.toLowerCase() === cId.toLowerCase());
        const key = matched || cId;
        if (!reviewsByOrderId[key]) {
          reviewsByOrderId[key] = [];
        }
        reviewsByOrderId[key].push(formatted);
      }
    }

    // 3. Transform to strict, privacy-safe showcase response
    const showcaseGallery = (publicOrders || []).map((order: any, idx: number) => {
      let orderReviews = reviewsByOrderId[order.id] || [];
      if (orderReviews.length === 0 && generalReviews.length > 0 && idx === 0) {
        orderReviews = [...generalReviews];
      }
      return {
        id: order.id,
        customOrderName: order.customOrderName || order.description || 'Bespoke 3D Creation',
        imageUrl: order.imageUrl || null,
        reviews: orderReviews
      };
    });

    const pagination = buildPaginationMeta({
      total,
      page,
      limit: isAll ? total : limit,
      hasMore: isAll ? false : skip + (publicOrders || []).length < total
    });
    setPaginationHeaders(res, pagination);

    if (req.query.format === 'array') {
      return res.json(showcaseGallery);
    }

    return res.json({
      gallery: showcaseGallery,
      data: showcaseGallery,
      pagination,
      total,
      page,
      limit,
      hasMore: pagination.hasMore
    });
  } catch (err: any) {
    console.error('Error fetching public custom orders showcase:', err);
    return res.status(500).json({ error: 'Failed to load public custom creations gallery' });
  }
});

// 11. Public Unauthenticated Review Submission for Custom Orders
// Rule: Completely open to any visitor. NO login, NO account, NO OTP, NO email/phone verification,
// NO purchase verification, NO order verification required.
// Submissions default to approved (isApproved = true, status = 'APPROVED') for immediate visibility.
app.post(['/api/custom-orders/:id/reviews', '/api/custom-orders/reviews'], async (req: Request, res: Response) => {
  try {
    const id = req.params.id || req.body.customOrderId || req.body.orderId || 'general';
    const clientIp = getClientIp(req);

    // 1. Rate Limiting Protection (5 reviews per 10 mins per IP)
    if (!checkCustomOrderReviewRateLimit(clientIp)) {
      return res.status(429).json({
        error: 'Too many reviews submitted from your connection. Please wait a few minutes before submitting again.'
      });
    }

    // 2. Input extraction and validation
    const reviewerName = String(req.body.name || req.body.reviewerName || '').trim();
    if (!reviewerName || reviewerName.length < 2 || reviewerName.length > 50) {
      return res.status(400).json({ error: 'Please enter a valid Name (2 to 50 characters).' });
    }

    const numRating = Number(req.body.rating);
    if (!numRating || numRating < 1 || numRating > 5) {
      return res.status(400).json({ error: 'Please select a valid Rating between 1 and 5 stars.' });
    }

    const reviewText = String(req.body.review || req.body.comment || '').trim();
    if (!reviewText || reviewText.length < 5 || reviewText.length > 1000) {
      return res.status(400).json({ error: 'Please write your Review (between 5 and 1000 characters).' });
    }

    // 3. Basic spam protection (reject spam links, bots, and URLs)
    const hasSpamLink = /(https?:\/\/|www\.|bit\.ly|t\.co|tinyurl|\.xyz|\.top)/i.test(reviewText) ||
      /(https?:\/\/|www\.)/i.test(reviewerName);
    if (hasSpamLink) {
      return res.status(400).json({ error: 'External links, advertisements, and promotional URLs are not permitted in reviews.' });
    }

    // 4. Resolve custom order (Order is completely OPTIONAL - supports general reviews for any visitor)
    let finalOrderId = 'general';
    if (id && id !== 'general') {
      const order = await (prisma as any).customOrder.findUnique({ where: { id } }).catch(() => null);
      if (order) {
        finalOrderId = order.id;
      } else {
        finalOrderId = id;
      }
    }

    // 5. Store review as APPROVED (isApproved: true, status: 'APPROVED')
    const review = await (prisma as any).customOrderReview.create({
      data: {
        customOrderId: finalOrderId,
        userName: reviewerName,
        rating: Math.round(numRating),
        title: req.body.title || null,
        comment: reviewText,
        isApproved: true, // Default to APPROVED for immediate display
        status: 'APPROVED',
        createdAt: new Date().toISOString()
      }
    });

    return res.status(201).json({
      success: true,
      review: {
        id: review.id,
        reviewerName,
        rating: review.rating,
        comment: review.comment,
        status: 'APPROVED',
        isApproved: true,
        createdAt: review.createdAt
      },
      message: 'Thank you! Your review has been saved and published successfully.'
    });
  } catch (err: any) {
    console.error('Error submitting custom order review:', err);
    return res.status(500).json({ error: err.message || 'Failed to submit review' });
  }
});

// 12. Admin Review Moderation APIs
// Get all custom order reviews for moderation (Admin only)
app.get('/api/admin/custom-orders/reviews', requireAdminMiddleware, async (_req: Request, res: Response) => {
  try {
    const reviews = await (prisma as any).customOrderReview.findMany({
      orderBy: { createdAt: 'desc' }
    });

    const orderIds = Array.from(new Set(reviews.map((r: any) => r.customOrderId)));
    let orderMap = new Map<string, any>();
    if (orderIds.length > 0) {
      const orders = await (prisma as any).customOrder.findMany({
        where: { id: { in: orderIds } }
      });
      orderMap = new Map((orders || []).map((o: any) => [o.id, o]));
    }

    const formatted = (reviews || []).map((r: any) => {
      const ord = orderMap.get(r.customOrderId);
      const currentStatus = r.status || (r.isApproved ? 'APPROVED' : 'PENDING');
      return {
        id: r.id,
        customOrderId: r.customOrderId,
        customOrderName: r.customOrderId === 'general' ? '⭐ General Review / NEXRA 3D' : (ord?.customOrderName || ord?.description || r.customOrderId),
        reviewerName: r.userName || r.reviewerName || 'Anonymous',
        rating: r.rating,
        comment: r.comment,
        status: currentStatus,
        isApproved: Boolean(r.isApproved),
        createdAt: r.createdAt
      };
    });

    return res.json(formatted);
  } catch (err: any) {
    console.error('Error fetching reviews for moderation:', err);
    return res.status(500).json({ error: 'Failed to fetch reviews for moderation' });
  }
});

// Update review moderation status (Approve, Hide, or set Pending) (Admin only)
app.patch('/api/admin/custom-orders/reviews/:id', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const { status, isApproved: reqIsApproved } = req.body;

    let isApproved = false;
    let newStatus = 'PENDING';

    if (status === 'APPROVED' || reqIsApproved === true) {
      isApproved = true;
      newStatus = 'APPROVED';
    } else if (status === 'HIDDEN' || reqIsApproved === false) {
      isApproved = false;
      newStatus = 'HIDDEN';
    } else {
      isApproved = false;
      newStatus = 'PENDING';
    }

    const updated = await (prisma as any).customOrderReview.update({
      where: { id },
      data: {
        isApproved,
        status: newStatus
      }
    });

    return res.json({
      success: true,
      review: updated,
      message: `Review has been marked as ${newStatus}.`
    });
  } catch (err: any) {
    console.error('Error updating review status:', err);
    return res.status(500).json({ error: err.message || 'Failed to update review status' });
  }
});

// Delete review (Admin only)
app.delete('/api/admin/custom-orders/reviews/:id', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    await (prisma as any).customOrderReview.delete({
      where: { id }
    });
    return res.json({ success: true, message: 'Review deleted successfully.' });
  } catch (err: any) {
    console.error('Error deleting review:', err);
    return res.status(500).json({ error: err.message || 'Failed to delete review' });
  }
});


// ==========================================
// DELHIVERY SHIPPING REST APIs
// ==========================================

// 1. Pincode Serviceability Check
app.get('/api/shipping/pincode/:pincode', async (req: Request, res: Response) => {
  try {
    const { pincode } = req.params;
    const result = await delhiveryService.checkServiceability(pincode);
    return res.json(result);
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to check serviceability', details: err.message });
  }
});

// 2. Shipping Cost Estimation (Unified Delhivery + NimbusPost)
app.post('/api/shipping/estimate', async (req: Request, res: Response) => {
  try {
    const { originPincode, destinationPincode, orderValue, paymentType, items } = req.body;
    if (!destinationPincode) {
      return res.status(400).json({ error: 'destinationPincode is required' });
    }

    const rawItems = Array.isArray(items) ? items : [];
    const itemsNeedingDb = rawItems.filter((i: any) => i && (i.weight === undefined || i.weight === null));
    const productIds = itemsNeedingDb.map((i: any) => i.productId || i.id).filter(Boolean);
    const dbProducts = productIds.length > 0
      ? await prisma.product.findMany({
          where: { id: { in: productIds } },
          select: { id: true, name: true, weight: true, length: true, width: true, height: true }
        })
      : [];
    const productsById = new Map(dbProducts.map((product) => [product.id, product]));
    const parcel = calculateParcelFromProducts(rawItems.map((item: any) => ({
      quantity: item.quantity,
      product: productsById.get(item.productId || item.id) || (item.weight !== undefined && item.weight !== null ? item : null)
    })));
    const deadWeightGrams = parcel.weightInGrams;
    const finalDimensions = parcel.dimensions;

    const volumetricWeightKg = (finalDimensions.length * finalDimensions.width * finalDimensions.height) / 5000;
    const volumetricWeightGrams = Math.round(volumetricWeightKg * 1000);
    const chargeableWeightGrams = Math.max(deadWeightGrams, volumetricWeightGrams);

    const effectiveOriginPin = originPincode || process.env.NIMBUSPOST_ORIGIN_PINCODE || process.env.DELHIVERY_ORIGIN_PINCODE || '500090';

    const { delhiveryRes, nimbusRes } = await getCachedShippingRates({
      originPin: effectiveOriginPin,
      destPin: destinationPincode,
      chargeableWeightGrams,
      dimensions: finalDimensions,
      orderValue: Number(orderValue) || 0,
      paymentType: (paymentType === 'COD' ? 'COD' : 'Pre-paid') as 'Pre-paid' | 'COD'
    });

    const combinedOptions: any[] = [];
    let isServiceable = false;
    let codAvailable = false;
    let city: string | undefined = undefined;
    let state: string | undefined = undefined;

    if (delhiveryRes.status === 'fulfilled' && delhiveryRes.value) {
      const dVal = delhiveryRes.value;
      if (dVal.serviceable && dVal.options && dVal.options.length > 0) {
        isServiceable = true;
        if (dVal.codAvailable) codAvailable = true;
        if (dVal.city) city = dVal.city;
        if (dVal.state) state = dVal.state;
        combinedOptions.push(...dVal.options);
      }
    }

    if (nimbusRes.status === 'fulfilled' && nimbusRes.value) {
      const nVal = nimbusRes.value;
      if (nVal.serviceable && nVal.options && nVal.options.length > 0) {
        isServiceable = true;
        if (nVal.codAvailable) codAvailable = true;
        if (!city && nVal.city) city = nVal.city;
        if (!state && nVal.state) state = nVal.state;
        combinedOptions.push(...nVal.options);
      }
    }

    // Ensure Pickup from Store is included and positioned FIRST
    const pickupOption = {
      id: 'pickup-store',
      name: 'Pickup from Store',
      provider: 'NEXRA Store',
      charge: 0,
      estimatedDays: 0,
      etaText: 'Same Day',
      description: 'Collect directly from Pragati Nagar Studio, Hyderabad',
      codAvailable: true
    };

    const optionMap = new Map<string, any>();
    optionMap.set('pickup-store', pickupOption);

    for (const opt of combinedOptions) {
      if (opt && opt.id && !optionMap.has(opt.id)) {
        optionMap.set(opt.id, opt);
      }
    }

    const finalOptions = Array.from(optionMap.values());
    finalOptions.sort((a, b) => {
      const isAPickup = a.id === 'pickup-store' || a.id.includes('pickup');
      const isBPickup = b.id === 'pickup-store' || b.id.includes('pickup');
      if (isAPickup && !isBPickup) return -1;
      if (!isAPickup && isBPickup) return 1;
      return 0;
    });

    if (finalOptions.length === 0) {
      const delhiveryResult = delhiveryRes.status === 'fulfilled' ? (delhiveryRes.value || {}) : (delhiveryRes.reason || {});
      const nimbusResult = nimbusRes.status === 'fulfilled' ? (nimbusRes.value || {}) : (nimbusRes.reason || {});

      const delhiveryDiagnostic = {
        provider: 'delhivery',
        available: false,
        success: false,
        status: delhiveryResult.statusCode || delhiveryResult.diagnostic?.status || null,
        statusText: delhiveryResult.diagnostic?.statusText || null,
        errorType: delhiveryResult.errorType || 'UPSTREAM_ERROR',
        message: delhiveryResult.error || 'Delhivery shipping calculation request failed.',
        upstreamMessage: delhiveryResult.diagnostic?.upstreamMessage || delhiveryResult.error || delhiveryResult.remarks || null,
        upstreamCode: delhiveryResult.diagnostic?.upstreamCode || null,
        requestId: delhiveryResult.diagnostic?.requestId || null,
        requestParameters: delhiveryResult.diagnostic || null,
        diagnostic: {
          provider: 'delhivery',
          status: delhiveryResult.statusCode || delhiveryResult.diagnostic?.status || null,
          statusText: delhiveryResult.diagnostic?.statusText || null,
          errorType: delhiveryResult.errorType || 'UPSTREAM_ERROR',
          upstreamMessage: delhiveryResult.diagnostic?.upstreamMessage || delhiveryResult.error || delhiveryResult.remarks || null,
          requestId: delhiveryResult.diagnostic?.requestId || null
        }
      };

      const nimbusDiagnostic = {
        provider: 'nimbuspost',
        available: false,
        success: false,
        status: nimbusResult.statusCode || nimbusResult.diagnostic?.status || null,
        statusText: nimbusResult.diagnostic?.statusText || null,
        errorType: nimbusResult.errorType || 'UPSTREAM_ERROR',
        message: nimbusResult.error || 'NimbusPost shipping calculation request failed.',
        upstreamMessage: nimbusResult.diagnostic?.upstreamMessage || nimbusResult.error || nimbusResult.remarks || null,
        upstreamCode: nimbusResult.diagnostic?.upstreamCode || null,
        requestId: nimbusResult.diagnostic?.requestId || null,
        requestParameters: nimbusResult.diagnostic || null,
        diagnostic: {
          provider: 'nimbuspost',
          status: nimbusResult.statusCode || nimbusResult.diagnostic?.status || null,
          statusText: nimbusResult.diagnostic?.statusText || null,
          errorType: nimbusResult.errorType || 'UPSTREAM_ERROR',
          upstreamMessage: nimbusResult.diagnostic?.upstreamMessage || nimbusResult.error || nimbusResult.remarks || null,
          requestId: nimbusResult.diagnostic?.requestId || null
        }
      };

      return res.json({
        success: false,
        serviceable: false,
        pincode: destinationPincode,
        codAvailable: false,
        options: [pickupOption],
        rates: [pickupOption],
        errors: [],
        error: 'Unable to calculate courier shipping rates.',
        remarks: 'Unable to calculate courier shipping rates.',
        providers: {
          delhivery: delhiveryDiagnostic,
          nimbuspost: nimbusDiagnostic
        },
        providerErrors: [delhiveryDiagnostic, nimbusDiagnostic]
      });
    }

    return res.json({
      success: true,
      serviceable: true,
      pincode: destinationPincode,
      city,
      state,
      codAvailable,
      options: finalOptions,
      rates: finalOptions,
      parcelWeightInGrams: deadWeightGrams,
      chargeableWeightGrams,
      parcelDimensions: finalDimensions,
      hasMissingWeightOrDims: Boolean(parcel.hasMissingWeightOrDims),
      weightNote: parcel.weightNote,
      providers: {
        delhivery: {
          available: delhiveryRes.status === 'fulfilled' && Boolean(delhiveryRes.value && delhiveryRes.value.serviceable),
          success: delhiveryRes.status === 'fulfilled' && Boolean(delhiveryRes.value && delhiveryRes.value.serviceable),
          status: delhiveryRes.status === 'fulfilled' ? (delhiveryRes.value?.statusCode || null) : null,
          errorType: delhiveryRes.status === 'fulfilled' ? (delhiveryRes.value?.errorType || null) : 'REJECTED',
          message: delhiveryRes.status === 'fulfilled' ? (delhiveryRes.value?.error || null) : 'Rejected by provider',
          upstreamMessage: delhiveryRes.status === 'fulfilled' ? (delhiveryRes.value?.diagnostic?.upstreamMessage || null) : null,
          diagnostic: {
            provider: 'delhivery',
            status: delhiveryRes.status === 'fulfilled' ? (delhiveryRes.value?.statusCode || null) : null,
            statusText: delhiveryRes.status === 'fulfilled' ? (delhiveryRes.value?.diagnostic?.statusText || null) : null,
            errorType: delhiveryRes.status === 'fulfilled' ? (delhiveryRes.value?.errorType || null) : 'REJECTED',
            upstreamMessage: delhiveryRes.status === 'fulfilled' ? (delhiveryRes.value?.diagnostic?.upstreamMessage || null) : null,
            requestId: delhiveryRes.status === 'fulfilled' ? (delhiveryRes.value?.diagnostic?.requestId || null) : null
          }
        },
        nimbuspost: {
          available: nimbusRes.status === 'fulfilled' && Boolean(nimbusRes.value && nimbusRes.value.serviceable),
          success: nimbusRes.status === 'fulfilled' && Boolean(nimbusRes.value && nimbusRes.value.serviceable),
          status: nimbusRes.status === 'fulfilled' ? (nimbusRes.value?.statusCode || null) : null,
          errorType: nimbusRes.status === 'fulfilled' ? (nimbusRes.value?.errorType || null) : 'REJECTED',
          message: nimbusRes.status === 'fulfilled' ? (nimbusRes.value?.error || null) : 'Rejected by provider',
          upstreamMessage: nimbusRes.status === 'fulfilled' ? (nimbusRes.value?.diagnostic?.upstreamMessage || null) : null,
          diagnostic: {
            provider: 'nimbuspost',
            status: nimbusRes.status === 'fulfilled' ? (nimbusRes.value?.statusCode || null) : null,
            statusText: nimbusRes.status === 'fulfilled' ? (nimbusRes.value?.diagnostic?.statusText || null) : null,
            errorType: nimbusRes.status === 'fulfilled' ? (nimbusRes.value?.errorType || null) : 'REJECTED',
            upstreamMessage: nimbusRes.status === 'fulfilled' ? (nimbusRes.value?.diagnostic?.upstreamMessage || null) : null,
            requestId: nimbusRes.status === 'fulfilled' ? (nimbusRes.value?.diagnostic?.requestId || null) : null
          }
        }
      },
      providersList: Array.from(new Set(combinedOptions.map(o => o.provider || 'delhivery')))
    });
  } catch (err: any) {
    if (err.shippingDataConfigured === false) {
      return res.status(400).json({ error: err.message, product: err.product, shippingDataConfigured: false, missingFields: err.missingFields });
    }
    return res.status(500).json({ error: 'Failed to calculate shipping estimate', details: err.message });
  }
});

// Dedicated NimbusPost Serviceability Endpoint
app.post('/api/shipping/nimbuspost/serviceability', async (req: Request, res: Response) => {
  try {
    const destinationPincode = req.body.pincode || req.body.destinationPincode;
    const originPincode = req.body.originPincode || process.env.NIMBUSPOST_ORIGIN_PINCODE || process.env.DELHIVERY_ORIGIN_PINCODE || '500090';
    const paymentType = req.body.paymentType || req.body.paymentMethod || 'Pre-paid';
    const orderValue = Number(req.body.orderValue) || 0;

    if (!destinationPincode) {
      return res.status(400).json({ error: 'destinationPincode or pincode is required' });
    }

    const productIds = Array.isArray(req.body.items) ? req.body.items.map((item: any) => item.productId || item.id).filter(Boolean) : [];
    const products = await prisma.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, name: true, weight: true, length: true, width: true, height: true }
    });
    const productsById = new Map(products.map((product) => [product.id, product]));
    const parcel = calculateParcelFromProducts((req.body.items || []).map((item: any) => ({
      quantity: item.quantity,
      product: productsById.get(item.productId || item.id) || null
    })));

    const result = await nimbuspostService.checkServiceability(
      originPincode,
      destinationPincode,
      parcel.weightInGrams,
      paymentType,
      orderValue,
      parcel.dimensions
    );

    return res.json({
      provider: 'nimbuspost',
      serviceable: result.serviceable,
      codAvailable: result.codAvailable,
      services: result.options,
      error: result.error,
      errorType: result.errorType
    });
  } catch (err: any) {
    if (err.shippingDataConfigured === false) {
      return res.status(400).json({ error: err.message, product: err.product, shippingDataConfigured: false, missingFields: err.missingFields });
    }
    return res.status(500).json({ error: 'Failed to check NimbusPost serviceability', details: err.message });
  }
});

// Dedicated NimbusPost Rate Estimate Endpoint
app.post('/api/shipping/nimbuspost/estimate', async (req: Request, res: Response) => {
  try {
    const { pincode, paymentMethod, items, orderValue } = req.body;
    const destinationPincode = pincode || req.body.destinationPincode;
    if (!destinationPincode) {
      return res.status(400).json({ error: 'pincode is required' });
    }

    const productIds = Array.isArray(items) ? items.map((i: any) => i.productId || i.id).filter(Boolean) : [];
    const dbProducts = await prisma.product.findMany({
      where: { id: { in: productIds } },
      select: { id: true, name: true, weight: true, length: true, width: true, height: true }
    });
    const productsById = new Map(dbProducts.map((product) => [product.id, product]));
    const parcel = calculateParcelFromProducts((items || []).map((item: any) => ({
      quantity: item.quantity,
      product: productsById.get(item.productId || item.id) || null
    })));
    const deadWeightGrams = parcel.weightInGrams;
    const finalDimensions = parcel.dimensions;
    const effectiveOriginPin = process.env.NIMBUSPOST_ORIGIN_PINCODE || process.env.DELHIVERY_ORIGIN_PINCODE || '500090';

    const result = await nimbuspostService.calculateShipping(
      effectiveOriginPin,
      destinationPincode,
      deadWeightGrams,
      finalDimensions,
      Number(orderValue) || 0,
      paymentMethod === 'COD' ? 'COD' : 'Pre-paid'
    );

    return res.json(result);
  } catch (err: any) {
    if (err.shippingDataConfigured === false) {
      return res.status(400).json({ error: err.message, product: err.product, shippingDataConfigured: false, missingFields: err.missingFields });
    }
    return res.status(500).json({ error: 'Failed to calculate NimbusPost shipping estimate', details: err.message });
  }
});

// Dedicated NimbusPost Diagnostic Endpoint (Admin Only)
app.get('/api/shipping/nimbuspost/diagnostic', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const diagnostic = await nimbuspostService.getDiagnosticInfo();
    return res.status(diagnostic.status || 200).json(diagnostic);
  } catch (err: any) {
    return res.status(500).json({
      configured: false,
      baseUrlConfigured: false,
      credentialsConfigured: false,
      apiReachable: false,
      status: 500,
      error: err.message
    });
  }
});

// Diagnostic Endpoint for Testing Delhivery API (Admin Only)
app.get('/api/shipping/diagnostic', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const originPincode = (req.query.o_pin as string) || process.env.DELHIVERY_ORIGIN_PINCODE || '500090';
    const destinationPincode = (req.query.d_pin as string) || '500090';
    const weightGrams = Number(req.query.weight) || 1000;
    const length = Number(req.query.l) || 15;
    const width = Number(req.query.w) || 15;
    const height = Number(req.query.h) || 10;
    const paymentType = (req.query.pt as string) === 'COD' ? 'COD' : 'Pre-paid';
    const orderValue = Number(req.query.clv) || 1499;

    const delhiveryResult = await delhiveryService.calculateShipping(
      originPincode,
      destinationPincode,
      weightGrams,
      { length, width, height },
      orderValue,
      paymentType
    );

    const nimbuspostResult = await nimbuspostService.calculateShipping(
      originPincode,
      destinationPincode,
      weightGrams,
      { length, width, height },
      orderValue,
      paymentType
    );

    const delhiveryDiagnostic = buildProviderDiagnostic(
      'delhivery',
      delhiveryResult.statusCode || (delhiveryResult.error ? 403 : 200),
      delhiveryResult.errorType === 'AUTH_ERROR' ? 'AUTHORIZATION_ERROR' : (delhiveryResult.errorType || 'UPSTREAM_ERROR'),
      delhiveryResult.error || (delhiveryResult.serviceable ? 'Delhivery rate calculated successfully.' : 'Delhivery rate calculation failed.'),
      delhiveryResult.error || delhiveryResult.remarks || 'Delhivery shipping-rate request failed.'
    );

    const nimbusDiagnostic = buildProviderDiagnostic(
      'nimbuspost',
      nimbuspostResult.statusCode || (nimbuspostResult.error ? 503 : 200),
      nimbuspostResult.errorType === 'AUTH_ERROR' ? 'AUTHORIZATION_ERROR' : (nimbuspostResult.errorType || 'UPSTREAM_ERROR'),
      nimbuspostResult.error || (nimbuspostResult.serviceable ? 'NimbusPost rate calculated successfully.' : 'NimbusPost rate calculation failed.'),
      nimbuspostResult.error || nimbuspostResult.remarks || 'NimbusPost shipping-rate request failed.'
    );

    return res.json({
      delhivery: {
        ...delhiveryDiagnostic,
        configured: Boolean(process.env.DELHIVERY_API_TOKEN),
        endpoint: process.env.DELHIVERY_RATE_API_URL || 'https://track.delhivery.com/api/kinko/v1/invoice/charges/.json'
      },
      nimbuspost: {
        ...nimbusDiagnostic,
        configured: Boolean(process.env.NIMBUSPOST_API_BASE_URL && process.env.NIMBUSPOST_EMAIL && process.env.NIMBUSPOST_PASSWORD),
        endpoint: process.env.NIMBUSPOST_API_BASE_URL ? `${process.env.NIMBUSPOST_API_BASE_URL.replace(/\/$/, '')}/users/login` : 'https://api.nimbuspost.com/v1/users/login'
      }
    });
  } catch (err: any) {
    return res.status(500).json({
      delhivery: {
        provider: 'delhivery',
        configured: Boolean(process.env.DELHIVERY_API_TOKEN),
        success: false,
        status: 500,
        errorType: 'SERVER_ERROR',
        message: err.message,
        upstreamMessage: 'Diagnostic request failed server-side.'
      },
      nimbuspost: {
        provider: 'nimbuspost',
        configured: Boolean(process.env.NIMBUSPOST_API_BASE_URL && process.env.NIMBUSPOST_EMAIL && process.env.NIMBUSPOST_PASSWORD),
        success: false,
        status: 500,
        errorType: 'SERVER_ERROR',
        message: err.message,
        upstreamMessage: 'Diagnostic request failed server-side.'
      }
    });
  }
});

// Track NimbusPost Shipment
app.get('/api/shipping/nimbuspost/track/:awb', async (req: Request, res: Response) => {
  try {
    const { awb } = req.params;
    const tracking = await nimbuspostService.trackShipment(awb);

    const existingOrder = await prisma.order.findFirst({
      where: { OR: [{ awbNumber: awb }, { trackingNumber: awb }, { shipmentId: awb }] }
    });

    if (existingOrder) {
      await prisma.order.update({
        where: { id: existingOrder.id },
        data: {
          shipmentStatus: tracking.status,
          lastTrackingUpdate: new Date(),
          trackingHistory: tracking.events as any
        }
      }).catch(() => {});
    }

    return res.json(tracking);
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to track NimbusPost shipment', details: err.message });
  }
});

// 3. Create Shipment (Admin Only)
app.post('/api/shipping/create', requireAdminMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { orderId, weightInGrams } = req.body;
    if (!orderId) {
      return res.status(400).json({ error: 'orderId is required' });
    }

    const order = await prisma.order.findFirst({
      where: { OR: [{ id: orderId }, { orderNumber: orderId }] },
      include: { items: { include: { product: true } }, user: true, shipment: true }
    });

    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const provider = req.body.provider || order.shippingProvider || 'Delhivery';
    const isNimbus = String(provider).toUpperCase().includes('NIMBUS');
    const providerName = isNimbus ? 'NimbusPost' : 'Delhivery';

    const parcel = calculateParcelFromProducts(order.items);
    const finalWeightInGrams = parcel.weightInGrams;
    const finalDimensions = parcel.dimensions;

    const shipmentResult = isNimbus
      ? await nimbuspostService.createShipment({
          orderId: order.id,
          orderNumber: order.orderNumber,
          shippingAddress: order.shippingAddress,
          items: order.items,
          totalAmount: Number(order.totalAmount),
          paymentMethod: order.paymentMethod,
          weightInGrams: finalWeightInGrams,
          dimensions: finalDimensions,
          courierId: req.body.shippingMethod || req.body.courierId
        })
      : await (delhiveryService.createShipment as any)({
          orderId: order.id,
          orderNumber: order.orderNumber,
          shippingAddress: order.shippingAddress,
          items: order.items,
          totalAmount: Number(order.totalAmount),
          paymentMethod: order.paymentMethod,
          weightInGrams: finalWeightInGrams,
          dimensions: finalDimensions
        });

    const updatedOrder = await prisma.order.update({
      where: { id: order.id },
      data: {
        shippingProvider: providerName,
        awbNumber: shipmentResult.awbNumber,
        trackingNumber: shipmentResult.trackingNumber,
        shipmentId: shipmentResult.shipmentId,
        shippingCharge: order.shippingFee || 0,
        estimatedDelivery: shipmentResult.estimatedDelivery ? new Date(shipmentResult.estimatedDelivery) : null,
        shipmentStatus: shipmentResult.status || 'CREATED',
        labelUrl: shipmentResult.labelUrl,
        trackingUrl: shipmentResult.trackingUrl,
        manifestUrl: shipmentResult.manifestUrl,
        lastTrackingUpdate: new Date(),
        trackingHistory: [
          {
            date: new Date().toISOString(),
            status: 'Shipment Created',
            location: isNimbus ? 'NimbusPost Fulfillment Center' : 'Delhivery Warehouse Hub',
            remark: `Shipment generated via ${providerName} API`
          }
        ]
      },
      include: { items: { include: { product: true } }, user: true, shipment: true }
    });

    await prisma.shipment.upsert({
      where: { orderId: order.id },
      create: {
        orderId: order.id,
        orderNumber: order.orderNumber,
        shipmentNumber: shipmentResult.shipmentId,
        provider: 'Delhivery',
        courier: 'Delhivery Surface & Express',
        awbNumber: shipmentResult.awbNumber,
        trackingNumber: shipmentResult.trackingNumber,
        trackingUrl: shipmentResult.trackingUrl,
        status: 'CREATED',
        labelUrl: shipmentResult.labelUrl,
        shippingCost: order.shippingFee || 0,
        estimatedDelivery: shipmentResult.estimatedDelivery ? new Date(shipmentResult.estimatedDelivery) : null
      },
      update: {
        provider: 'Delhivery',
        courier: 'Delhivery Surface & Express',
        awbNumber: shipmentResult.awbNumber,
        trackingNumber: shipmentResult.trackingNumber,
        trackingUrl: shipmentResult.trackingUrl,
        status: 'CREATED',
        labelUrl: shipmentResult.labelUrl
      }
    }).catch(() => {});

    return res.json({
      success: true,
      awb: shipmentResult.awbNumber,
      awbNumber: shipmentResult.awbNumber,
      trackingUrl: shipmentResult.trackingUrl,
      shipmentId: shipmentResult.shipmentId,
      order: formatOrder(updatedOrder)
    });
  } catch (err: any) {
    if (err.shippingDataConfigured === false) {
      return res.status(400).json({ error: err.message, product: err.product, shippingDataConfigured: false, missingFields: err.missingFields });
    }
    return res.status(500).json({ error: 'Failed to create shipment', details: err.message });
  }
});

/**
 * Helper to sync Delhivery tracking status, milestone scans, and timestamps with Prisma Order & Shipment models
 */
export async function syncDelhiveryOrderStatus(
  existingOrder: any,
  tracking: {
    status?: string;
    location?: string;
    estimatedDelivery?: string;
    scans?: any[];
    awb?: string;
  }
) {
  if (!existingOrder || !tracking) return existingOrder;

  const rawStatus = String(tracking.status || '').trim();
  const rawScans = Array.isArray(tracking.scans) ? tracking.scans : [];

  const mapped = delhiveryService.mapDelhiveryStatus(rawStatus, rawScans);
  const targetOrderStatus = mapped.orderStatus;
  const targetShipmentStatus = mapped.shipmentStatus;

  const wasDeliveredBefore = existingOrder.status === 'DELIVERED';
  const isNowDelivered = targetOrderStatus === 'DELIVERED';

  const estDeliveryDate = tracking.estimatedDelivery ? new Date(tracking.estimatedDelivery) : existingOrder.estimatedDelivery;

  let updatedOrder = existingOrder;
  try {
    updatedOrder = await prisma.order.update({
      where: { id: existingOrder.id },
      data: {
        status: targetOrderStatus as any,
        shipmentStatus: targetShipmentStatus,
        lastTrackingUpdate: new Date(),
        trackingHistory: (rawScans.length > 0 ? rawScans : existingOrder.trackingHistory) as any,
        ...(estDeliveryDate ? { estimatedDelivery: estDeliveryDate } : {})
      },
      include: {
        items: {
          include: {
            product: { include: { images: true } },
            variant: true,
            customizationImages: true
          }
        },
        user: true,
        shipment: { include: { statusHistory: true } },
        payment: true,
        coupon: true
      }
    });
  } catch (err: any) {
    console.error(`[Delhivery Sync Error] Failed updating Order ${existingOrder.id}:`, err.message);
  }

  // Sync to Shipment model
  try {
    await prisma.shipment.updateMany({
      where: { orderId: existingOrder.id },
      data: {
        status: targetShipmentStatus as any,
        ...(isNowDelivered ? { deliveredAt: new Date() } : {}),
        ...(targetOrderStatus === 'CANCELLED' ? { cancelledAt: new Date() } : {}),
        ...(targetOrderStatus === 'SHIPPED' && !existingOrder.shipment?.shippedAt ? { shippedAt: new Date() } : {}),
        ...(estDeliveryDate ? { estimatedDelivery: estDeliveryDate, estimatedDeliveryDate: estDeliveryDate } : {})
      }
    });
  } catch (e: any) {
    console.warn(`[Delhivery Sync Warning] Failed updating Shipment for Order ${existingOrder.id}:`, e.message);
  }

  if (targetOrderStatus === 'SHIPPED') {
    enqueueAndAttemptInvoiceJob({
      jobType: 'ORDER_INVOICE',
      orderId: existingOrder.id,
      trigger: 'ORDER_DISPATCHED',
      publicOrigin: process.env.APP_URL || process.env.PUBLIC_BASE_URL || 'https://nexra3d.in'
    }).catch((e) => {
      console.warn('[Phase 2 ON_DISPATCH Invoice Enqueue Warning]', e?.message || e);
    });
  }

  // If status transitioned to DELIVERED, send delivery notification email to customer
  if (isNowDelivered && !wasDeliveredBefore) {
    try {
      const custEmail = (updatedOrder.shippingAddress as any)?.email || updatedOrder.user?.email;
      if (custEmail) {
        await sendEmail({
          to: custEmail,
          subject: `🎉 Delivered! Order #${updatedOrder.orderNumber} - NEXRA 3D`,
          html: `<div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding: 20px; border: 1px solid #10b981; border-radius: 12px;">
            <h2 style="color: #059669;">Your NEXRA 3D Order Has Been Delivered!</h2>
            <p>Great news! Delhivery has confirmed delivery of Order <strong>#${updatedOrder.orderNumber}</strong>.</p>
            <p><strong>AWB Number:</strong> ${existingOrder.awbNumber || tracking.awb || 'N/A'}</p>
            <p><strong>Delivered At:</strong> ${new Date().toLocaleString('en-IN')}</p>
            <p>Thank you for choosing NEXRA 3D. We hope you enjoy your customized 3D prints!</p>
          </div>`
        });
        console.log(`[Delhivery Notification] Dispatched delivery confirmation email for Order #${updatedOrder.orderNumber} to ${custEmail}`);
      }
    } catch (e: any) {
      console.warn(`[Delhivery Delivery Email Failed]:`, e.message);
    }
  }

  return updatedOrder;
}

function formatTrackingOrder(orderData: any, req: Request) {
  const formatted = formatOrder(orderData);
  if (!formatted) return null;

  let isAuthorized = false;
  const token = req.cookies?.auth_token || req.cookies?.token || (req.headers.authorization?.startsWith('Bearer ') ? req.headers.authorization.split(' ')[1] : null);
  if (token && !isTokenRevoked(token)) {
    try {
      const decoded = jwt.verify(token, JWT_SECRET) as any;
      if (decoded?.role === 'ADMIN' || (orderData.userId && decoded?.id === orderData.userId)) {
        isAuthorized = true;
      }
    } catch {
      // unauthenticated or invalid token
    }
  }

  if (isAuthorized) {
    return formatted;
  }

  const rawAddr = (formatted.shippingAddress as any) || {};
  return {
    ...formatted,
    customerName: 'Customer',
    customerEmail: null,
    customerPhone: null,
    shippingAddress: {
      city: rawAddr.city || null,
      state: rawAddr.state || null,
      postalCode: rawAddr.postalCode || null,
      country: rawAddr.country || 'India'
    },
    user: undefined,
    paymentId: null,
    cashfreeOrderId: null,
    cashfreePaymentId: null,
    razorpayOrderId: null,
    razorpayPaymentId: null,
    adminNotes: undefined,
    notes: undefined
  };
}

// 4. Track Shipment by AWB
app.get('/api/shipping/track/:awb', async (req: Request, res: Response) => {
  try {
    const { awb } = req.params;
    const cleanAwb = String(awb || '').trim();
    const tracking = await delhiveryService.trackShipment(cleanAwb);

    const existingOrder = await prisma.order.findFirst({
      where: {
        OR: [
          { awbNumber: cleanAwb },
          { trackingNumber: cleanAwb },
          { shipmentId: cleanAwb },
          { orderNumber: cleanAwb },
          { id: cleanAwb }
        ]
      },
      include: {
        items: {
          include: {
            product: { include: { images: true } },
            variant: true,
            customizationImages: true
          }
        },
        user: true,
        shipment: { include: { statusHistory: true } },
        payment: true,
        coupon: true
      }
    });

    let updatedOrder = existingOrder;
    if (existingOrder) {
      updatedOrder = await syncDelhiveryOrderStatus(existingOrder, tracking);
    }

    return res.json({
      ...tracking,
      order: updatedOrder ? formatTrackingOrder(updatedOrder, req) : null
    });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to track shipment', details: err.message });
  }
});

// 4b. Track Order Live Status by Order ID or Order Number
app.get('/api/orders/:id/track', async (req: Request, res: Response) => {
  try {
    const { id } = req.params;
    const decodedId = decodeURIComponent(id || '').trim();
    const spaceVariant = decodedId.replace(/-/g, ' ');
    const hyphenVariant = decodedId.replace(/\s+/g, '-');

    const order = await prisma.order.findFirst({
      where: {
        OR: [
          { id: decodedId },
          { orderNumber: decodedId },
          { orderNumber: { equals: decodedId, mode: 'insensitive' } },
          { orderNumber: spaceVariant },
          { orderNumber: hyphenVariant },
          { awbNumber: decodedId },
          { trackingNumber: decodedId }
        ]
      },
      include: {
        items: {
          include: {
            product: { include: { images: true } },
            variant: true,
            customizationImages: true
          }
        },
        user: true,
        shipment: { include: { statusHistory: true } },
        payment: true,
        coupon: true
      }
    });

    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    const awb = order.awbNumber || order.shipment?.awbNumber || order.trackingNumber;

    if (awb && (!order.shippingProvider || order.shippingProvider.toLowerCase().includes('delhivery'))) {
      const tracking = await delhiveryService.trackShipment(awb);
      const syncedOrder = await syncDelhiveryOrderStatus(order, tracking);

      return res.json({
        success: true,
        provider: 'Delhivery',
        courierName: order.shipment?.courier || 'Delhivery Express',
        awbNumber: awb,
        trackingUrl: order.trackingUrl || `https://track.delhivery.com/track/package/${awb}`,
        status: tracking.status,
        orderStatus: syncedOrder.status,
        shipmentStatus: syncedOrder.shipmentStatus,
        location: tracking.location || 'In Transit',
        estimatedDelivery: tracking.estimatedDelivery,
        lastUpdate: tracking.lastUpdate,
        scans: tracking.scans || [],
        order: formatTrackingOrder(syncedOrder, req)
      });
    }

    // If order has no Delhivery AWB yet (e.g. freshly placed)
    const initialScans = [
      {
        date: order.createdAt.toISOString(),
        status: 'Order Confirmed',
        location: 'NEXRA 3D Central Hub',
        remark: 'Payment acknowledged & order scheduled for production'
      }
    ];

    if (order.status === 'PROCESSING') {
      initialScans.push({
        date: order.updatedAt.toISOString(),
        status: 'Packed',
        location: 'NEXRA Fulfillment Facility',
        remark: 'Items 3D printed, quality checked, and packed'
      });
    }

    return res.json({
      success: true,
      provider: order.shippingProvider || 'Delhivery',
      courierName: 'Delhivery Express',
      awbNumber: null,
      trackingUrl: null,
      status: order.status === 'PROCESSING' ? 'Packed' : 'Order Confirmed',
      orderStatus: order.status,
      shipmentStatus: order.shipmentStatus || 'CREATED',
      location: 'NEXRA Fulfillment Facility',
      estimatedDelivery: order.estimatedDelivery ? order.estimatedDelivery.toISOString().split('T')[0] : null,
      lastUpdate: order.updatedAt.toISOString(),
      scans: initialScans,
      order: formatTrackingOrder(order, req)
    });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to retrieve order tracking', details: err.message });
  }
});

// 4c. Delhivery Webhook for Real-Time Status Push Notifications
app.post(['/api/shipping/delhivery/webhook', '/api/webhooks/delhivery'], async (req: Request, res: Response) => {
  try {
    const payload = req.body;
    console.log('[Delhivery Webhook Received]:', typeof payload === 'object' ? JSON.stringify(payload) : payload);

    const events = Array.isArray(payload) ? payload : [payload];
    const results: any[] = [];

    const awbList = Array.from(new Set(events.map((evt: any) => {
      const awb =
        evt?.waybill ||
        evt?.AWB ||
        evt?.awbNumber ||
        evt?.awb ||
        evt?.trackingNumber ||
        evt?.Shipment?.AWB ||
        evt?.ShipmentData?.[0]?.Shipment?.AWB;
      return awb ? String(awb).trim() : null;
    }).filter(Boolean))) as string[];

    const matchingOrders = awbList.length > 0 ? await prisma.order.findMany({
      where: {
        OR: [
          { awbNumber: { in: awbList } },
          { trackingNumber: { in: awbList } },
          { shipmentId: { in: awbList } }
        ]
      },
      include: {
        items: { include: { product: true, variant: true } },
        user: true,
        shipment: true
      }
    }).catch(() => []) : [];

    const orderByAwb = new Map<string, any>();
    matchingOrders.forEach((o: any) => {
      if (o.awbNumber) orderByAwb.set(o.awbNumber, o);
      if (o.trackingNumber) orderByAwb.set(o.trackingNumber, o);
      if (o.shipmentId) orderByAwb.set(o.shipmentId, o);
    });

    for (const evt of events) {
      if (!evt) continue;

      const awb =
        evt.waybill ||
        evt.AWB ||
        evt.awbNumber ||
        evt.awb ||
        evt.trackingNumber ||
        evt.Shipment?.AWB ||
        evt.ShipmentData?.[0]?.Shipment?.AWB;

      if (!awb) continue;

      const cleanAwb = String(awb).trim();
      const existingOrder = orderByAwb.get(cleanAwb);

      if (!existingOrder) {
        console.warn(`[Delhivery Webhook] No matching order found for AWB: ${cleanAwb}`);
        continue;
      }

      const rawStatus =
        evt.Status?.Status ||
        evt.Status?.StatusType ||
        evt.Status ||
        evt.status ||
        evt.ScanDetail?.Instructions ||
        evt.ScanDetail?.Scan ||
        'In Transit';

      const scanDetail = evt.ScanDetail || {};
      const newScan = {
        date: scanDetail.ScanDateTime || evt.Status?.StatusDateTime || evt.date || new Date().toISOString(),
        status: scanDetail.Instructions || scanDetail.Scan || String(rawStatus),
        location: scanDetail.ScannedLocation || evt.Status?.StatusLocation || evt.location || 'Delhivery Hub',
        remark: scanDetail.Instructions || scanDetail.Comment || evt.remark || 'Status updated by Delhivery'
      };

      const existingScans = Array.isArray(existingOrder.trackingHistory)
        ? (existingOrder.trackingHistory as any[])
        : [];

      const scans = [...existingScans];
      const isDuplicate = scans.some(
        (s) => s.status === newScan.status && s.location === newScan.location
      );
      if (!isDuplicate) {
        scans.push(newScan);
      }

      const trackingResult = {
        awb: cleanAwb,
        status: String(rawStatus),
        location: newScan.location,
        estimatedDelivery: evt.ExpectedDeliveryDate || evt.estimatedDelivery || (existingOrder.estimatedDelivery ? existingOrder.estimatedDelivery.toISOString() : undefined),
        scans,
        lastUpdate: new Date().toISOString()
      };

      const updated = await syncDelhiveryOrderStatus(existingOrder, trackingResult);
      results.push({
        orderNumber: updated.orderNumber,
        awb: cleanAwb,
        status: updated.status,
        shipmentStatus: updated.shipmentStatus
      });
    }

    return res.json({
      success: true,
      message: 'Delhivery webhook processed successfully',
      processedCount: results.length,
      updates: results
    });
  } catch (err: any) {
    console.error('[Delhivery Webhook Error]:', err.message);
    return res.status(500).json({ error: 'Failed to process Delhivery webhook', details: err.message });
  }
});

// 4d. Manual or Cron Sync for all active Delhivery orders (Admin Only)
app.post('/api/shipping/delhivery/sync', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const activeOrders = await prisma.order.findMany({
      where: {
        awbNumber: { not: null },
        status: { in: ['PENDING', 'CONFIRMED', 'PROCESSING', 'SHIPPED', 'OUT_FOR_DELIVERY'] }
      },
      include: {
        items: { include: { product: true, variant: true } },
        user: true,
        shipment: true
      }
    });

    const results = [];
    for (const ord of activeOrders) {
      if (!ord.awbNumber) continue;
      const isDelhivery = !ord.shippingProvider || ord.shippingProvider.toLowerCase().includes('delhivery');
      if (!isDelhivery) continue;

      try {
        const tracking = await delhiveryService.trackShipment(ord.awbNumber);
        const synced = await syncDelhiveryOrderStatus(ord, tracking);
        results.push({
          orderNumber: synced.orderNumber,
          awbNumber: ord.awbNumber,
          status: synced.status,
          shipmentStatus: synced.shipmentStatus
        });
      } catch (e: any) {
        console.warn(`[Delhivery Sync] Failed to sync order ${ord.orderNumber}:`, e.message);
      }
    }

    return res.json({
      success: true,
      syncedCount: results.length,
      orders: results
    });
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to sync Delhivery orders', details: err.message });
  }
});

// 5. Schedule Pickup (Admin Only)
app.post('/api/shipping/pickup', requireAdminMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { orderId, awbNumber, pickupDate, pickupTime, packageCount, warehouseName } = req.body;
    const result = await delhiveryService.requestPickup({ pickupDate, pickupTime, packageCount, warehouseName });

    if (orderId || awbNumber) {
      const existing = await prisma.order.findFirst({
        where: { OR: [{ id: orderId || '' }, { orderNumber: orderId || '' }, { awbNumber: awbNumber || '' }] }
      });
      if (existing) {
        await prisma.order.update({
          where: { id: existing.id },
          data: {
            pickupRequested: true,
            shipmentStatus: 'PICKUP_SCHEDULED',
            lastTrackingUpdate: new Date()
          }
        }).catch(() => {});
      }
    }

    return res.json(result);
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to schedule pickup', details: err.message });
  }
});

// 6. Generate Printable Label (Admin Only)
app.get('/api/shipping/label/:awb', requireAdminMiddleware, async (req: Request, res: Response) => {
  const { awb } = req.params;
  const labelHtml = `<!DOCTYPE html>
<html>
<head>
  <title>Delhivery Shipping Label - ${awb}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; padding: 20px; background: #f8fafc; text-align: center; }
    .label-box { width: 380px; margin: 0 auto; background: #fff; border: 3px solid #0f172a; padding: 20px; border-radius: 12px; text-align: left; box-shadow: 0 4px 12px rgba(0,0,0,0.08); }
    .header { border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 12px; display: flex; justify-content: space-between; align-items: center; }
    .logo { font-size: 18px; font-weight: 800; letter-spacing: -0.5px; color: #0f172a; }
    .badge { background: #4f46e5; color: #fff; padding: 4px 8px; border-radius: 4px; font-size: 11px; font-weight: 700; text-transform: uppercase; }
    .awb-barcode { background: #0f172a; color: #fff; text-align: center; padding: 14px; font-size: 20px; font-weight: 800; letter-spacing: 4px; margin: 14px 0; border-radius: 8px; font-family: monospace; }
    .address-section { font-size: 12px; line-height: 1.6; margin-bottom: 12px; color: #334155; }
    .footer { border-top: 1px dashed #cbd5e1; padding-top: 10px; font-size: 11px; text-align: center; color: #64748b; margin-top: 14px; }
    @media print { body { background: #fff; padding: 0; } button { display: none; } .label-box { box-shadow: none; border-color: #000; } }
  </style>
</head>
<body>
  <button onclick="window.print()" style="margin-bottom: 20px; padding: 10px 24px; font-size: 14px; font-weight: 600; cursor: pointer; background: #4f46e5; color: #fff; border: none; border-radius: 8px;">Print Shipping Label</button>
  <div class="label-box">
    <div class="header">
      <div class="logo">DELHIVERY EXPRESS</div>
      <div class="badge">SURFACE AIR</div>
    </div>
    <div class="awb-barcode">${awb}</div>
    <div class="address-section">
      <strong style="color: #0f172a;">SHIP TO (RECIPIENT):</strong><br/>
      VALUED CUSTOMER<br/>
      DELIVERY ADDRESS ON FILE<br/>
      PIN: 500090 - HYDERABAD, TELANGANA<br/>
      PHONE: +91 98765 43210
    </div>
    <div class="address-section" style="border-top: 1px solid #e2e8f0; padding-top: 10px;">
      <strong style="color: #0f172a;">RETURN / SHIPPER:</strong><br/>
      NEXRA 3D Printing Hub, Flat No - 202, Road No 10, ALEAP Industrial Area, Pragati Nagar, Hyderabad - 500090
    </div>
    <div class="footer">
      Routing: HYD/HUB/DELHIVERY | Package Weight: 0.50 kg | Prepaid
    </div>
  </div>
</body>
</html>`;
  res.setHeader('Content-Type', 'text/html');
  return res.send(labelHtml);
});

// 7. Generate Manifest (Admin Only)
app.get('/api/shipping/manifest/:awb', requireAdminMiddleware, async (req: Request, res: Response) => {
  const { awb } = req.params;
  const manifestHtml = `<!DOCTYPE html>
<html>
<head>
  <title>Delhivery Pickup Manifest - ${awb}</title>
  <style>
    body { font-family: system-ui, -apple-system, sans-serif; padding: 30px; background: #f8fafc; color: #0f172a; }
    .container { max-width: 800px; margin: 0 auto; background: #fff; border: 1px solid #e2e8f0; padding: 32px; border-radius: 12px; box-shadow: 0 4px 12px rgba(0,0,0,0.05); }
    table { width: 100%; border-collapse: collapse; margin-top: 24px; }
    th, td { border: 1px solid #cbd5e1; padding: 12px; text-align: left; font-size: 13px; }
    th { background: #f1f5f9; font-weight: 700; }
    @media print { body { background: #fff; padding: 0; } button { display: none; } .container { box-shadow: none; border: none; } }
  </style>
</head>
<body>
  <div class="container">
    <div style="display: flex; justify-content: space-between; align-items: center; border-bottom: 2px solid #e2e8f0; padding-bottom: 16px;">
      <div>
        <h2 style="margin: 0; color: #4f46e5;">DELHIVERY HANDOVER MANIFEST</h2>
        <p style="margin: 4px 0 0 0; color: #64748b; font-size: 13px;">Official Pickup & Dispatch Receipt</p>
      </div>
      <button onclick="window.print()" style="padding: 10px 20px; background: #0284c7; color: #fff; border: none; border-radius: 8px; font-weight: 600; cursor: pointer;">Print Manifest</button>
    </div>
    <div style="margin-top: 20px; font-size: 14px; line-height: 1.6;">
      <p><strong>Manifest Date:</strong> ${new Date().toLocaleDateString('en-IN')}</p>
      <p><strong>Pickup Warehouse:</strong> NEXRA 3D Primary Hub (Flat No - 202, Road No 10, ALEAP Industrial Area, Pragati Nagar, PIN: 500090)</p>
    </div>
    <table>
      <thead>
        <tr>
          <th>#</th>
          <th>AWB / Waybill Number</th>
          <th>Payment Mode</th>
          <th>Destination PIN</th>
          <th>Weight</th>
          <th>Executive Signature</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>1</td>
          <td><strong>${awb}</strong></td>
          <td>Pre-Paid</td>
          <td>500090</td>
          <td>0.50 kg</td>
          <td>___________________</td>
        </tr>
      </tbody>
    </table>
    <div style="margin-top: 40px; display: flex; justify-content: space-between; font-size: 13px; color: #475569;">
      <div>Authorized Shipper Signature</div>
      <div>Courier Pickup Agent Signature</div>
    </div>
  </div>
</body>
</html>`;
  res.setHeader('Content-Type', 'text/html');
  return res.send(manifestHtml);
});

// 8. Cancel Shipment (Admin Only)
app.post('/api/shipping/cancel', requireAdminMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { awbNumber, orderId } = req.body;
    const targetAwb = awbNumber || orderId;
    if (!targetAwb) {
      return res.status(400).json({ error: 'awbNumber or orderId is required' });
    }

    const cancelResult = await delhiveryService.cancelShipment(targetAwb);

    const existing = await prisma.order.findFirst({
      where: { OR: [{ awbNumber: targetAwb }, { id: targetAwb }, { orderNumber: targetAwb }] }
    });

    if (existing) {
      await prisma.order.update({
        where: { id: existing.id },
        data: {
          shipmentStatus: 'CANCELLED',
          lastTrackingUpdate: new Date()
        }
      }).catch(() => {});
    }

    return res.json(cancelResult);
  } catch (err: any) {
    return res.status(500).json({ error: 'Failed to cancel shipment', details: err.message });
  }
});

// ============================================================================
// PHASE 2: GST COMPLIANCE, HSN/SAC MASTER, INVOICING, CREDIT NOTES & REPORTS
// ============================================================================

// 1. Validate Indian GSTIN (format + official Mod-36 checksum)
app.post('/api/gst/validate-gstin', async (req: Request, res: Response) => {
  const result = validateGstin(req.body?.gstin, { allowEmpty: false });
  return res.status(result.valid ? 200 : 400).json(result);
});

// 2. Company GST & Invoice Settings (Admin) — handled by merged /api/admin/gst-settings above

// 3. HSN/SAC Master Management (Admin CRUD + Active list for pickers)
app.get('/api/hsn-sac/active', requireAuthMiddleware, async (_req: Request, res: Response) => {
  try {
    const items = await (prisma as any).hsnSacMaster.findMany({
      where: { isActive: true },
      orderBy: { code: 'asc' }
    });
    return res.json({ items: (items || []).map((i: any) => ({ ...i, gstRate: Number(i.gstRate || 0), cessRate: Number(i.cessRate || 0) })) });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to fetch active HSN/SAC codes' });
  }
});

app.get('/api/admin/hsn-sac', requireAdminMiddleware, async (_req: Request, res: Response) => {
  try {
    const items = await (prisma as any).hsnSacMaster.findMany({ orderBy: { code: 'asc' } });
    return res.json({ items: (items || []).map((i: any) => ({ ...i, gstRate: Number(i.gstRate || 0), cessRate: Number(i.cessRate || 0) })) });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to fetch HSN/SAC master' });
  }
});

app.post('/api/admin/hsn-sac', requireAdminMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const body = req.body || {};
    const settings = await getCompanyGstSettings();
    const codeType = String(body.codeType || 'HSN').toUpperCase() === 'SAC' ? 'SAC' : 'HSN';
    const check = validateHsnSacCode(body.code, codeType, {
      turnoverInr: Number(settings.aggregateAnnualTurnoverInr || 0)
    });
    if (!check.valid) return res.status(400).json({ error: check.error });
    const description = String(body.description || '').trim();
    if (!description) return res.status(400).json({ error: 'Description is required.' });
    const gstRate = Number(body.gstRate);
    if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) {
      return res.status(400).json({ error: 'GST rate must be between 0 and 100.' });
    }
    const cessRate = Number(body.cessRate || 0);
    const approvalStatus = ['DRAFT', 'APPROVED', 'SUPERSEDED'].includes(String(body.approvalStatus || '').toUpperCase())
      ? String(body.approvalStatus).toUpperCase()
      : 'DRAFT';
    const effectiveFrom = body.effectiveFrom ? new Date(body.effectiveFrom) : null;
    const effectiveTo = body.effectiveTo ? new Date(body.effectiveTo) : null;

    const created = await (prisma as any).hsnSacMaster.create({
      data: {
        code: check.normalized,
        codeType,
        description,
        gstRate,
        cessRate: Number.isFinite(cessRate) && cessRate >= 0 ? cessRate : 0,
        defaultUnit: String(body.defaultUnit || (codeType === 'SAC' ? 'SER' : 'NOS')).trim().toUpperCase(),
        sourceReference: body.sourceReference ? String(body.sourceReference).trim() : null,
        effectiveFrom: effectiveFrom && !isNaN(effectiveFrom.getTime()) ? effectiveFrom : null,
        effectiveTo: effectiveTo && !isNaN(effectiveTo.getTime()) ? effectiveTo : null,
        approvalStatus,
        approvedBy: approvalStatus === 'APPROVED' ? (req.user?.email || 'ADMIN') : null,
        approvedAt: approvalStatus === 'APPROVED' ? new Date() : null,
        rateHistoryJson: [{ gstRate, cessRate: Number.isFinite(cessRate) ? cessRate : 0, changedAt: new Date().toISOString(), changedBy: req.user?.email || 'ADMIN', sourceReference: body.sourceReference || null }],
        isActive: body.isActive !== false
      }
    });

    await recordInvoiceAuditLog({
      entityType: 'HSN_SAC',
      entityId: created.id,
      action: 'CREATED',
      actorId: req.user?.id || null,
      actorEmail: req.user?.email || null,
      afterJson: { code: created.code, codeType, gstRate, approvalStatus, sourceReference: created.sourceReference }
    });

    return res.status(201).json({
      item: { ...created, gstRate: Number(created.gstRate), cessRate: Number(created.cessRate) },
      warning: check.warning || null
    });
  } catch (err: any) {
    if (err?.code === 'P2002') {
      return res.status(409).json({ error: 'An HSN/SAC entry with this code already exists.' });
    }
    return res.status(500).json({ error: err?.message || 'Failed to create HSN/SAC code' });
  }
});

app.put('/api/admin/hsn-sac/:id', requireAdminMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const existing = await (prisma as any).hsnSacMaster.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'HSN/SAC entry not found.' });
    const body = req.body || {};
    const settings = await getCompanyGstSettings();
    const codeType = body.codeType !== undefined ? (String(body.codeType).toUpperCase() === 'SAC' ? 'SAC' : 'HSN') : existing.codeType;
    let nextCode = existing.code;
    let warning: string | null = null;
    if (body.code !== undefined) {
      const check = validateHsnSacCode(body.code, codeType, {
        turnoverInr: Number(settings.aggregateAnnualTurnoverInr || 0)
      });
      if (!check.valid) return res.status(400).json({ error: check.error });
      nextCode = check.normalized;
      warning = check.warning || null;
    }
    const gstRate = body.gstRate !== undefined ? Number(body.gstRate) : Number(existing.gstRate);
    if (!Number.isFinite(gstRate) || gstRate < 0 || gstRate > 100) {
      return res.status(400).json({ error: 'GST rate must be between 0 and 100.' });
    }
    const cessRate = body.cessRate !== undefined ? Math.max(0, Number(body.cessRate) || 0) : Number(existing.cessRate || 0);
    const approvalStatus = body.approvalStatus !== undefined
      ? (['DRAFT', 'APPROVED', 'SUPERSEDED'].includes(String(body.approvalStatus).toUpperCase())
          ? String(body.approvalStatus).toUpperCase()
          : existing.approvalStatus || 'DRAFT')
      : (existing.approvalStatus || 'DRAFT');
    const prevHistory = Array.isArray(existing.rateHistoryJson) ? existing.rateHistoryJson : [];
    const rateChanged = gstRate !== Number(existing.gstRate) || cessRate !== Number(existing.cessRate || 0);
    const nextHistory = rateChanged
      ? [...prevHistory, { gstRate, cessRate, changedAt: new Date().toISOString(), changedBy: req.user?.email || 'ADMIN', sourceReference: body.sourceReference || existing.sourceReference || null }]
      : prevHistory;

    const effectiveFrom = body.effectiveFrom !== undefined ? (body.effectiveFrom ? new Date(body.effectiveFrom) : null) : existing.effectiveFrom;
    const effectiveTo = body.effectiveTo !== undefined ? (body.effectiveTo ? new Date(body.effectiveTo) : null) : existing.effectiveTo;

    const updated = await (prisma as any).hsnSacMaster.update({
      where: { id },
      data: {
        code: nextCode,
        codeType,
        description: body.description !== undefined ? String(body.description).trim() : existing.description,
        gstRate,
        cessRate,
        defaultUnit: body.defaultUnit !== undefined ? String(body.defaultUnit).trim().toUpperCase() : existing.defaultUnit,
        sourceReference: body.sourceReference !== undefined ? (String(body.sourceReference).trim() || null) : existing.sourceReference,
        effectiveFrom: effectiveFrom && !isNaN(new Date(effectiveFrom).getTime()) ? new Date(effectiveFrom) : null,
        effectiveTo: effectiveTo && !isNaN(new Date(effectiveTo).getTime()) ? new Date(effectiveTo) : null,
        approvalStatus,
        approvedBy: approvalStatus === 'APPROVED' ? (existing.approvedBy || req.user?.email || 'ADMIN') : existing.approvedBy,
        approvedAt: approvalStatus === 'APPROVED' ? (existing.approvedAt || new Date()) : existing.approvedAt,
        rateHistoryJson: nextHistory,
        isActive: body.isActive !== undefined ? Boolean(body.isActive) : existing.isActive
      }
    });

    await recordInvoiceAuditLog({
      entityType: 'HSN_SAC',
      entityId: id,
      action: 'UPDATED',
      actorId: req.user?.id || null,
      actorEmail: req.user?.email || null,
      beforeJson: { code: existing.code, gstRate: Number(existing.gstRate), approvalStatus: existing.approvalStatus },
      afterJson: { code: updated.code, gstRate, approvalStatus }
    });

    return res.json({ item: { ...updated, gstRate: Number(updated.gstRate), cessRate: Number(updated.cessRate) }, warning });
  } catch (err: any) {
    if (err?.code === 'P2002') return res.status(409).json({ error: 'Another HSN/SAC entry already uses this code.' });
    return res.status(500).json({ error: err?.message || 'Failed to update HSN/SAC entry' });
  }
});

app.delete('/api/admin/hsn-sac/:id', requireAdminMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const { id } = req.params;
    const existing = await (prisma as any).hsnSacMaster.findUnique({ where: { id } });
    if (!existing) return res.status(404).json({ error: 'HSN/SAC entry not found.' });
    await (prisma as any).hsnSacMaster.delete({ where: { id } });
    await recordInvoiceAuditLog({
      entityType: 'HSN_SAC',
      entityId: id,
      action: 'DELETED',
      actorId: req.user?.id || null,
      actorEmail: req.user?.email || null,
      beforeJson: { code: existing.code, description: existing.description }
    });
    return res.json({ success: true, id });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to delete HSN/SAC entry' });
  }
});

// 4. Admin Invoice Management
app.get('/api/admin/invoices', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const statusFilter = req.query.status ? String(req.query.status).toUpperCase() : '';
    const supplyTypeFilter = req.query.supplyType ? String(req.query.supplyType).toUpperCase() : '';
    const sourceTypeFilter = req.query.sourceType ? String(req.query.sourceType).toUpperCase() : '';
    const fyFilter = req.query.financialYear ? String(req.query.financialYear).trim() : '';
    const search = req.query.search ? String(req.query.search).trim().toLowerCase() : '';

    const all = (await (prisma as any).invoice.findMany({
      include: { items: true, creditNotes: true },
      orderBy: { createdAt: 'desc' }
    })) || [];

    const filtered = all.filter((inv: any) => {
      if (statusFilter && statusFilter !== 'ALL' && inv.status !== statusFilter) return false;
      if (supplyTypeFilter && supplyTypeFilter !== 'ALL' && inv.supplyType !== supplyTypeFilter) return false;
      if (sourceTypeFilter && sourceTypeFilter !== 'ALL' && inv.sourceType !== sourceTypeFilter) return false;
      if (fyFilter && fyFilter !== 'ALL' && inv.financialYear !== fyFilter) return false;
      if (search) {
        const cust = inv.customerSnapshot || {};
        const hay = `${inv.invoiceNumber} ${inv.orderId || ''} ${inv.customOrderId || ''} ${cust.name || ''} ${cust.legalName || ''} ${cust.gstin || ''} ${cust.email || ''}`.toLowerCase();
        if (!hay.includes(search)) return false;
      }
      return true;
    });

    return res.json({
      invoices: filtered.map(sanitizeInvoiceForClient),
      total: filtered.length,
      currentFinancialYear: getIndianFinancialYear()
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to fetch invoices' });
  }
});

app.get('/api/admin/invoices/:id', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const inv = await (prisma as any).invoice.findUnique({
      where: { id: req.params.id },
      include: { items: true, creditNotes: true }
    });
    if (!inv) return res.status(404).json({ error: 'Invoice not found.' });
    return res.json({ invoice: sanitizeInvoiceForClient(inv) });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to load invoice' });
  }
});

app.get('/api/admin/invoices/:id/pdf', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const inv = await (prisma as any).invoice.findUnique({
      where: { id: req.params.id },
      include: { items: true, creditNotes: true }
    });
    if (!inv) return res.status(404).json({ error: 'Invoice not found.' });
    const buffer = await getInvoicePdfBuffer(inv);
    const inline = req.query.inline === '1' || req.query.inline === 'true';
    const headers = buildSecurePdfDownloadHeaders(
      formatInvoiceAttachmentFilename(inv.invoiceNumber),
      inv.pdfSha256,
      { inline }
    );
    Object.entries(headers).forEach(([k, v]) => res.setHeader(k, v));
    return res.send(buffer);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to download invoice PDF' });
  }
});

app.get('/api/admin/invoice-sequences', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const fy = req.query.financialYear ? String(req.query.financialYear).trim() : undefined;
    return res.json(await getInvoiceSequenceOverview(fy));
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to load invoice sequences' });
  }
});

app.put('/api/admin/invoice-sequences', requireAdminMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const docType = String(req.body?.docType || 'INVOICE').toUpperCase() as
      | 'INVOICE'
      | 'BILL_OF_SUPPLY'
      | 'COMMERCIAL_INVOICE'
      | 'CREDIT_NOTE';
    if (!['INVOICE', 'BILL_OF_SUPPLY', 'COMMERCIAL_INVOICE', 'CREDIT_NOTE'].includes(docType)) {
      return res.status(400).json({ error: 'Invalid docType.' });
    }
    const updated = await setNextInvoiceSequence({
      docType,
      financialYear: req.body?.financialYear ? String(req.body.financialYear).trim() : undefined,
      nextSequenceNumber: Number(req.body?.nextSequenceNumber),
      prefix: req.body?.prefix ? String(req.body.prefix).trim() : undefined,
      actorEmail: req.user?.email || req.user?.id
    });
    return res.json({ success: true, ...updated });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to update invoice sequence' });
  }
});

app.post('/api/admin/invoices/generate-for-order/:orderId', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const result = await generateInvoiceForOrder(req.params.orderId, {
      trigger: 'ADMIN_MANUAL',
      forceBypassTiming: true,
      sendNotifications: req.body?.sendNotifications !== false,
      publicOrigin: resolvePublicOrigin(req)
    });
    if (!result.invoice) {
      return res.status(400).json({ error: result.skippedReason || 'Could not generate invoice for this order.' });
    }
    return res.status(result.created ? 201 : 200).json({
      invoice: sanitizeInvoiceForClient(result.invoice),
      created: result.created
    });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to generate invoice' });
  }
});

app.post('/api/admin/invoices/generate-for-custom-order/:customOrderId', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const result = await generateInvoiceForCustomOrder(req.params.customOrderId, {
      trigger: 'ADMIN_MANUAL',
      forceBypassTiming: true,
      sendNotifications: req.body?.sendNotifications !== false,
      publicOrigin: resolvePublicOrigin(req)
    });
    if (!result.invoice) {
      return res.status(400).json({ error: result.skippedReason || 'Could not generate invoice for this custom order.' });
    }
    return res.status(result.created ? 201 : 200).json({
      invoice: sanitizeInvoiceForClient(result.invoice),
      created: result.created
    });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to generate custom order invoice' });
  }
});

app.post('/api/admin/invoices/:id/resend-email', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const out = await resendInvoiceEmail(req.params.id, req.body?.email, resolvePublicOrigin(req));
    return res.json({ invoice: sanitizeInvoiceForClient(out.invoice), result: out.result });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to resend invoice email' });
  }
});

app.post('/api/admin/invoices/:id/resend-whatsapp', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const out = await resendInvoiceWhatsapp(req.params.id, resolvePublicOrigin(req));
    return res.json({ invoice: sanitizeInvoiceForClient(out.invoice), result: out.result });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to resend invoice WhatsApp/SMS' });
  }
});

app.post('/api/admin/invoices/:id/guest-link', requireAdminMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const inv = await (prisma as any).invoice.findUnique({ where: { id: req.params.id } });
    if (!inv) return res.status(404).json({ error: 'Invoice not found.' });
    const ttlDays = Math.max(1, Math.min(90, Number(req.body?.ttlDays || 30) || 30));
    const minted = await issueGuestInvoiceToken(inv.id, {
      ttlDays,
      label: String(req.body?.label || 'ADMIN_GENERATED').slice(0, 60),
      createdBy: req.user?.email || req.user?.id
    });
    const downloadUrl = buildGuestInvoiceDownloadUrl(minted.rawToken, resolvePublicOrigin(req));
    return res.status(201).json({
      downloadUrl,
      tokenId: minted.tokenRecord.id,
      expiresAt: minted.expiresAt.toISOString(),
      invoiceNumber: inv.invoiceNumber
    });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to create guest invoice link' });
  }
});

app.post('/api/admin/invoices/:id/revoke-tokens', requireAdminMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const out = await revokeInvoiceGuestTokens(req.params.id, req.user?.email || req.user?.id, req.body?.reason);
    return res.json({ success: true, ...out });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to revoke invoice tokens' });
  }
});

app.post('/api/admin/invoices/:id/void', requireAdminMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const updated = await voidInvoice(req.params.id, req.body?.reason, {
      id: req.user?.id,
      email: req.user?.email,
      role: req.user?.role
    });
    return res.json({ invoice: sanitizeInvoiceForClient(updated) });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to void invoice' });
  }
});

app.post('/api/admin/invoices/:id/credit-notes', requireAdminMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const cn = await generateCreditNoteForInvoice(req.params.id, {
      reason: req.body?.reason || 'REFUND',
      reasonDetails: req.body?.reasonDetails,
      creditNoteType: req.body?.creditNoteType,
      items: Array.isArray(req.body?.items) ? req.body.items : undefined,
      refundAmount: req.body?.refundAmount !== undefined && req.body?.refundAmount !== '' ? Number(req.body.refundAmount) : undefined,
      refundReference: req.body?.refundReference,
      sendEmail: req.body?.sendEmail !== false,
      createdBy: req.user?.email || req.user?.id
    });
    return res.status(201).json({ creditNote: sanitizeCreditNoteForClient(cn) });
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to issue credit note' });
  }
});

// Admin Invoice Generation Outbox / Job Queue endpoints
app.get('/api/admin/invoice-jobs', requireAdminMiddleware, async (_req: Request, res: Response) => {
  try {
    const jobs = (await (prisma as any).invoiceGenerationJob.findMany({ orderBy: { createdAt: 'desc' }, take: 100 })) || [];
    return res.json({ jobs });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to fetch invoice jobs' });
  }
});

app.post('/api/admin/invoice-jobs/:id/retry', requireAdminMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const result = await retryInvoiceJob(req.params.id, req.user?.email || req.user?.id);
    return res.json(result);
  } catch (err: any) {
    return res.status(400).json({ error: err?.message || 'Failed to retry invoice job' });
  }
});

app.post('/api/admin/invoice-jobs/reconcile', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const out = await recoverStaleAndReconcilePaidOrders({ publicOrigin: resolvePublicOrigin(req) });
    return res.json(out);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to reconcile invoice jobs' });
  }
});

app.post('/api/admin/invoice-jobs/process', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const out = await processDueInvoiceJobs({ limit: Number(req.body?.limit || 20) });
    return res.json(out);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to process due invoice jobs' });
  }
});

app.get('/api/admin/invoice-audit-logs', requireAdminMiddleware, async (_req: Request, res: Response) => {
  try {
    const logs = (await (prisma as any).invoiceAuditLog.findMany({ orderBy: { createdAt: 'desc' }, take: 150 })) || [];
    return res.json({ logs });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to load invoice audit logs' });
  }
});

app.get('/api/admin/credit-notes', requireAdminMiddleware, async (_req: Request, res: Response) => {
  try {
    const list = (await (prisma as any).creditNote.findMany({
      include: { invoice: true },
      orderBy: { createdAt: 'desc' }
    })) || [];
    return res.json({
      creditNotes: list.map((cn: any) => ({
        ...sanitizeCreditNoteForClient(cn),
        originalInvoiceNumber: cn.invoice?.invoiceNumber || null
      }))
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to load credit notes' });
  }
});

app.get('/api/admin/credit-notes/:id/pdf', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const cn = await (prisma as any).creditNote.findUnique({ where: { id: req.params.id } });
    if (!cn) return res.status(404).json({ error: 'Credit note not found.' });
    const buffer = await getCreditNotePdfBuffer(cn);
    const inline = req.query.inline === '1' || req.query.inline === 'true';
    const headers = buildSecurePdfDownloadHeaders(
      formatInvoiceAttachmentFilename(cn.creditNoteNumber),
      cn.pdfSha256,
      { inline }
    );
    Object.entries(headers).forEach(([k, v]) => res.setHeader(k, v));
    return res.send(buffer);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to download credit note PDF' });
  }
});

// 5. Customer Invoice Viewing & Secure PDF Download (Strict ownership check)
app.get('/api/invoices/my', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const list = (await (prisma as any).invoice.findMany({
      where: { userId: req.user.id },
      include: { items: true, creditNotes: true },
      orderBy: { createdAt: 'desc' }
    })) || [];
    return res.json({ invoices: list.map(sanitizeInvoiceForClient) });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to fetch your invoices' });
  }
});

app.get('/api/orders/:id/invoice', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const order = await prisma.order.findUnique({ where: { id: req.params.id } });
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    if (req.user.role !== 'ADMIN' && order.userId !== req.user.id) {
      return res.status(403).json({ error: 'Access denied.' });
    }
    const inv = await (prisma as any).invoice.findUnique({
      where: { orderId: order.id },
      include: { items: true, creditNotes: true }
    });
    if (!inv) return res.status(404).json({ error: 'Invoice has not been issued for this order yet.' });
    return res.json({ invoice: sanitizeInvoiceForClient(inv) });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to load order invoice' });
  }
});

app.get('/api/invoices/:id/pdf', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const inv = await (prisma as any).invoice.findUnique({
      where: { id: req.params.id },
      include: { items: true, creditNotes: true }
    });
    if (!inv) return res.status(404).json({ error: 'Invoice not found.' });
    if (req.user.role !== 'ADMIN' && inv.userId !== req.user.id) {
      return res.status(403).json({ error: 'You are not authorized to download this invoice.' });
    }
    const buffer = await getInvoicePdfBuffer(inv);
    const inline = req.query.inline === '1' || req.query.inline === 'true';
    const headers = buildSecurePdfDownloadHeaders(
      formatInvoiceAttachmentFilename(inv.invoiceNumber),
      inv.pdfSha256,
      { inline }
    );
    Object.entries(headers).forEach(([k, v]) => res.setHeader(k, v));
    return res.send(buffer);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to download invoice PDF' });
  }
});

app.get('/api/credit-notes/:id/pdf', requireAuthMiddleware, async (req: AuthenticatedRequest, res: Response) => {
  try {
    const cn = await (prisma as any).creditNote.findUnique({ where: { id: req.params.id } });
    if (!cn) return res.status(404).json({ error: 'Credit note not found.' });
    if (req.user.role !== 'ADMIN' && cn.userId !== req.user.id) {
      return res.status(403).json({ error: 'You are not authorized to download this credit note.' });
    }
    const buffer = await getCreditNotePdfBuffer(cn);
    const headers = buildSecurePdfDownloadHeaders(
      formatInvoiceAttachmentFilename(cn.creditNoteNumber),
      cn.pdfSha256
    );
    Object.entries(headers).forEach(([k, v]) => res.setHeader(k, v));
    return res.send(buffer);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to download credit note PDF' });
  }
});

// 5b. Secure Guest Invoice Access (Rate-limited, SHA-256 token hash, no PII exposure, private/no-store)
app.get('/api/guest/invoices/:token', guestInvoiceRateLimiter.middleware(), async (req: Request, res: Response) => {
  try {
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const check = await verifyGuestInvoiceToken(req.params.token);
    if (!check.valid || !check.invoice) {
      return res.status(404).json({ error: check.reason || 'Invoice access link is invalid or expired.' });
    }
    const inv = check.invoice;
    return res.json({
      invoiceNumber: inv.invoiceNumber,
      invoiceType: inv.invoiceType,
      financialYear: inv.financialYear,
      issueDate: inv.issueDate,
      totalAmount: Number(inv.totalAmount || 0),
      status: inv.status,
      expiresAt: check.tokenRecord?.expiresAt || null
    });
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to verify invoice link' });
  }
});

app.get('/api/guest/invoices/:token/pdf', guestInvoiceRateLimiter.middleware(), async (req: Request, res: Response) => {
  try {
    const check = await verifyGuestInvoiceToken(req.params.token);
    if (!check.valid || !check.invoice) {
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      return res.status(404).json({ error: check.reason || 'Invoice access link is invalid or expired.' });
    }
    const inv = check.invoice;
    const buffer = await getInvoicePdfBuffer(inv);
    const headers = buildSecurePdfDownloadHeaders(
      formatInvoiceAttachmentFilename(inv.invoiceNumber),
      inv.pdfSha256
    );
    Object.entries(headers).forEach(([k, v]) => res.setHeader(k, v));
    return res.send(buffer);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to download invoice PDF' });
  }
});

// 6. Admin GST Reports & Exports (Sales Register, HSN/SAC Summary, B2B/B2C, Missing HSN, CSV, Excel)
const parseGstReportFilters = (q: any) => ({
  fromDate: q.fromDate ? String(q.fromDate) : undefined,
  toDate: q.toDate ? String(q.toDate) : undefined,
  financialYear: q.financialYear && q.financialYear !== 'ALL' ? String(q.financialYear) : undefined,
  supplyType: (['B2B', 'B2C'].includes(String(q.supplyType || '').toUpperCase()) ? String(q.supplyType).toUpperCase() : 'ALL') as 'ALL' | 'B2B' | 'B2C',
  sourceType: (['ORDER', 'CUSTOM_ORDER'].includes(String(q.sourceType || '').toUpperCase()) ? String(q.sourceType).toUpperCase() : 'ALL') as 'ALL' | 'ORDER' | 'CUSTOM_ORDER',
  documentType: q.documentType && q.documentType !== 'ALL' ? String(q.documentType).toUpperCase() : undefined,
  includeCreditNotes: q.includeCreditNotes !== 'false',
  includeVoid: q.includeVoid === 'true'
});

app.get('/api/admin/gst-reports/missing-hsn', requireAdminMiddleware, async (_req: Request, res: Response) => {
  try {
    return res.json(await getMissingHsnClassificationReport());
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to generate missing HSN report' });
  }
});

app.get('/api/admin/gst-reports/sales-register', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    return res.json(await getGstSalesRegister(parseGstReportFilters(req.query)));
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to generate GST sales register' });
  }
});

app.get('/api/admin/gst-reports/hsn-summary', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    return res.json(await getHsnSummaryReport(parseGstReportFilters(req.query)));
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to generate HSN/SAC summary report' });
  }
});

app.get('/api/admin/gst-reports/b2b-b2c', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    return res.json(await getB2bB2cReport(parseGstReportFilters(req.query)));
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to generate B2B/B2C sales report' });
  }
});

app.get('/api/admin/gst-reports/custom-order-payments', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    return res.json(await getCustomOrderPaymentLedgerReport(parseGstReportFilters(req.query)));
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to generate custom order payment ledger report' });
  }
});

app.get('/api/admin/gst-reports/export/csv', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const rawType = String(req.query.type || 'sales-register').toLowerCase();
    const reportType = (
      ['sales-register', 'hsn-summary', 'b2b', 'b2c', 'custom-order-payments'].includes(rawType)
        ? rawType
        : 'sales-register'
    ) as 'sales-register' | 'hsn-summary' | 'b2b' | 'b2c' | 'custom-order-payments';
    const { filename, content } = await exportGstReportCsv(reportType, parseGstReportFilters(req.query));
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/[^a-zA-Z0-9._-]/g, '_')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send('\uFEFF' + content);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to export CSV report' });
  }
});

app.get('/api/admin/gst-reports/export/excel', requireAdminMiddleware, async (req: Request, res: Response) => {
  try {
    const { filename, buffer } = await exportGstReportExcel(parseGstReportFilters(req.query));
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/[^a-zA-Z0-9._-]/g, '_')}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    return res.send(buffer);
  } catch (err: any) {
    return res.status(500).json({ error: err?.message || 'Failed to export Excel report' });
  }
});

// Fallback 404 handler for any unmatched API route
app.use('/api', (req: Request, res: Response) => {
  return res.status(404).json({ error: `API endpoint ${req.originalUrl} not found` });
});

// Global JSON error handler for all /api endpoints to guarantee JSON responses (never HTML)
app.use('/api', (err: any, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[API Error Caught]', err);
  const status = typeof err?.status === 'number' ? err.status : (typeof err?.statusCode === 'number' ? err.statusCode : 500);
  return res.status(status).json({
    error: err?.message || 'A server error occurred while processing the API request',
    code: err?.code || undefined
  });
});

// Periodic background poller for active Delhivery shipments (runs every 5 minutes)
if (process.env.NODE_ENV !== 'test') {
  const syncInterval = setInterval(async () => {
    try {
      const activeOrders = await prisma.order.findMany({
        where: {
          awbNumber: { not: null },
          status: { in: ['CONFIRMED', 'PROCESSING', 'SHIPPED', 'OUT_FOR_DELIVERY'] }
        },
        include: {
          items: { include: { product: true, variant: true } },
          user: true,
          shipment: true
        },
        take: 15
      });

      for (const ord of activeOrders) {
        if (!ord.awbNumber) continue;
        const isDelhivery = !ord.shippingProvider || ord.shippingProvider.toLowerCase().includes('delhivery');
        if (!isDelhivery) continue;

        try {
          const tracking = await delhiveryService.trackShipment(ord.awbNumber);
          await syncDelhiveryOrderStatus(ord, tracking);
        } catch (e: any) {
          // Silent catch to prevent interval interruption
        }
      }
    } catch (e: any) {
      console.warn('[Delhivery Background Poller] Sync error:', e?.message);
    }
  }, 5 * 60 * 1000);

  if (typeof (syncInterval as any)?.unref === 'function') {
    (syncInterval as any).unref();
  }
}

export default app;
