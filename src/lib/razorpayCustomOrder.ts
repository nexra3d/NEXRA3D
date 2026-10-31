import crypto from 'crypto';
import Razorpay from 'razorpay';
import QRCode from 'qrcode';

export interface CreateCustomOrderPaymentResult {
  razorpayOrderId: string;
  razorpayQrId: string;
  qrImageUrl: string;
  paymentLink: string;
  isSimulated: boolean;
  expiresAt: Date;
}

/**
 * Initializes and executes Razorpay Order & Dynamic QR Code creation.
 * Returns order ID, QR ID, QR data URL / image URL, and payment link.
 */
export async function generateRazorpayCustomOrderQr(params: {
  orderDbId: string;
  customerName: string;
  phone: string;
  email?: string | null;
  description?: string | null;
  amount: number;
  deliveryType: string;
  validityMinutes?: number;
}): Promise<CreateCustomOrderPaymentResult> {
  const {
    orderDbId,
    customerName,
    phone,
    email,
    description,
    amount,
    deliveryType,
    validityMinutes = 10080 // Default to 7 days (10080 minutes) to prevent premature 1-hour expiration
  } = params;

  const amountInPaise = Math.round(amount * 100);
  const expiresAt = new Date(Date.now() + validityMinutes * 60 * 1000);
  const closeByTimestamp = Math.floor(expiresAt.getTime() / 1000);

  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
  const hasLiveKeys = Boolean(keyId && keySecret && keyId !== 'rzp_test_sample_key_id');

  // Standard UPI URI for instant fallback / mobile link
  // Uses Nexra 3D official handle or Razorpay virtual VPA
  const upiPayUri = `upi://pay?pa=nexra3d@icici&pn=NEXRA%203D&am=${amount.toFixed(2)}&cu=INR&tn=${encodeURIComponent(
    `Custom Order ${orderDbId} - ${customerName}`
  )}`;

  let razorpayOrderId = `order_sim_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  let razorpayQrId = `qr_sim_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
  let qrImageUrl = '';
  let paymentLink = upiPayUri;
  let isSimulated = !hasLiveKeys;

  if (hasLiveKeys) {
    try {
      // 1. Create Razorpay Order
      const rzpInstance = new Razorpay({ key_id: keyId, key_secret: keySecret });
      const orderRes = await rzpInstance.orders.create({
        amount: amountInPaise,
        currency: 'INR',
        receipt: orderDbId.slice(0, 40),
        notes: {
          custom_order_id: orderDbId,
          customer_name: customerName,
          customer_phone: phone,
          delivery_type: deliveryType
        }
      });

      if (orderRes && orderRes.id) {
        razorpayOrderId = orderRes.id;
      }

      // 2. Call Razorpay QR Code API (POST /v1/payments/qr_codes)
      const authHeader = 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64');
      const qrPayload = {
        type: 'upi_qr',
        name: 'NEXRA 3D Custom Order',
        usage: 'single_use',
        fixed_amount: true,
        payment_amount: amountInPaise,
        description: (description || `Custom Order ${orderDbId} - ${customerName}`).slice(0, 100),
        notes: {
          custom_order_id: orderDbId,
          razorpay_order_id: razorpayOrderId,
          customer_name: customerName,
          customer_phone: phone,
          delivery_type: deliveryType
        },
        close_by: closeByTimestamp
      };

      const qrResponse = await fetch('https://api.razorpay.com/v1/payments/qr_codes', {
        method: 'POST',
        headers: {
          Authorization: authHeader,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(qrPayload)
      });

      if (qrResponse.ok) {
        const qrData: any = await qrResponse.json();
        if (qrData.id) razorpayQrId = qrData.id;
        if (qrData.image_url) qrImageUrl = qrData.image_url;
        if (qrData.short_url) paymentLink = qrData.short_url;
        isSimulated = false;
        console.log(`[Razorpay QR] Dynamic QR created: ${razorpayQrId} for order ${orderDbId}`);
      } else {
        const errText = await qrResponse.text();
        console.warn('[Razorpay QR] API returned error, falling back to dynamic UPI QR:', errText);
      }
    } catch (err: any) {
      console.warn('[Razorpay QR] Exception calling Razorpay API:', err?.message || err);
    }
  }

  // If Razorpay image_url is not available or fallback needed, generate high-res SVG/PNG QR data URL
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
    razorpayOrderId,
    razorpayQrId,
    qrImageUrl,
    paymentLink,
    isSimulated,
    expiresAt
  };
}

/**
 * Deactivates an active QR code in Razorpay when cancelled or expired.
 */
export async function deactivateRazorpayQrCode(razorpayQrId: string): Promise<boolean> {
  if (!razorpayQrId || razorpayQrId.startsWith('qr_sim_')) return true;

  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();

  if (!keyId || !keySecret || keyId === 'rzp_test_sample_key_id') return true;

  try {
    const authHeader = 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64');
    const res = await fetch(`https://api.razorpay.com/v1/payments/qr_codes/${razorpayQrId}/close`, {
      method: 'POST',
      headers: {
        Authorization: authHeader,
        'Content-Type': 'application/json'
      }
    });

    if (res.ok) {
      console.log(`[Razorpay QR] Successfully deactivated QR code ${razorpayQrId}`);
      return true;
    } else {
      const errText = await res.text();
      console.warn(`[Razorpay QR] Could not deactivate QR ${razorpayQrId}:`, errText);
      return false;
    }
  } catch (err: any) {
    console.error(`[Razorpay QR] Error deactivating QR ${razorpayQrId}:`, err);
    return false;
  }
}

/**
 * Verifies Razorpay webhook HMAC-SHA256 signature.
 */
export function verifyRazorpayWebhookSignature(
  rawBody: string | Buffer,
  signature: string,
  secret?: string
): boolean {
  const webhookSecret =
    secret ||
    process.env.RAZORPAY_WEBHOOK_SECRET ||
    process.env.RAZORPAY_KEY_SECRET ||
    (process.env.NODE_ENV !== 'production' ? 'dev_razorpay_webhook_secret_fallback_key_32_chars' : '');

  if (!webhookSecret) {
    console.error('[Razorpay Webhook Error]: RAZORPAY_WEBHOOK_SECRET is not configured in production.');
    return false;
  }

  if (!signature || typeof signature !== 'string') return false;

  try {
    const expectedSignature = crypto
      .createHmac('sha256', webhookSecret)
      .update(rawBody)
      .digest('hex');

    const sigBuf = Buffer.from(signature.trim(), 'utf8');
    const expectedBuf = Buffer.from(expectedSignature, 'utf8');

    if (sigBuf.length !== expectedBuf.length) {
      return false;
    }

    return crypto.timingSafeEqual(expectedBuf, sigBuf);
  } catch (err) {
    console.error('[Razorpay Webhook] Signature verification failed:', err);
    return false;
  }
}

/**
 * Checks whether a Razorpay Dynamic QR Code or associated Order has received payment.
 * Queries QR code payments, QR entity received status, and Order payments.
 * Works even after the 1-hour window or when QR is closed/expired.
 */
export async function checkRazorpayQrPayment(
  razorpayQrId: string,
  razorpayOrderId?: string | null
): Promise<{ isPaid: boolean; paymentId?: string; amount?: number; method?: string }> {
  if (!razorpayQrId || razorpayQrId.startsWith('qr_sim_')) {
    return { isPaid: false };
  }

  const keyId = (process.env.RAZORPAY_KEY_ID || '').trim();
  const keySecret = (process.env.RAZORPAY_KEY_SECRET || '').trim();
  if (!keyId || !keySecret || keyId === 'rzp_test_sample_key_id') {
    return { isPaid: false };
  }

  const authHeader = 'Basic ' + Buffer.from(`${keyId}:${keySecret}`).toString('base64');

  try {
    // 1. Check QR code payments list: GET /v1/payments/qr_codes/{qr_id}/payments
    const paymentsRes = await fetch(`https://api.razorpay.com/v1/payments/qr_codes/${razorpayQrId}/payments`, {
      headers: { Authorization: authHeader }
    });
    if (paymentsRes.ok) {
      const qrPayments: any = await paymentsRes.json();
      if (Array.isArray(qrPayments?.items) && qrPayments.items.length > 0) {
        const captured = qrPayments.items.find((p: any) => p.status === 'captured' || p.status === 'authorized');
        if (captured) {
          return {
            isPaid: true,
            paymentId: captured.id,
            amount: captured.amount ? captured.amount / 100 : undefined,
            method: captured.method
          };
        }
      }
    }

    // 2. Check QR code entity itself: GET /v1/payments/qr_codes/{qr_id}
    const qrEntityRes = await fetch(`https://api.razorpay.com/v1/payments/qr_codes/${razorpayQrId}`, {
      headers: { Authorization: authHeader }
    });
    if (qrEntityRes.ok) {
      const qrEntity: any = await qrEntityRes.json();
      const countReceived = Number(qrEntity?.payments_count_received || 0);
      const amountReceived = Number(qrEntity?.payments_amount_received || 0);
      if (countReceived > 0 || amountReceived > 0) {
        return {
          isPaid: true,
          amount: amountReceived > 0 ? amountReceived / 100 : undefined
        };
      }
    }

    // 3. Check Order payments list if associated Razorpay Order ID exists: GET /v1/orders/{order_id}/payments
    if (razorpayOrderId && !razorpayOrderId.startsWith('order_sim_')) {
      const orderPaymentsRes = await fetch(`https://api.razorpay.com/v1/orders/${razorpayOrderId}/payments`, {
        headers: { Authorization: authHeader }
      });
      if (orderPaymentsRes.ok) {
        const orderPayments: any = await orderPaymentsRes.json();
        if (Array.isArray(orderPayments?.items) && orderPayments.items.length > 0) {
          const captured = orderPayments.items.find((p: any) => p.status === 'captured' || p.status === 'authorized');
          if (captured) {
            return {
              isPaid: true,
              paymentId: captured.id,
              amount: captured.amount ? captured.amount / 100 : undefined,
              method: captured.method
            };
          }
        }
      }
    }
  } catch (err) {
    console.warn(`[Razorpay QR] Error checking payment for QR ${razorpayQrId}:`, err);
  }

  return { isPaid: false };
}

