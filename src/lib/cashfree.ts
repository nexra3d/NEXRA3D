import crypto from 'crypto';
import QRCode from 'qrcode';

export type CashfreeEnvironment = 'PRODUCTION' | 'SANDBOX';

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

function getCashfreeHeaders(cfg: CashfreeConfig): Record<string, string> {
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
}): Promise<CreateCashfreeOrderResult> {
  const cfg = getCashfreeConfig();
  const amountNum = Number(Number(params.amount || 0).toFixed(2));
  const currency = params.currency || 'INR';
  const cfMerchantOrderId = sanitizeCashfreeId(params.orderNumber || params.dbOrderId || 'order', 'cf');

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

  const payload: any = {
    order_id: cfMerchantOrderId,
    order_amount: amountNum,
    order_currency: currency,
    customer_details: {
      customer_id: String(params.customerId || 'cust_guest').replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 45),
      customer_name: (params.customerName || 'NEXRA 3D Customer').slice(0, 90),
      customer_email: params.customerEmail || 'nexra3d@gmail.com',
      customer_phone: sanitizeCustomerPhone(params.customerPhone)
    },
    order_meta: {
      ...(params.returnUrl ? { return_url: params.returnUrl } : {}),
      ...(params.notifyUrl ? { notify_url: params.notifyUrl } : {})
    },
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

/**
 * Creates a Cashfree Payment Link + Dynamic UPI QR Code for Custom Orders.
 */
export async function generateCashfreeCustomOrderQr(params: {
  orderDbId: string;
  customerName: string;
  phone: string;
  email?: string | null;
  description?: string | null;
  amount: number;
  deliveryType: string;
  validityMinutes?: number;
}): Promise<CreateCustomOrderCashfreeResult> {
  const {
    orderDbId,
    customerName,
    phone,
    email,
    description,
    amount,
    deliveryType,
    validityMinutes = 10080
  } = params;

  const cfg = getCashfreeConfig();
  const expiresAt = new Date(Date.now() + validityMinutes * 60 * 1000);
  const cleanAmount = Number(Number(amount).toFixed(2));
  const cleanPhone = sanitizeCustomerPhone(phone);

  const upiPayUri = `upi://pay?pa=nexra3d@icici&pn=NEXRA%203D&am=${cleanAmount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(
    `Custom Order ${orderDbId} - ${customerName}`
  )}`;

  let cfOrderId = `cf_sim_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  let cfLinkOrQrId = `cflink_sim_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  let qrImageUrl = '';
  let paymentLink = upiPayUri;
  let isSimulated = !cfg.isConfigured;

  if (cfg.isConfigured) {
    // 1. Create Cashfree Payment Link (supports UPI QR, GPay, PhonePe, Cards, NetBanking)
    try {
      const linkId = sanitizeCashfreeId(orderDbId, 'cflink');
      const linkPayload = {
        link_id: linkId,
        link_amount: cleanAmount,
        link_currency: 'INR',
        link_purpose: (description || `NEXRA 3D Custom Order ${orderDbId}`).slice(0, 100),
        customer_details: {
          customer_name: customerName.slice(0, 90),
          customer_phone: cleanPhone,
          ...(email ? { customer_email: email } : {})
        },
        link_expiry_time: expiresAt.toISOString(),
        link_notify: {
          send_sms: false,
          send_email: false
        },
        link_meta: {
          upi_intent: true
        },
        link_notes: {
          custom_order_id: orderDbId,
          delivery_type: deliveryType
        }
      };

      const linkRes = await fetch(`${cfg.baseUrl}/links`, {
        method: 'POST',
        headers: getCashfreeHeaders(cfg),
        body: JSON.stringify(linkPayload)
      });

      if (linkRes.ok) {
        const linkData: any = await linkRes.json();
        cfLinkOrQrId = linkData.link_id || linkId;
        if (linkData.cf_link_id) {
          cfOrderId = String(linkData.cf_link_id);
        }
        if (linkData.link_url) {
          paymentLink = linkData.link_url;
        }
        if (linkData.link_qrcode) {
          qrImageUrl = linkData.link_qrcode;
        }
        isSimulated = false;
        console.log(`[Cashfree Link] Payment Link created: ${cfLinkOrQrId} for custom order ${orderDbId}`);
      } else {
        const errText = await linkRes.text();
        console.warn('[Cashfree Link] API returned error:', errText);
      }
    } catch (err: any) {
      console.warn('[Cashfree Link] Exception creating payment link:', err?.message || err);
    }

    // 2. Also attempt Cashfree Order + S2S UPI QR Pay API if QR image not yet obtained
    if (!qrImageUrl) {
      try {
        const orderRes = await createCashfreeOrder({
          dbOrderId: orderDbId,
          orderNumber: orderDbId,
          amount: cleanAmount,
          customerId: `cust_${cleanPhone}`,
          customerName,
          customerEmail: email || undefined,
          customerPhone: cleanPhone,
          note: description || `Custom Order ${orderDbId}`
        });

        if (!orderRes.isSimulated && orderRes.paymentSessionId) {
          cfOrderId = orderRes.orderId;
          isSimulated = false;

          const qrPayRes = await fetch(`${cfg.baseUrl}/orders/pay`, {
            method: 'POST',
            headers: {
              ...getCashfreeHeaders(cfg),
              'x-client-device': 'desktop',
              'x-client-os': 'linux',
              'x-client-browser': 'chrome'
            },
            body: JSON.stringify({
              payment_session_id: orderRes.paymentSessionId,
              payment_method: {
                upi: {
                  channel: 'qrcode'
                }
              }
            })
          });

          if (qrPayRes.ok) {
            const qrPayData: any = await qrPayRes.json();
            const qrImg = qrPayData?.data?.payload?.qrcode;
            const qrContent = qrPayData?.data?.payload?.qrcode_content;
            if (qrImg) {
              qrImageUrl = qrImg;
            }
            if (qrContent && paymentLink === upiPayUri) {
              paymentLink = qrContent;
            }
          }
        }
      } catch (s2sErr: any) {
        // S2S UPI QR may not be enabled on standard accounts; QR generated from Cashfree link_url below
        console.warn('[Cashfree QR S2S] Optional S2S UPI QR skipped:', s2sErr?.message || s2sErr);
      }
    }
  }

  // Generate crisp QR code PNG data URL pointing to Cashfree Payment Link (or UPI fallback)
  if (!qrImageUrl) {
    try {
      qrImageUrl = await QRCode.toDataURL(paymentLink, {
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
      qrImageUrl = `https://api.qrserver.com/v1/create-qr-code/?size=300x300&data=${encodeURIComponent(paymentLink)}`;
    }
  }

  return {
    orderId: cfOrderId,
    qrOrLinkId: cfLinkOrQrId,
    qrImageUrl,
    paymentLink,
    isSimulated,
    expiresAt
  };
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

  // 1. Check Cashfree Payment Link status if linkId present
  if (qrOrLinkId && !qrOrLinkId.startsWith('cflink_sim_') && !qrOrLinkId.startsWith('qr_sim_')) {
    try {
      const [linkRes, linkOrdersRes] = await Promise.all([
        fetch(`${cfg.baseUrl}/links/${encodeURIComponent(qrOrLinkId)}`, {
          method: 'GET',
          headers: getCashfreeHeaders(cfg),
          signal: AbortSignal.timeout(6000)
        }),
        fetch(`${cfg.baseUrl}/links/${encodeURIComponent(qrOrLinkId)}/orders`, {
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
            paymentId: linkData.cf_link_id ? String(linkData.cf_link_id) : qrOrLinkId,
            amount: linkData.link_amount_paid ? Number(linkData.link_amount_paid) : Number(linkData.link_amount || 0),
            method: 'CASHFREE_LINK'
          };
        }
      }

      if (linkOrdersRes.ok) {
        const ordersData: any = await linkOrdersRes.json().catch(() => []);
        const paidOrder = Array.isArray(ordersData)
          ? ordersData.find((o: any) => String(o?.order_status || '').toUpperCase() === 'PAID')
          : null;
        if (paidOrder) {
          return {
            isPaid: true,
            paymentId: paidOrder.order_id || paidOrder.cf_order_id,
            amount: paidOrder.order_amount ? Number(paidOrder.order_amount) : undefined,
            method: 'CASHFREE_LINK'
          };
        }
      }
    } catch (err: any) {
      console.warn(`[Cashfree Link] Error checking link ${qrOrLinkId}:`, err?.message || err);
    }
  }

  // 2. Check Cashfree Order status if orderId present
  if (orderId && !orderId.startsWith('cf_sim_') && !orderId.startsWith('order_sim_') && !/^\d+$/.test(orderId)) {
    const orderCheck = await verifyCashfreeOrderPayment(orderId);
    if (orderCheck.isPaid) {
      return {
        isPaid: true,
        paymentId: orderCheck.paymentId,
        amount: orderCheck.amount,
        method: orderCheck.paymentMethod
      };
    }
  }

  return { isPaid: false };
}

/**
 * Deactivates/cancels an active Cashfree Payment Link.
 */
export async function deactivateCashfreeCustomOrder(qrOrLinkId: string): Promise<boolean> {
  if (!qrOrLinkId || qrOrLinkId.startsWith('cflink_sim_') || qrOrLinkId.startsWith('qr_sim_')) return true;

  const cfg = getCashfreeConfig();
  if (!cfg.isConfigured) return true;

  try {
    const res = await fetch(`${cfg.baseUrl}/links/${encodeURIComponent(qrOrLinkId)}/cancel`, {
      method: 'POST',
      headers: getCashfreeHeaders(cfg)
    });
    if (res.ok) {
      console.log(`[Cashfree Link] Cancelled payment link ${qrOrLinkId}`);
      return true;
    }
    const errText = await res.text();
    console.warn(`[Cashfree Link] Could not cancel link ${qrOrLinkId}:`, errText);
    return false;
  } catch (err) {
    console.error(`[Cashfree Link] Error cancelling link ${qrOrLinkId}:`, err);
    return false;
  }
}
