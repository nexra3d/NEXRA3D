import { sendEmail } from './resend.js';
import { cleanNormalizeEmail } from './validation.js';

export type DeliveryNotificationStatus = 'PENDING' | 'SENT' | 'DELIVERED' | 'FAILED';

export interface NotificationAttemptResult {
  success: boolean;
  status: DeliveryNotificationStatus;
  messageId?: string;
  provider?: string;
  error?: string;
  sentAt?: string;
}

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatInr(val: unknown): string {
  const num = Number(val || 0);
  if (!Number.isFinite(num)) return '₹0.00';
  return `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatIndianE164Phone(phone?: string | null): string | null {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 10 && /^[6-9]/.test(digits)) {
    return `+91${digits}`;
  }
  if (digits.length === 12 && digits.startsWith('91')) {
    return `+${digits}`;
  }
  if (digits.length >= 10) {
    return `+91${digits.slice(-10)}`;
  }
  return null;
}

export function buildCustomOrderPayUrl(order: any, publicOrigin?: string): string {
  const link = String(order?.paymentLink || '').trim();
  const cleanOrigin = (
    publicOrigin ||
    process.env.APP_URL ||
    process.env.FRONTEND_URL ||
    'https://nexra3d.in'
  )
    .trim()
    .replace(/\/$/, '');

  if (/^https?:\/\//i.test(link)) {
    return link;
  }
  return `${cleanOrigin}/custom-pay/${encodeURIComponent(String(order?.id || ''))}`;
}

export function buildCustomOrderSmsMessage(order: any, publicOrigin?: string): string {
  const customerName = String(order?.customerName || 'Customer').trim();
  const orderId = String(order?.id || '');
  const finalAmountNum = Number(order?.finalPayableAmount ?? order?.amount ?? 0);
  const finalAmountStr = finalAmountNum.toLocaleString('en-IN', {
    minimumFractionDigits: finalAmountNum % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2
  });
  const deliveryLabel =
    order?.deliveryType === 'HOME_DELIVERY' || order?.deliveryType === 'COURIER_DELIVERY'
      ? 'Home Delivery'
      : 'Store Pickup';
  const payUrl = buildCustomOrderPayUrl(order, publicOrigin);

  return [
    `Hello ${customerName},`,
    '',
    `Your custom order (${orderId}) from NEXRA 3D is ready for payment.`,
    '',
    `Amount Payable: ₹${finalAmountStr}`,
    `Delivery Method: ${deliveryLabel}`,
    '',
    `Pay Here: ${payUrl}`,
    'Scan the QR code sent in your email to complete payment.',
    '',
    'This payment link and QR code are valid for 1 hour.',
    '',
    'Need help? Contact NEXRA 3D.'
  ].join('\n');
}

export function buildCustomOrderEmailHtml(order: any, publicOrigin?: string): string {
  const cleanOrigin = (
    publicOrigin ||
    process.env.APP_URL ||
    process.env.FRONTEND_URL ||
    'https://nexra3d.in'
  )
    .trim()
    .replace(/\/$/, '');

  const logoUrl = `${cleanOrigin}/assets/aistudio/Nexra_3D_logo_68e61069.jpeg`;
  const payUrl = buildCustomOrderPayUrl(order, cleanOrigin);
  const qrEndpointUrl = `${cleanOrigin}/api/custom-orders/${encodeURIComponent(String(order?.id || ''))}/qr.png`;
  const qrImgSrc =
    order?.qrImageUrl && /^https?:\/\//i.test(String(order.qrImageUrl))
      ? String(order.qrImageUrl)
      : qrEndpointUrl;

  const isHomeDelivery =
    order?.deliveryType === 'HOME_DELIVERY' || order?.deliveryType === 'COURIER_DELIVERY';
  const deliveryLabel = isHomeDelivery ? 'Home Delivery (Delhivery Courier)' : 'Store Pickup (Pragati Nagar Studio)';

  const orderDate = order?.createdAt
    ? new Date(order.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
    : new Date().toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  const expiryText = order?.expiresAt
    ? new Date(order.expiresAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })
    : '1 hour from creation';

  const qty = Math.max(1, Number(order?.quantity ?? 1) || 1);
  const productSubtotal = Number(order?.productSubtotal ?? order?.amount ?? 0);
  const unitPrice = Number(order?.unitPrice ?? productSubtotal / qty);
  const discountAmount = Number(order?.discountAmount ?? 0);
  const deliveryCharges = isHomeDelivery ? Number(order?.deliveryCharges ?? 0) : 0;
  const taxableAmount = Number(order?.taxableAmount ?? Math.max(0, Number(order?.amount || 0) - Number(order?.totalGstAmount || 0)));
  const cgstAmount = Number(order?.cgstAmount ?? 0);
  const sgstAmount = Number(order?.sgstAmount ?? 0);
  const igstAmount = Number(order?.igstAmount ?? 0);
  const totalGstAmount = Number(order?.totalGstAmount ?? (cgstAmount + sgstAmount + igstAmount));
  const gstRate = Number(order?.gstRate ?? 0);
  const finalPayable = Number(order?.finalPayableAmount ?? order?.amount ?? 0);
  const isIntraState = cgstAmount > 0 || sgstAmount > 0 || igstAmount === 0;

  const addressLines = isHomeDelivery
    ? [
        order?.deliveryAddressLine1,
        order?.deliveryAddressLine2,
        order?.deliveryLandmark ? `Landmark: ${order.deliveryLandmark}` : null,
        [order?.deliveryCity, order?.deliveryState, order?.deliveryPincode].filter(Boolean).join(', ')
      ]
        .filter(Boolean)
        .map((line) => escapeHtml(line))
        .join('<br/>')
    : 'Flat No - 202, Road No 10, ALEAP Industrial Area, Pragati Nagar, Hyderabad - 500090, Telangana';

  return `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Arial, sans-serif; max-width: 640px; margin: 0 auto; background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 16px; overflow: hidden;">
      <div style="background-color: #0f172a; padding: 24px; text-align: center; border-bottom: 4px solid #6366f1;">
        <img src="${escapeHtml(logoUrl)}" alt="NEXRA 3D" style="height: 48px; width: auto; border-radius: 8px; margin-bottom: 10px; background: #ffffff; padding: 4px;" />
        <h1 style="margin: 0; color: #ffffff; font-size: 20px; font-weight: 800; letter-spacing: 0.4px;">NEXRA 3D — Custom Order Payment Request</h1>
        <p style="margin: 6px 0 0 0; color: #94a3b8; font-size: 13px;">Order ID: <strong style="color: #e2e8f0;">${escapeHtml(order?.id)}</strong> • ${escapeHtml(orderDate)}</p>
      </div>

      <div style="padding: 24px; color: #1e293b; font-size: 14px; line-height: 1.55;">
        <p style="margin: 0 0 14px 0;">Hello <strong>${escapeHtml(order?.customerName || 'Customer')}</strong>,</p>
        <p style="margin: 0 0 18px 0; color: #475569;">
          Your custom 3D printing order from <strong>NEXRA 3D</strong> has been prepared and is ready for payment. Please review your order summary and complete payment using the QR code or payment button below.
        </p>

        <div style="background-color: #fffbeb; border: 1px solid #fcd34d; border-radius: 10px; padding: 12px 14px; margin-bottom: 18px; color: #92400e; font-size: 13px;">
          <strong>1-Hour QR Validity Notice:</strong> This Cashfree payment QR code and payment link are valid for <strong>1 hour</strong> (Expires: <strong>${escapeHtml(expiryText)}</strong>).
        </div>

        <table style="width: 100%; border-collapse: collapse; margin-bottom: 18px; font-size: 13px; border: 1px solid #e2e8f0;">
          <thead>
            <tr style="background-color: #f8fafc; border-bottom: 1px solid #e2e8f0;">
              <th style="padding: 10px 12px; text-align: left; color: #475569;">Item Details</th>
              <th style="padding: 10px 12px; text-align: center; color: #475569;">Qty</th>
              <th style="padding: 10px 12px; text-align: right; color: #475569;">Unit Price</th>
              <th style="padding: 10px 12px; text-align: right; color: #475569;">Subtotal</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td style="padding: 10px 12px; vertical-align: top;">
                <div style="font-weight: 700; color: #0f172a;">${escapeHtml(order?.customOrderName || order?.description || 'Custom 3D Print Order')}</div>
                ${order?.description ? `<div style="font-size: 12px; color: #64748b; margin-top: 3px;">${escapeHtml(order.description)}</div>` : ''}
              </td>
              <td style="padding: 10px 12px; text-align: center; font-weight: 700;">${qty}</td>
              <td style="padding: 10px 12px; text-align: right;">${formatInr(unitPrice)}</td>
              <td style="padding: 10px 12px; text-align: right; font-weight: 700;">${formatInr(productSubtotal)}</td>
            </tr>
          </tbody>
        </table>

        <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; margin-bottom: 18px; font-size: 13px;">
          <div style="font-weight: 700; color: #0f172a; margin-bottom: 6px;">Delivery Information</div>
          <div><strong>Method:</strong> ${escapeHtml(deliveryLabel)}</div>
          <div style="margin-top: 4px; color: #475569;"><strong>${isHomeDelivery ? 'Delivery Address' : 'Studio Pickup Address'}:</strong><br/>${addressLines}</div>
        </div>

        <div style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 10px; padding: 14px; margin-bottom: 20px; font-size: 13px;">
          <div style="font-weight: 700; color: #0f172a; margin-bottom: 8px;">Tax & Payment Summary</div>
          <table style="width: 100%; border-collapse: collapse;">
            <tr>
              <td style="padding: 4px 0; color: #64748b;">Product Subtotal (${order?.gstMode === 'INCLUSIVE' ? 'GST Incl.' : 'GST Excl.'}):</td>
              <td style="padding: 4px 0; text-align: right; font-weight: 600;">${formatInr(productSubtotal)}</td>
            </tr>
            ${discountAmount > 0 ? `
            <tr>
              <td style="padding: 4px 0; color: #059669;">Discount:</td>
              <td style="padding: 4px 0; text-align: right; font-weight: 600; color: #059669;">-${formatInr(discountAmount)}</td>
            </tr>` : ''}
            <tr>
              <td style="padding: 4px 0; color: #64748b;">Delivery Charges:</td>
              <td style="padding: 4px 0; text-align: right; font-weight: 600;">${deliveryCharges === 0 ? '₹0.00' : formatInr(deliveryCharges)}</td>
            </tr>
            <tr>
              <td style="padding: 4px 0; color: #64748b;">Taxable Amount:</td>
              <td style="padding: 4px 0; text-align: right; font-weight: 600;">${formatInr(taxableAmount)}</td>
            </tr>
            ${isIntraState ? `
            <tr>
              <td style="padding: 4px 0; color: #64748b;">CGST (${(gstRate / 2).toFixed(gstRate % 2 === 0 ? 0 : 1)}%):</td>
              <td style="padding: 4px 0; text-align: right;">${formatInr(cgstAmount)}</td>
            </tr>
            <tr>
              <td style="padding: 4px 0; color: #64748b;">SGST (${(gstRate / 2).toFixed(gstRate % 2 === 0 ? 0 : 1)}%):</td>
              <td style="padding: 4px 0; text-align: right;">${formatInr(sgstAmount)}</td>
            </tr>` : `
            <tr>
              <td style="padding: 4px 0; color: #64748b;">IGST (${gstRate}%):</td>
              <td style="padding: 4px 0; text-align: right;">${formatInr(igstAmount)}</td>
            </tr>`}
            <tr>
              <td style="padding: 4px 0; color: #64748b;">Total GST (Place of Supply: ${escapeHtml(order?.placeOfSupplyState || 'Telangana')}):</td>
              <td style="padding: 4px 0; text-align: right; font-weight: 600;">${formatInr(totalGstAmount)}</td>
            </tr>
            <tr style="border-top: 2px solid #cbd5e1;">
              <td style="padding: 10px 0 0 0; font-size: 15px; font-weight: 800; color: #0f172a;">Final Payable Amount:</td>
              <td style="padding: 10px 0 0 0; text-align: right; font-size: 18px; font-weight: 900; color: #4f46e5;">${formatInr(finalPayable)}</td>
            </tr>
          </table>
        </div>

        <div style="text-align: center; background-color: #ffffff; border: 2px dashed #c7d2fe; border-radius: 14px; padding: 20px; margin-bottom: 18px;">
          <div style="font-weight: 800; color: #0f172a; margin-bottom: 10px;">Scan Dynamic Cashfree UPI QR Code</div>
          <img src="${escapeHtml(qrImgSrc)}" alt="Cashfree Payment QR Code" style="width: 210px; height: 210px; object-fit: contain; border: 1px solid #e2e8f0; border-radius: 12px; padding: 8px; background: #ffffff;" />
          <div style="margin-top: 16px;">
            <a href="${escapeHtml(payUrl)}" style="display: inline-block; background-color: #4f46e5; color: #ffffff; text-decoration: none; font-weight: 800; font-size: 14px; padding: 12px 28px; border-radius: 10px;">Pay Now (${formatInr(finalPayable)})</a>
          </div>
          <div style="margin-top: 12px; font-size: 11px; color: #64748b; word-break: break-all;">
            Or copy payment link:<br/>
            <a href="${escapeHtml(payUrl)}" style="color: #4f46e5;">${escapeHtml(payUrl)}</a>
          </div>
        </div>

        <div style="font-size: 11px; color: #64748b; text-align: center; border-top: 1px solid #e2e8f0; padding-top: 14px;">
          <p style="margin: 0 0 4px 0;"><strong>NEXRA 3D</strong> • Flat No - 202, Road No 10, ALEAP Industrial Area, Pragati Nagar, Hyderabad - 500090</p>
          <p style="margin: 0 0 4px 0;">Support: +91 8886149998 / +91 8886159998 • nexra3d@gmail.com</p>
          <p style="margin: 6px 0 0 0; font-style: italic;">Note: This is an automated order confirmation and payment request summary, not a GST tax invoice.</p>
        </div>
      </div>
    </div>
  `;
}

export async function sendCustomOrderConfirmationEmail(
  order: any,
  publicOrigin?: string
): Promise<NotificationAttemptResult> {
  const email = cleanNormalizeEmail(String(order?.email || ''));
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return {
      success: false,
      status: 'FAILED',
      provider: 'Resend',
      error: 'Customer email address is missing or invalid.'
    };
  }

  const subject = `NEXRA 3D Custom Order ${order.id} — Payment Request (₹${Number(order.finalPayableAmount ?? order.amount ?? 0).toLocaleString('en-IN')})`;
  const html = buildCustomOrderEmailHtml(order, publicOrigin);
  const res: any = await sendEmail({
    to: email,
    subject,
    html,
    text: buildCustomOrderSmsMessage(order, publicOrigin)
  });

  if (res?.success) {
    return {
      success: true,
      status: 'SENT',
      messageId: res.id || undefined,
      provider: res.provider || 'Resend',
      sentAt: new Date().toISOString()
    };
  }

  return {
    success: false,
    status: 'FAILED',
    provider: res?.provider || 'Resend',
    error: res?.error || 'Failed to dispatch customer email.'
  };
}

export async function sendCustomOrderSmsOrWhatsapp(
  order: any,
  publicOrigin?: string
): Promise<NotificationAttemptResult> {
  const e164Phone = formatIndianE164Phone(order?.phone);
  if (!e164Phone) {
    return {
      success: false,
      status: 'FAILED',
      error: 'Valid 10-digit customer mobile number is required.'
    };
  }

  const strictProd = process.env.NODE_ENV === 'production' && !process.env.VITEST;
  const messageBody = buildCustomOrderSmsMessage(order, publicOrigin);
  const payUrl = buildCustomOrderPayUrl(order, publicOrigin);
  const customerName = String(order?.customerName || 'Customer').trim();
  const orderId = String(order?.id || '');
  const finalAmountNum = Number(order?.finalPayableAmount ?? order?.amount ?? 0);
  const finalAmountStr = finalAmountNum.toLocaleString('en-IN', {
    minimumFractionDigits: finalAmountNum % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2
  });
  const deliveryLabel =
    order?.deliveryType === 'HOME_DELIVERY' || order?.deliveryType === 'COURIER_DELIVERY'
      ? 'Home Delivery'
      : 'Store Pickup';
  const explicitProvider = String(process.env.CUSTOM_ORDER_MESSAGE_PROVIDER || '').trim().toUpperCase();

  // Option 1: Meta WhatsApp Cloud API (requires approved template for business-initiated messages in production)
  const waToken = (process.env.WHATSAPP_CLOUD_ACCESS_TOKEN || '').trim();
  const waPhoneNumberId = (process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID || '').trim();
  const waApiVersion = (process.env.WHATSAPP_CLOUD_API_VERSION || 'v19.0').trim();
  const waTemplateName = (process.env.WHATSAPP_CLOUD_TEMPLATE_NAME || '').trim();
  const waTemplateLang = (process.env.WHATSAPP_CLOUD_TEMPLATE_LANG || 'en').trim();
  const waAllowFreeform = process.env.WHATSAPP_CLOUD_ALLOW_FREEFORM === 'true';

  if ((explicitProvider === 'WHATSAPP_CLOUD' || (!explicitProvider && waToken && waPhoneNumberId)) && waToken && waPhoneNumberId) {
    if (strictProd && !waTemplateName && !waAllowFreeform) {
      return {
        success: false,
        status: 'FAILED',
        provider: 'WhatsApp Cloud API',
        error:
          'WHATSAPP_CLOUD_TEMPLATE_NAME is required in production because Meta requires pre-approved templates for business-initiated WhatsApp messages.'
      };
    }

    try {
      const recipientDigits = e164Phone.replace(/^\+/, '');
      const waPayload = waTemplateName
        ? {
            messaging_product: 'whatsapp',
            to: recipientDigits,
            type: 'template',
            template: {
              name: waTemplateName,
              language: { code: waTemplateLang },
              components: [
                {
                  type: 'body',
                  parameters: [
                    { type: 'text', text: customerName },
                    { type: 'text', text: orderId },
                    { type: 'text', text: `₹${finalAmountStr}` },
                    { type: 'text', text: deliveryLabel },
                    { type: 'text', text: payUrl }
                  ]
                }
              ]
            }
          }
        : {
            messaging_product: 'whatsapp',
            to: recipientDigits,
            type: 'text',
            text: { preview_url: true, body: messageBody }
          };

      const res = await fetch(
        `https://graph.facebook.com/${encodeURIComponent(waApiVersion)}/${encodeURIComponent(waPhoneNumberId)}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${waToken}`,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify(waPayload),
          signal: AbortSignal.timeout(8000)
        }
      );
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.messages?.[0]?.id) {
        return {
          success: true,
          status: 'SENT',
          provider: 'WhatsApp Cloud API',
          messageId: String(data.messages[0].id),
          sentAt: new Date().toISOString()
        };
      }
      return {
        success: false,
        status: 'FAILED',
        provider: 'WhatsApp Cloud API',
        error: data?.error?.message || `WhatsApp Cloud API HTTP ${res.status}`
      };
    } catch (err: any) {
      return {
        success: false,
        status: 'FAILED',
        provider: 'WhatsApp Cloud API',
        error: err?.message || 'WhatsApp Cloud request failed.'
      };
    }
  }

  // Option 2: Twilio WhatsApp (supports approved ContentSid templates) or Twilio SMS
  const twilioSid = (process.env.TWILIO_ACCOUNT_SID || '').trim();
  const twilioToken = (process.env.TWILIO_AUTH_TOKEN || '').trim();
  const twilioWaFrom = (process.env.TWILIO_WHATSAPP_FROM || '').trim();
  const twilioSmsFrom = (process.env.TWILIO_SMS_FROM || process.env.TWILIO_PHONE_NUMBER || '').trim();
  const twilioContentSid = (process.env.TWILIO_CONTENT_SID || '').trim();

  if (twilioSid && twilioToken && (twilioWaFrom || twilioSmsFrom)) {
    const useWhatsapp = explicitProvider === 'TWILIO_WHATSAPP' || (!explicitProvider && Boolean(twilioWaFrom));
    const fromNumber = useWhatsapp
      ? (twilioWaFrom.startsWith('whatsapp:') ? twilioWaFrom : `whatsapp:${twilioWaFrom}`)
      : twilioSmsFrom;
    const toNumber = useWhatsapp ? `whatsapp:${e164Phone}` : e164Phone;
    const providerLabel = useWhatsapp ? 'Twilio WhatsApp' : 'Twilio SMS';

    try {
      const form = new URLSearchParams();
      form.append('From', fromNumber);
      form.append('To', toNumber);
      if (useWhatsapp && twilioContentSid) {
        form.append('ContentSid', twilioContentSid);
        form.append(
          'ContentVariables',
          JSON.stringify({
            '1': customerName,
            '2': orderId,
            '3': `₹${finalAmountStr}`,
            '4': deliveryLabel,
            '5': payUrl
          })
        );
      } else {
        form.append('Body', messageBody);
      }

      const authHeader = Buffer.from(`${twilioSid}:${twilioToken}`).toString('base64');
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(twilioSid)}/Messages.json`,
        {
          method: 'POST',
          headers: {
            Authorization: `Basic ${authHeader}`,
            'Content-Type': 'application/x-www-form-urlencoded'
          },
          body: form.toString(),
          signal: AbortSignal.timeout(8000)
        }
      );
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.sid) {
        const twilioStatus = String(data.status || '').toLowerCase();
        return {
          success: true,
          status: twilioStatus === 'delivered' ? 'DELIVERED' : 'SENT',
          provider: providerLabel,
          messageId: String(data.sid),
          sentAt: new Date().toISOString()
        };
      }
      return {
        success: false,
        status: 'FAILED',
        provider: providerLabel,
        error: data?.message || `Twilio HTTP ${res.status}`
      };
    } catch (err: any) {
      return {
        success: false,
        status: 'FAILED',
        provider: providerLabel,
        error: err?.message || 'Twilio request failed.'
      };
    }
  }

  // Option 3: MSG91 SMS (India TRAI DLT Flow v5 template required in production)
  const msg91Key = (process.env.MSG91_AUTH_KEY || '').trim();
  const msg91Sender = (process.env.MSG91_SENDER_ID || 'NEXRA3').trim();
  if (msg91Key) {
    const templateId = (process.env.MSG91_TEMPLATE_ID || '').trim();
    if (strictProd && !templateId) {
      return {
        success: false,
        status: 'FAILED',
        provider: 'MSG91 SMS',
        error:
          'MSG91_TEMPLATE_ID (DLT-registered Flow template ID) is required in production for Indian transactional SMS delivery.'
      };
    }

    try {
      const cleanMobile = e164Phone.replace(/^\+/, '');
      const url = templateId
        ? 'https://control.msg91.com/api/v5/flow/'
        : 'https://api.msg91.com/api/v2/sendsms';

      const bodyPayload = templateId
        ? {
            template_id: templateId,
            sender: msg91Sender,
            short_url: '0',
            mobiles: cleanMobile,
            var1: customerName,
            var2: orderId,
            var3: String(finalAmountNum),
            var4: payUrl
          }
        : {
            sender: msg91Sender,
            route: '4',
            country: '91',
            sms: [{ message: messageBody, to: [cleanMobile.slice(-10)] }]
          };

      const res = await fetch(url, {
        method: 'POST',
        headers: {
          authkey: msg91Key,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(bodyPayload),
        signal: AbortSignal.timeout(8000)
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && (data?.type === 'success' || data?.request_id)) {
        return {
          success: true,
          status: 'SENT',
          provider: 'MSG91 SMS',
          messageId: String(data?.request_id || data?.message || 'msg91_sent'),
          sentAt: new Date().toISOString()
        };
      }
      return {
        success: false,
        status: 'FAILED',
        provider: 'MSG91 SMS',
        error: data?.message || `MSG91 HTTP ${res.status}`
      };
    } catch (err: any) {
      return {
        success: false,
        status: 'FAILED',
        provider: 'MSG91 SMS',
        error: err?.message || 'MSG91 request failed.'
      };
    }
  }

  return {
    success: false,
    status: 'FAILED',
    provider: 'UNCONFIGURED',
    error:
      'SMS/WhatsApp provider is not configured (set WHATSAPP_CLOUD_ACCESS_TOKEN + WHATSAPP_CLOUD_PHONE_NUMBER_ID, TWILIO_ACCOUNT_SID + TWILIO_AUTH_TOKEN, or MSG91_AUTH_KEY).'
  };
}

