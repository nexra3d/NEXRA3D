import { createHmac, timingSafeEqual } from 'node:crypto';
import { JWT_SECRET } from './authSecurity.js';

function sign(id: string, reference: string, expires: string) {
  return createHmac('sha256', JWT_SECRET).update(JSON.stringify(['custom-pay-v1', id, reference, expires])).digest('base64url');
}

// A checkout capability is scoped to a single order. Advance replacements
// rotate their reference. This capability must never authorize invoice access.
export function checkoutAccess(id: string, reference = '') {
  const expires = String(Date.now() + 24 * 3600000);
  return expires + '.' + sign(id, reference, expires);
}

export function checkoutReference(order: any) {
  return String(order.cashfreeOrderId || '').startsWith('cf_nxpay_') ? order.cashfreeOrderId : '';
}

export function validCheckoutAccess(order: any, token: unknown) {
  if (typeof token !== 'string' || !/^\d{13}\.[\w-]{43}$/.test(token)) return false;
  const [expires, mac] = token.split('.');
  return Number(expires) > Date.now() && timingSafeEqual(Buffer.from(mac), Buffer.from(sign(order.id, checkoutReference(order), expires)));
}
