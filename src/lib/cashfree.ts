import crypto from 'crypto';
import QRCode from 'qrcode';

export type CashfreeEnvironment = 'PRODUCTION' | 'SANDBOX';

import { checkoutAccess } from './customPayAccess.js';

export interface CashfreeConfig {
  appId: string;
  secretKey: string;
  webhookSecret: string;
  environment: CashfreeEnvironment;
  baseUrl: string;
  apiVersion: string;
  isConfigured: boolean;
}

export function getCashfreeConfig(): CashfreeConfig {
  const appId = (process.env.CASHFREE_APP_ID || process.env.CASHFREE_CLIENT_ID || '').trim();
  const secretKey = (process.env.CASHFREE_SECRET_KEY || process.env.CASHFREE_CLIENT_SECRET || '').trim();
  const webhookSecret = (
    process.env.CASHFREE_WEBHOOK_SECRET ||
    secretKey ||
    (process.env.NODE_ENV !== 'production' ? 'dev_cashfree_webhook_secret_key_32_chars' : '')
  ).trim();

  const explicitEnv = (process.env.CASHFREE_ENV || process.env.CASHFREE_ENVIRONMENT || process.env.VITE_CASHFREE_ENV || '')
    .trim()
    .toUpperCase();

  let environment: CashfreeEnvironment = 'SANDBOX';
  if (explicitEnv === 'PRODUCTION' || explicitEnv === 'PROD') {
    environment = 'PRODUCTION';
  } else if (explicitEnv === 'SANDBOX' || explicitEnv === 'TEST') {
    environment = 'SANDBOX';
  } else if (appId.toUpperCase().startsWith('TEST')) {
    environment = 'SANDBOX';
  } else if (process.env.NODE_ENV === 'production' && appId) {
    environment = 'PRODUCTION';
  }

  if (process.env.NEXRA_LOCAL_STAGE === '1') {
    if (environment !== 'SANDBOX' || explicitEnv !== 'SANDBOX' || process.env.VITE_CASHFREE_ENV !== 'sandbox' ||
        ((appId || secretKey) && (!/^TEST[A-Za-z0-9_-]+$/.test(appId) ||
          !/^(cfsk_ma_test_|TEST)[A-Za-z0-9_-]+$/.test(secretKey) || webhookSecret !== secretKey))) {
      throw new Error('Staging requires explicitly marked Cashfree sandbox credentials.');
    }
  }
  const baseUrl = environment === 'PRODUCTION' ? 'https://api.cashfree.com/pg' : 'https://sandbox.cashfree.com/pg';
  const isConfigured = Boolean(
    appId &&
      secretKey &&
      !appId.toLowerCase().includes('sample') &&
      !secretKey.toLowerCase().includes('sample')
  );

  return {
    appId,
    secretKey,
    webhookSecret,
    environment,
    baseUrl,
    apiVersion: '2023-08-01',
    isConfigured
  };
}

export function getCashfreeHeaders(cfg: CashfreeConfig): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    'x-api-version': cfg.apiVersion,
    'x-client-id': cfg.appId,
    'x-client-secret': cfg.secretKey
  };
}

function sanitizeCashfreeId(raw: string, prefix = 'cf'): string {
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 28);
  const suffix = Date.now().toString(36);
  return `${prefix}_${cleaned}_${suffix}`.slice(0, 48);
}

function sanitizeCustomerPhone(phone?: string | null): string {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length >= 10) {
    return digits.slice(-10);
  }
  return '9999999999';
}

function isValidEmail(email?: string | null): boolean {
  if (!email) return false;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email).trim());
}

function formatCashfreeIsoTimestamp(date: Date): string {
  // Cashfree v2023-08-01 ISO-8601 format without milliseconds
  return date.toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function isSafeCallbackUrl(url: string | undefined, env: CashfreeEnvironment): boolean {
  if (!url) return false;
  if (env === 'PRODUCTION') {
    return /^https:\/\//i.test(url);
  }
  return /^https?:\/\//i.test(url);
}

function normalizeQrDataUrl(val?: string | null): string {
  const trimmed = String(val || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('data:image/') || /^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return `data:image/png;base64,${trimmed}`;
}

export interface CreateCashfreeOrderResult {
  orderId: string;
  cfOrderId: string;
  paymentSessionId: string;
  orderStatus: string;
  amount: number;
  currency: string;
  environment: CashfreeEnvironment;
  isSimulated: boolean;
}

export async function createCashfreeOrder(params: {
  merchantReference?: string;
  dbOrderId?: string;
  orderNumber?: string;
  amount: number;
  currency?: string;
  customerId?: string;
  customerName?: string;
  customerEmail?: string;
  customerPhone?: string;
  returnUrl?: string;
  notifyUrl?: string;
  note?: string;
  expiryTime?: Date;
  orderTags?: Record<string, string>;
}): Promise<CreateCashfreeOrderResult> {
  const cfg = getCashfreeConfig();
  const amountNum = Number(Number(params.amount || 0).toFixed(2));
  const currency = params.currency || 'INR';
  const cfMerchantOrderId = params.merchantReference || sanitizeCashfreeId(params.orderNumber || params.dbOrderId || 'order', 'cf');

  if (!cfg.isConfigured) {
    return {
      orderId: cfMerchantOrderId,
      cfOrderId: `cf_sim_${Date.now()}`,
      paymentSessionId: `session_sim_${Date.now()}_${Math.random().toString(36).substring(2, 8)}`,
      orderStatus: 'ACTIVE',
      amount: amountNum,
      currency,
      environment: cfg.environment,
      isSimulated: true
    };
  }

  const orderMeta: Record<string, string> = {};
  if (isSafeCallbackUrl(params.returnUrl, cfg.environment)) {
    orderMeta.return_url = params.returnUrl!;
  }
  if (isSafeCallbackUrl(params.notifyUrl, cfg.environment)) {
    orderMeta.notify_url = params.notifyUrl!;
  }

  let orderExpiryIso: string | undefined;
  if (params.expiryTime instanceof Date && !isNaN(params.expiryTime.getTime())) {
    const now = Date.now();
    const minMs = now + 16 * 60 * 1000;
    const maxMs = now + 29 * 24 * 60 * 60 * 1000; // Cashfree PG order expiry max ~30 days
    const clampedMs = Math.min(Math.max(params.expiryTime.getTime(), minMs), maxMs);
    orderExpiryIso = formatCashfreeIsoTimestamp(new Date(clampedMs));
  }

  const payload: any = {
    order_id: cfMerchantOrderId,
    order_amount: amountNum,
    order_currency: currency,
    customer_details: {
      customer_id: String(params.customerId || 'cust_guest').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 45),
      customer_name: (params.customerName || 'NEXRA 3D Customer').slice(0, 90),
      customer_email: isValidEmail(params.customerEmail) ? String(params.customerEmail).trim() : 'nexra3d@gmail.com',
      customer_phone: sanitizeCustomerPhone(params.customerPhone)
    },
    ...(Object.keys(orderMeta).length > 0 ? { order_meta: orderMeta } : {}),
    ...(orderExpiryIso ? { order_expiry_time: orderExpiryIso } : {}),
    ...(params.orderTags && Object.keys(params.orderTags).length > 0 ? { order_tags: params.orderTags } : {}),
    order_note: (params.note || `NEXRA 3D Order ${params.orderNumber || params.dbOrderId || ''}`).slice(0, 200)
  };

  const response = await fetch(`${cfg.baseUrl}/orders`, {
    method: 'POST',
    headers: getCashfreeHeaders(cfg),
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000)
  });

  const data: any = await response.json().catch(() => ({}));
  if (!response.ok || !data?.payment_session_id) {
    throw new Error(data?.message || `Cashfree order creation failed (HTTP ${response.status})`);
  }

  return {
    orderId: data.order_id || cfMerchantOrderId,
    cfOrderId: String(data.cf_order_id || data.order_id || cfMerchantOrderId),
    paymentSessionId: data.payment_session_id,
    orderStatus: data.order_status || 'ACTIVE',
    amount: Number(data.order_amount ?? amountNum),
    currency: data.order_currency || currency,
    environment: cfg.environment,
    isSimulated: false
  };
}

export async function getCashfreeOrderSession(orderId: string): Promise<{
  orderId: string;
  paymentSessionId?: string;
  orderStatus: string;
  environment: CashfreeEnvironment;
} | null> {
  const cfg = getCashfreeConfig();
  if (!cfg.isConfigured || !orderId || orderId.startsWith('cf_sim_') || orderId.startsWith('order_sim_') || /^\d+$/.test(orderId)) {
    return null;
  }

  try {
    const res = await fetch(`${cfg.baseUrl}/orders/${encodeURIComponent(orderId)}`, {
      method: 'GET',
      headers: getCashfreeHeaders(cfg),
      signal: AbortSignal.timeout(8000)
    });
    if (!res.ok) return null;
    const data: any = await res.json().catch(() => ({}));
    return {
      orderId: data.order_id || orderId,
      paymentSessionId: data.payment_session_id,
      orderStatus: String(data.order_status || 'UNKNOWN').toUpperCase(),
      environment: cfg.environment
    };
  } catch {
    return null;
  }
}

export async function terminateCashfreeOrder(orderId: string): Promise<boolean> {
  if (!orderId || orderId.startsWith('cf_sim_') || orderId.startsWith('order_sim_') || /^\d+$/.test(orderId)) {
    return true;
  }

  const cfg = getCashfreeConfig();
  if (!cfg.isConfigured) return true;

  try {
    const res = await fetch(`${cfg.baseUrl}/orders/${encodeURIComponent(orderId)}`, {
      method: 'PATCH',
      headers: getCashfreeHeaders(cfg),
      body: JSON.stringify({ order_status: 'TERMINATED' }),
      signal: AbortSignal.timeout(8000)
    });
    if (res.ok) return true;

    // Inspect current order status; already-expired/terminated/cancelled orders are safely non-payable
    const getRes = await fetch(`${cfg.baseUrl}/orders/${encodeURIComponent(orderId)}`, {
      method: 'GET',
      headers: getCashfreeHeaders(cfg),
      signal: AbortSignal.timeout(6000)
    }).catch(() => null);
    if (getRes?.ok) {
      const data: any = await getRes.json().catch(() => ({}));
      const status = String(data?.order_status || '').toUpperCase();
      return status === 'TERMINATED' || status === 'EXPIRED' || status === 'CANCELLED';
    }
    return res.status === 404;
  } catch {
    return false;
  }
}

export async function verifyCashfreeOrderPayment(orderId: string): Promise<{
  isPaid: boolean;
  orderStatus: string;
  paymentId?: string;
  amount?: number;
  paymentMethod?: string;
  paymentTime?: string;
}> {
  if (!orderId || orderId.startsWith('cf_sim_') || orderId.startsWith('order_sim_') || orderId.startsWith('order_retry_')) {
    return { isPaid: false, orderStatus: 'SIMULATED' };
  }

  const cfg = getCashfreeConfig();
  if (!cfg.isConfigured) {
    return { isPaid: false, orderStatus: 'NOT_CONFIGURED' };
  }

  try {
    const [orderRes, paymentsRes] = await Promise.all([
      fetch(`${cfg.baseUrl}/orders/${encodeURIComponent(orderId)}`, {
        method: 'GET',
        headers: getCashfreeHeaders(cfg),
        signal: AbortSignal.timeout(8000)
      }),
      fetch(`${cfg.baseUrl}/orders/${encodeURIComponent(orderId)}/payments`, {
        method: 'GET',
        headers: getCashfreeHeaders(cfg),
        signal: AbortSignal.timeout(8000)
      })
    ]);

    let orderStatus = 'UNKNOWN';
    let orderAmount: number | undefined;
    if (orderRes.ok) {
      const orderData: any = await orderRes.json().catch(() => ({}));
      orderStatus = String(orderData?.order_status || 'UNKNOWN').toUpperCase();
      if (orderData?.order_amount) {
        orderAmount = Number(orderData.order_amount);
      }
    }

    let successPayment: any = null;
    if (paymentsRes.ok) {
      const paymentsData: any = await paymentsRes.json().catch(() => []);
      if (Array.isArray(paymentsData)) {
        successPayment = paymentsData.find(
          (p: any) => String(p?.payment_status || '').toUpperCase() === 'SUCCESS'
        );
      }
    }

    if (orderStatus === 'PAID' || successPayment) {
      let methodStr = 'CASHFREE';
      if (successPayment?.payment_group) {
        methodStr = String(successPayment.payment_group).toUpperCase();
      } else if (successPayment?.payment_method && typeof successPayment.payment_method === 'object') {
        methodStr = Object.keys(successPayment.payment_method)[0]?.toUpperCase() || 'CASHFREE';
      }

      return {
        isPaid: true,
        orderStatus: 'PAID',
        paymentId: successPayment?.cf_payment_id ? String(successPayment.cf_payment_id) : undefined,
        amount: successPayment?.payment_amount ? Number(successPayment.payment_amount) : orderAmount,
        paymentMethod: methodStr,
        paymentTime: successPayment?.payment_time
      };
    }

    return {
      isPaid: false,
      orderStatus,
      amount: orderAmount
    };
  } catch (err: any) {
    console.warn(`[Cashfree] Error verifying order ${orderId}:`, err?.message || err);
    return { isPaid: false, orderStatus: 'ERROR' };
  }
}

/**
 * Verifies Cashfree Webhook v2023-08-01 HMAC-SHA256 Base64 signature:
 * expectedSignature = Base64(HMAC_SHA256(timestamp + rawBody, webhookSecret))
 */
export function verifyCashfreeWebhookSignature(
  rawBody: string | Buffer,
  signature: string,
  timestamp: string,
  secret?: string
): boolean {
  const cfg = getCashfreeConfig();
  const webhookSecret = (secret || cfg.webhookSecret || '').trim();

  if (!webhookSecret) {
    console.error('[Cashfree Webhook Error]: CASHFREE_SECRET_KEY / CASHFREE_WEBHOOK_SECRET is not configured in production.');
    return false;
  }

  if (!signature || typeof signature !== 'string' || !timestamp || typeof timestamp !== 'string') {
    return false;
  }

  try {
    const bodyString = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody || '');
    const signedPayload = `${timestamp.trim()}${bodyString}`;

    const expectedSignature = crypto
      .createHmac('sha256', webhookSecret)
      .update(signedPayload)
      .digest('base64');

    const sigBuf = Buffer.from(signature.trim(), 'utf8');
    const expectedBuf = Buffer.from(expectedSignature, 'utf8');

    if (sigBuf.length !== expectedBuf.length) {
      return false;
    }

    return crypto.timingSafeEqual(expectedBuf, sigBuf);
  } catch (err) {
    console.error('[Cashfree Webhook] Signature verification failed:', err);
    return false;
  }
}

export interface CreateCustomOrderCashfreeResult {
  orderId: string;
  qrOrLinkId: string;
  qrImageUrl: string;
  paymentLink: string;
  isSimulated: boolean;
  expiresAt: Date;
}

async function generateQrDataUrlFromString(content: string): Promise<string> {
  try {
    return await QRCode.toDataURL(content, {
      errorCorrectionLevel: 'H',
      margin: 2,
      width: 380,
      color: {
        dark: '#0f172a',
        light: '#ffffff'
      }
    });
  } catch (qrErr) {
    console.error('[QRCode] Failed to generate data URL:', qrErr);
    // Never hand a signed checkout capability to a third-party QR service.
    if (process.env.NEXRA_LOCAL_STAGE === '1' || content.includes('/custom-pay/')) throw qrErr;
    return `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(content)}`;
  }
}

/**
 * Creates a Cashfree Dynamic UPI QR / Payment Link / PG Checkout Session for Custom Orders.
 *
 * Strategy when Cashfree credentials are configured:
 *   Tier 1: Create Cashfree PG Order + call POST /pg/orders/sessions with upi.channel='qrcode' (or 'link')
 *           for a native NPCI upi://pay dynamic QR scannable in GPay / PhonePe / Paytm / BHIM.
 *   Tier 2: If S2S /orders/sessions is disabled or unavailable on the Cashfree merchant account,
 *           create a Cashfree Payment Link (POST /pg/links) with link_qrcode & link_url.
 *   Tier 3: If /pg/links also rejects while the PG Order succeeded, generate a QR & link pointing
 *           to our built-in Cashfree Drop-in Checkout route (/custom-pay/:id).
 *   Strict Error: If ALL Cashfree creation calls fail while credentials are configured, throw a
 *           clear error instead of silently falling back to an unmonitored static QR.
 */
export async function generateCustomOrderQrPngBuffer(content: string): Promise<Buffer | null> {
  try {
    return await QRCode.toBuffer(content, {
      errorCorrectionLevel: 'H',
      margin: 2,
      width: 380,
      color: { dark: '#0f172a', light: '#ffffff' }
    });
  } catch {
    return null;
  }
}

export async function generateCashfreeCustomOrderQr(params: {
  attempt?: { reference: string; expiresAt: Date };
  orderDbId: string;
  customerName: string;
  phone: string;
  email?: string | null;
  description?: string | null;
  amount: number;
  deliveryType: string;
  validityMinutes?: number;
  publicOrigin?: string;
}): Promise<CreateCustomOrderCashfreeResult> {
  const {
    orderDbId,
    customerName,
    phone,
    email,
    description,
    amount,
    deliveryType,
    validityMinutes = 60,
    publicOrigin
  } = params;

  const cfg = getCashfreeConfig();
  const safeValidityMins = Number.isFinite(Number(validityMinutes)) && Number(validityMinutes) > 0 ? Number(validityMinutes) : 60;
  const expiresAt = params.attempt?.expiresAt ?? new Date(Date.now() + safeValidityMins * 60 * 1000);
  const cleanAmount = Number(Number(amount).toFixed(2));
  const cleanPhone = sanitizeCustomerPhone(phone);
  const cleanEmail = isValidEmail(email) ? String(email).trim() : undefined;
  const cleanOrigin = (publicOrigin || process.env.APP_URL || process.env.FRONTEND_URL || '')
    .trim()
    .replace(/\/$/, '');

  if (!cfg.isConfigured) {
    if (process.env.NEXRA_LOCAL_STAGE === '1') throw new Error('Sandbox credentials required for QR generation.');
    if (params.attempt) {
      if (process.env.NODE_ENV !== 'test') throw new Error('Cashfree credentials required');
      const link = 'https://offline.invalid/' + params.attempt.reference;
      return { orderId: params.attempt.reference, qrOrLinkId: params.attempt.reference,
        qrImageUrl: await generateQrDataUrlFromString(link), paymentLink: link, isSimulated: true, expiresAt };
    }
    const upiPayUri = `upi://pay?pa=nexra3d@icici&pn=NEXRA%203D&am=${cleanAmount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(
      `Custom Order ${orderDbId} - ${customerName}`
    )}`;
    const qrImageUrl = await generateQrDataUrlFromString(upiPayUri);
    return {
      orderId: `cf_sim_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      qrOrLinkId: `cflink_sim_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      qrImageUrl,
      paymentLink: upiPayUri,
      isSimulated: true,
      expiresAt
    };
  }

  const errors: string[] = [];
  const notifyUrlCandidate = cleanOrigin ? `${cleanOrigin}/api/payments/cashfree/webhook` : undefined;
  const access = checkoutAccess(orderDbId, params.attempt?.reference);
  const returnUrlCandidate = cleanOrigin
    ? `${cleanOrigin}/custom-pay/${encodeURIComponent(orderDbId)}?access=${access}`
    : undefined;
  const notifyUrl = isSafeCallbackUrl(notifyUrlCandidate, cfg.environment) ? notifyUrlCandidate : undefined;
  const returnUrl = isSafeCallbackUrl(returnUrlCandidate, cfg.environment) ? returnUrlCandidate : undefined;

  let pgOrderResult: CreateCashfreeOrderResult | null = null;

  // Tier 1: PG Order + S2S UPI QR / Intent via POST /pg/orders/sessions (2023-08-01)
  try {
    pgOrderResult = await createCashfreeOrder({
      merchantReference: params.attempt?.reference,
      dbOrderId: orderDbId,
      orderNumber: orderDbId,
      amount: cleanAmount,
      customerId: `cust_${cleanPhone}`,
      customerName,
      customerEmail: cleanEmail,
      customerPhone: cleanPhone,
      returnUrl,
      notifyUrl,
      expiryTime: expiresAt,
      orderTags: {
        custom_order_id: orderDbId,
        delivery_type: deliveryType
      },
      note: description || `Custom Order ${orderDbId}`
    });

    if (params.attempt && (pgOrderResult.orderId !== params.attempt.reference ||
        pgOrderResult.currency !== 'INR' || Math.round(pgOrderResult.amount * 100) !== Math.round(cleanAmount * 100))) {
      pgOrderResult = null;
      throw new Error('Cashfree order does not match the reserved payment');
    }
    // Staging QR codes must lead to the signed sandbox checkout, never a UPI intent.
    if (process.env.NEXRA_LOCAL_STAGE === '1' && pgOrderResult && returnUrl) {
      return { orderId: pgOrderResult.orderId, qrOrLinkId: pgOrderResult.orderId,
        qrImageUrl: await generateQrDataUrlFromString(returnUrl), paymentLink: returnUrl,
        isSimulated: false, expiresAt };
    }
    if (pgOrderResult && pgOrderResult.paymentSessionId) {
      const sessionHeaders = {
        ...getCashfreeHeaders(cfg),
        'x-client-device': 'desktop',
        'x-client-os': 'linux',
        'x-client-browser': 'chrome'
      };

      const trySessionChannel = async (channel: 'qrcode' | 'link') => {
        const res = await fetch(`${cfg.baseUrl}/orders/sessions`, {
          method: 'POST',
          headers: sessionHeaders,
          body: JSON.stringify({
            payment_session_id: pgOrderResult!.paymentSessionId,
            payment_method: {
              upi: { channel }
            }
          }),
          signal: AbortSignal.timeout(8000)
        });
        const data: any = await res.json().catch(() => ({}));
        return { ok: res.ok, status: res.status, data };
      };

      const qrAttempt = await trySessionChannel('qrcode');
      if (qrAttempt.ok) {
        const rawQr = qrAttempt.data?.data?.payload?.qrcode || qrAttempt.data?.data?.payload?.qr_code;
        const rawQrContent =
          qrAttempt.data?.data?.payload?.qrcode_content ||
          qrAttempt.data?.data?.payload?.default ||
          qrAttempt.data?.data?.url;
        const normalizedQr = normalizeQrDataUrl(rawQr);

        if (normalizedQr || (rawQrContent && /^upi:\/\//i.test(String(rawQrContent)))) {
          const fallbackPayPage = cleanOrigin
            ? `${cleanOrigin}/custom-pay/${encodeURIComponent(orderDbId)}?access=${access}`
            : `/custom-pay/${encodeURIComponent(orderDbId)}?access=${access}`;
          const finalQr =
            normalizedQr || (await generateQrDataUrlFromString(String(rawQrContent)));
          const finalLink =
            rawQrContent && /^(upi:|https?:)/i.test(String(rawQrContent))
              ? String(rawQrContent)
              : fallbackPayPage;

          console.log(
            `[Cashfree Custom QR] Created S2S dynamic UPI QR for ${orderDbId} (Order: ${pgOrderResult.orderId})`
          );
          return {
            orderId: pgOrderResult.orderId,
            qrOrLinkId: pgOrderResult.orderId,
            qrImageUrl: finalQr,
            paymentLink: finalLink,
            isSimulated: false,
            expiresAt
          };
        }
      } else {
        const msg = qrAttempt.data?.message || `HTTP ${qrAttempt.status}`;
        errors.push(`S2S QR (${qrAttempt.status}): ${msg}`);
      }

      // If channel='qrcode' didn't yield QR, try channel='link' (returns direct upi://pay intent URI)
      const linkAttempt = await trySessionChannel('link');
      if (linkAttempt.ok) {
        const payloadObj = linkAttempt.data?.data?.payload || {};
        const upiUri =
          payloadObj.default ||
          payloadObj.gpay ||
          payloadObj.phonepe ||
          payloadObj.paytm ||
          payloadObj.bhim;
        if (upiUri && /^upi:\/\//i.test(String(upiUri))) {
          const qrImageUrl = await generateQrDataUrlFromString(String(upiUri));
          console.log(
            `[Cashfree Custom QR] Created S2S UPI Intent QR for ${orderDbId} (Order: ${pgOrderResult.orderId})`
          );
          return {
            orderId: pgOrderResult.orderId,
            qrOrLinkId: pgOrderResult.orderId,
            qrImageUrl,
            paymentLink: String(upiUri),
            isSimulated: false,
            expiresAt
          };
        }
      } else if (linkAttempt.data?.message) {
        errors.push(`S2S UPI Intent (${linkAttempt.status}): ${linkAttempt.data.message}`);
      }
    }
  } catch (orderErr: any) {
    if (process.env.NEXRA_LOCAL_STAGE === '1') throw new Error('Sandbox order unavailable. Check the sandbox dashboard before retrying.');
    errors.push(`PG Order: ${orderErr?.message || String(orderErr)}`);
    console.warn('[Cashfree Custom QR] PG Order/S2S step warning:', orderErr?.message || orderErr);
  }

  // A ledger reservation may expose only one payable PG order, never a second link.
  if (!params.attempt) try {
    const linkId = sanitizeCashfreeId(orderDbId, 'cflink');
    const now = Date.now();
    const linkMaxMs = now + 179 * 24 * 60 * 60 * 1000;
    const linkMinMs = now + 16 * 60 * 1000;
    const linkExpiryIso = formatCashfreeIsoTimestamp(
      new Date(Math.min(Math.max(expiresAt.getTime(), linkMinMs), linkMaxMs))
    );

    const baseLinkPayload: any = {
      link_id: linkId,
      link_amount: cleanAmount,
      link_currency: 'INR',
      link_purpose: (description || `NEXRA 3D Custom Order ${orderDbId}`).slice(0, 100),
      customer_details: {
        customer_name: customerName.slice(0, 90),
        customer_phone: cleanPhone,
        ...(cleanEmail ? { customer_email: cleanEmail } : {})
      },
      link_expiry_time: linkExpiryIso,
      link_notify: {
        send_sms: false,
        send_email: false
      },
      link_notes: {
        custom_order_id: orderDbId,
        delivery_type: deliveryType
      }
    };

    const fullLinkPayload: any = {
      ...baseLinkPayload,
      link_meta: {
        upi_intent: true,
        ...(returnUrl ? { return_url: returnUrl } : {}),
        ...(notifyUrl ? { notify_url: notifyUrl } : {})
      }
    };

    let linkRes = await fetch(`${cfg.baseUrl}/links`, {
      method: 'POST',
      headers: getCashfreeHeaders(cfg),
      body: JSON.stringify(fullLinkPayload),
      signal: AbortSignal.timeout(8000)
    });

    let linkData: any = await linkRes.json().catch(() => ({}));

    // Retry once without link_meta if account rejects link_meta flags
    if (!linkRes.ok && (linkRes.status === 400 || linkRes.status === 422)) {
      const retryRes = await fetch(`${cfg.baseUrl}/links`, {
        method: 'POST',
        headers: getCashfreeHeaders(cfg),
        body: JSON.stringify(baseLinkPayload),
        signal: AbortSignal.timeout(8000)
      });
      if (retryRes.ok) {
        linkRes = retryRes;
        linkData = await retryRes.json().catch(() => ({}));
      } else {
        const retryData: any = await retryRes.json().catch(() => ({}));
        errors.push(
          `Payment Link (${retryRes.status}): ${retryData?.message || linkData?.message || 'Validation error'}`
        );
      }
    } else if (!linkRes.ok) {
      errors.push(`Payment Link (${linkRes.status}): ${linkData?.message || 'API error'}`);
    }

    if (linkRes.ok && (linkData?.link_url || linkData?.link_qrcode)) {
      // Terminate unused PG Order from Tier 1 so it doesn't clutter Cashfree dashboard
      if (pgOrderResult?.orderId) {
        terminateCashfreeOrder(pgOrderResult.orderId).catch(() => {});
      }

      const resolvedLinkId = linkData.link_id || linkId;
      const resolvedUrl = String(linkData.link_url || '');
      const normalizedLinkQr = normalizeQrDataUrl(linkData.link_qrcode);
      const qrImageUrl = normalizedLinkQr || (await generateQrDataUrlFromString(resolvedUrl));

      console.log(`[Cashfree Link] Created Payment Link ${resolvedLinkId} for custom order ${orderDbId}`);
      return {
        orderId: linkData.cf_link_id ? String(linkData.cf_link_id) : resolvedLinkId,
        qrOrLinkId: resolvedLinkId,
        qrImageUrl,
        paymentLink: resolvedUrl,
        isSimulated: false,
        expiresAt
      };
    }
  } catch (linkErr: any) {
    errors.push(`Payment Link: ${linkErr?.message || String(linkErr)}`);
    console.warn('[Cashfree Link] Exception creating payment link:', linkErr?.message || linkErr);
  }

  // Tier 3: PG Order Cashfree Checkout Fallback (/custom-pay/:id)
  if (pgOrderResult && pgOrderResult.paymentSessionId && cleanOrigin) {
    const checkoutUrl = `${cleanOrigin}/custom-pay/${encodeURIComponent(orderDbId)}?access=${access}`;
    const qrImageUrl = await generateQrDataUrlFromString(checkoutUrl);
    console.log(
      `[Cashfree Custom QR] Using PG Checkout fallback (${checkoutUrl}) for custom order ${orderDbId} (Order: ${pgOrderResult.orderId})`
    );
    return {
      orderId: pgOrderResult.orderId,
      qrOrLinkId: pgOrderResult.orderId,
      qrImageUrl,
      paymentLink: checkoutUrl,
      isSimulated: false,
      expiresAt
    };
  }

  throw new Error(
    `Cashfree (${cfg.environment}) failed to create payment QR/link: ${errors.join(' | ') || 'Unknown Cashfree API error'}`
  );
}

/**
 * Checks whether a Cashfree Payment Link or Cashfree Order for a Custom Order has been paid.
 */
export async function checkCashfreeCustomOrderPayment(
  qrOrLinkId?: string | null,
  orderId?: string | null
): Promise<{ isPaid: boolean; paymentId?: string; amount?: number; method?: string }> {
  const cfg = getCashfreeConfig();
  if (!cfg.isConfigured) {
    return { isPaid: false };
  }

  const cleanQrOrLink = String(qrOrLinkId || '').trim();
  const cleanOrderId = String(orderId || '').trim();

  // 1. Check Cashfree Payment Link status if qrOrLinkId represents a payment link (not a PG cf_ order)
  const isPaymentLink =
    cleanQrOrLink &&
    !cleanQrOrLink.startsWith('cflink_sim_') &&
    !cleanQrOrLink.startsWith('qr_sim_') &&
    !cleanQrOrLink.startsWith('cf_');

  if (isPaymentLink) {
    try {
      const [linkRes, linkOrdersRes] = await Promise.all([
        fetch(`${cfg.baseUrl}/links/${encodeURIComponent(cleanQrOrLink)}`, {
          method: 'GET',
          headers: getCashfreeHeaders(cfg),
          signal: AbortSignal.timeout(6000)
        }),
        fetch(`${cfg.baseUrl}/links/${encodeURIComponent(cleanQrOrLink)}/orders`, {
          method: 'GET',
          headers: getCashfreeHeaders(cfg),
          signal: AbortSignal.timeout(6000)
        })
      ]);

      if (linkRes.ok) {
        const linkData: any = await linkRes.json().catch(() => ({}));
        if (String(linkData?.link_status || '').toUpperCase() === 'PAID') {
          return {
            isPaid: true,
            paymentId: linkData.cf_link_id ? String(linkData.cf_link_id) : cleanQrOrLink,
            amount: linkData.link_amount_paid ? Number(linkData.link_amount_paid) : Number(linkData.link_amount || 0),
            method: 'CASHFREE_LINK'
          };
        }
      }

      if (linkOrdersRes.ok) {
        const ordersData: any = await linkOrdersRes.json().catch(() => []);
        const ordersArr: any[] = Array.isArray(ordersData)
          ? ordersData
          : Array.isArray(ordersData?.orders)
          ? ordersData.orders
          : [];
        const paidOrder = ordersArr.find(
          (o: any) => String(o?.order_status || '').toUpperCase() === 'PAID'
        );
        if (paidOrder) {
          return {
            isPaid: true,
            paymentId: paidOrder.order_id || (paidOrder.cf_order_id ? String(paidOrder.cf_order_id) : undefined),
            amount: paidOrder.order_amount ? Number(paidOrder.order_amount) : undefined,
            method: 'CASHFREE_LINK'
          };
        }
      }
    } catch (err: any) {
      console.warn(`[Cashfree Link] Error checking link ${cleanQrOrLink}:`, err?.message || err);
    }
  }

  // 2. Check Cashfree PG Order status (supports orderId OR cf_ stored in qrOrLinkId)
  const pgOrderCandidate =
    cleanOrderId &&
    !cleanOrderId.startsWith('cf_sim_') &&
    !cleanOrderId.startsWith('order_sim_') &&
    !/^\d+$/.test(cleanOrderId) &&
    !cleanOrderId.startsWith('cflink_')
      ? cleanOrderId
      : cleanQrOrLink.startsWith('cf_') && !cleanQrOrLink.startsWith('cf_sim_')
      ? cleanQrOrLink
      : '';

  if (pgOrderCandidate) {
    const orderCheck = await verifyCashfreeOrderPayment(pgOrderCandidate);
    if (orderCheck.isPaid) {
      return {
        isPaid: true,
        paymentId: orderCheck.paymentId || pgOrderCandidate,
        amount: orderCheck.amount,
        method: orderCheck.paymentMethod
      };
    }
  }

  return { isPaid: false };
}

/**
 * Deactivates/cancels an active Cashfree Payment Link or terminates a Cashfree PG Order.
 */
export async function deactivateCashfreeCustomOrder(
  qrOrLinkId?: string | null,
  orderId?: string | null
): Promise<boolean> {
  const cfg = getCashfreeConfig();
  if (!cfg.isConfigured) return true;

  const cleanQrOrLink = String(qrOrLinkId || '').trim();
  const cleanOrderId = String(orderId || '').trim();
  let success = true;

  if (
    cleanQrOrLink &&
    !cleanQrOrLink.startsWith('cflink_sim_') &&
    !cleanQrOrLink.startsWith('qr_sim_') &&
    !cleanQrOrLink.startsWith('cf_')
  ) {
    try {
      const res = await fetch(`${cfg.baseUrl}/links/${encodeURIComponent(cleanQrOrLink)}/cancel`, {
        method: 'POST',
        headers: getCashfreeHeaders(cfg),
        signal: AbortSignal.timeout(8000)
      });
      if (res.ok) {
        console.log(`[Cashfree Link] Cancelled payment link ${cleanQrOrLink}`);
      } else {
        const statusCheck = await fetch(`${cfg.baseUrl}/links/${encodeURIComponent(cleanQrOrLink)}`, {
          method: 'GET',
          headers: getCashfreeHeaders(cfg),
          signal: AbortSignal.timeout(6000)
        }).catch(() => null);
        let alreadyInactive = res.status === 404;
        if (statusCheck?.ok) {
          const linkData: any = await statusCheck.json().catch(() => ({}));
          const linkStatus = String(linkData?.link_status || '').toUpperCase();
          if (linkStatus === 'EXPIRED' || linkStatus === 'CANCELLED' || linkStatus === 'INACTIVE' || linkStatus === 'TERMINATED') {
            alreadyInactive = true;
          }
        }
        if (!alreadyInactive) {
          const errText = await res.text().catch(() => '');
          console.warn(`[Cashfree Link] Could not cancel active link ${cleanQrOrLink}:`, errText);
          success = false;
        }
      }
    } catch (err) {
      console.error(`[Cashfree Link] Error cancelling link ${cleanQrOrLink}:`, err);
      success = false;
    }
  }

  const pgOrderCandidate =
    cleanOrderId &&
    !cleanOrderId.startsWith('cf_sim_') &&
    !cleanOrderId.startsWith('order_sim_') &&
    !/^\d+$/.test(cleanOrderId) &&
    !cleanOrderId.startsWith('cflink_')
      ? cleanOrderId
      : cleanQrOrLink.startsWith('cf_') && !cleanQrOrLink.startsWith('cf_sim_')
      ? cleanQrOrLink
      : '';

  if (pgOrderCandidate) {
    const terminated = await terminateCashfreeOrder(pgOrderCandidate);
    if (terminated) {
      console.log(`[Cashfree Order] Terminated PG order ${pgOrderCandidate}`);
    } else {
      console.warn(`[Cashfree Order] Failed to terminate active PG order ${pgOrderCandidate}`);
      success = false;
    }
  }

  return success;
}
