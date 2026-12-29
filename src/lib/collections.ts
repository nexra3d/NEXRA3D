import { randomUUID } from 'node:crypto';
import { prisma, cleanPrismaCustomOrderData } from './prisma';
import { rupeesToPaise } from './gst';
import { generateCashfreeCustomOrderQr, getCashfreeConfig, getCashfreeHeaders, getCashfreeOrderSession, terminateCashfreeOrder } from './cashfree';
import PDFDocument from 'pdfkit';

export const advancesEnabled = () => process.env.CUSTOM_ORDER_ADVANCE_PAYMENTS_ENABLED === 'true';
export const managed = (order: any) => String(order?.cashfreeOrderId || '').startsWith('cf_nxpay_');
export const newReference = () => 'cf_nxpay_' + randomUUID().replaceAll('-', '');
const hour = 3600000;
const value = (order: any) => rupeesToPaise(order.finalPayableAmount ?? order.amount);
const open = (a: any) => ['RESERVED', 'ACTIVE'].includes(a.status);
const expired = (a: any) => new Date(a.expiresAt).getTime() <= Date.now();

function hundredths(input: unknown) {
  const text = String(input ?? '');
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(text)) return 0;
  const [units, fraction = ''] = text.split('.');
  return Number(units) * 100 + Number(fraction.padEnd(2, '0'));
}

export function advancePaise(plan: any, total: number) {
  if (!plan || plan.type === 'FULL') return 0;
  const n = hundredths(plan.value);
  const amount = plan.type === 'FIXED' ? n : plan.type === 'PERCENT' && n < 10000
    ? Math.floor((total * n + 5000) / 10000) : 0;
  if (amount < 100 || total - amount < 100) throw new Error('Advance and remaining balance must each be at least INR 1.');
  return amount;
}

// Production serializes across processes with a PostgreSQL row lock. Test memory
// transactions have no row locks, so queue their callbacks within the worker.
let queue = Promise.resolve();
async function locked(id: string, fn: (tx: any, order: any) => Promise<any>) {
  const run = () => prisma.$transaction(async (tx: any) => {
    if (tx !== prisma) await tx.$queryRaw`SELECT id FROM custom_orders WHERE id = ${id} FOR UPDATE`;
    const order = await tx.customOrder.findUnique({ where: { id } });
    if (!managed(order)) throw new Error('Order does not use the payment ledger');
    return fn(tx, order);
  }, { isolationLevel: 'ReadCommitted' });
  if (process.env.NODE_ENV !== 'test') return run();
  const result = queue.then(run);
  queue = result.then(() => {}, () => {});
  return result;
}

export async function ledgers(orders: any[], tx?: any): Promise<Map<string, any>> {
  const ids = orders.filter(managed).map(o => o.id);
  if (!ids.length) return new Map();
  if (!tx) return prisma.$transaction(t => ledgers(orders, t), { isolationLevel: 'RepeatableRead' });
  const attempts = await tx.collectionAttempt.findMany({ where: { customOrderId: { in: ids } }, orderBy: { createdAt: 'asc' } });
  const receipts = await tx.collectionReceipt.findMany({
    select: { id: true, attemptId: true, verifiedPaise: true, source: true, paidAt: true, recordedAt: true, review: true },
    where: { attemptId: { in: attempts.map((a: any) => a.id) } }, orderBy: { recordedAt: 'asc' } });
  const byAttempt = new Map<string, any[]>();
  for (const r of receipts) {
    const list = byAttempt.get(r.attemptId) || [];
    list.push({ id: r.id, attemptId: r.attemptId, verifiedPaise: Number(r.verifiedPaise),
      source: r.source, paidAt: r.paidAt, recordedAt: r.recordedAt, review: r.review });
    byAttempt.set(r.attemptId, list);
  }
  const byOrder = new Map<string, any[]>();
  for (const attempt of attempts) {
    const list = byOrder.get(attempt.customOrderId) || [];
    list.push(attempt);
    byOrder.set(attempt.customOrderId, list);
  }
  const result = new Map();
  for (const order of orders.filter(managed)) {
    const history = (byOrder.get(order.id) || []).map((a: any) => ({
      ...a, status: open(a) && expired(a) ? 'EXPIRED' : a.status, storedStatus: a.status, requestedPaise: Number(a.requestedPaise), receipts: byAttempt.get(a.id) || []
    }));
    const payments = history.flatMap((a: any) => a.receipts)
      .sort((a: any, b: any) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime());
    const received = payments.reduce((sum: number, r: any) => sum + r.verifiedPaise, 0);
    const balance = Math.max(0, value(order) - received);
    const current = history.find((a: any) => open(a) && !expired(a));
    const request = order.paymentStatus !== 'CANCELLED' && current?.cashfreeOrderId === order.cashfreeOrderId && current?.status === 'ACTIVE' && current.requestedPaise <= balance ? current.requestedPaise : 0;
    result.set(order.id, { history, payments, received, balance, request, reserved: !!current, excess: Math.max(0, received - value(order)) });
  }
  return result;
}

export async function withLedger(order: any) {
  if (!managed(order)) return order;
  return { ...order, ledger: (await ledgers([order])).get(order.id) };
}

export function financials(orders: any[], books: Map<string, any>) {
  let booked = 0, collected = 0, outstanding = 0, partial = 0, excess = 0;
  for (const order of orders) {
    const ledger = books.get(order.id);
    const received = ledger?.received ?? (order.paymentStatus === 'PAID' ? value(order) : 0);
    collected += received;
    excess += ledger?.excess ?? 0;
    if (order.paymentStatus === 'PARTIALLY_PAID') partial++;
    if (order.paymentStatus !== 'CANCELLED') {
      booked += value(order);
      outstanding += Math.max(0, value(order) - received);
    }
  }
  return { booked: booked / 100, collected: collected / 100, outstanding: outstanding / 100, partial, excess: excess / 100 };
}

export async function cancelCollection(id: string) {
  return locked(id, async (tx, order) => {
    const ledger = (await ledgers([order], tx)).get(id);
    if (ledger.received || ledger.reserved) throw new Error('Only unpaid orders without a live QR can be cancelled.');
    return tx.customOrder.update({ where: { id }, data: { paymentStatus: 'CANCELLED', qrImageUrl: null, paymentLink: null } });
  });
}

function reservation(customOrderId: string, cashfreeOrderId: string, requestedPaise: number, kind: string) {
  const now = new Date();
  return { id: randomUUID(), customOrderId, requestedPaise, cashfreeOrderId, kind,
    status: 'RESERVED', createdAt: now, expiresAt: new Date(now.getTime() + hour) };
}

// The first order and its claim must survive (or roll back) together.
export async function claimAdvance(data: any, requestedPaise: number) {
  if (!advancesEnabled()) throw new Error('Advance payments disabled');
  const attempt = reservation(data.id, data.cashfreeOrderId, requestedPaise, 'ADVANCE');
  return prisma.$transaction(async tx => {
    const order = await tx.customOrder.create({ data: cleanPrismaCustomOrderData({
      ...data, expiresAt: attempt.expiresAt, paymentStatus: 'AWAITING_PAYMENT'
    }) });
    await tx.collectionAttempt.create({ data: attempt });
    return { order, attempt };
  });
}

export async function requestCollection(id: string, origin: string, input: unknown, expectedReference: string, expectedReceived?: number) {
  if (!advancesEnabled()) throw new Error('Advance payments disabled');
  const { order, attempt } = await locked(id, async (tx, order) => {
    const ledger = (await ledgers([order], tx)).get(id);
    if (expectedReference !== order.cashfreeOrderId || (expectedReceived !== undefined && expectedReceived !== ledger.received)) throw new Error('Request changed. Refresh before retrying.');
    if (ledger.reserved || !ledger.balance || ['CANCELLED', 'PAID'].includes(order.paymentStatus))
      throw new Error('An active request exists or this order is closed.');
    if (!ledger.history.length) throw new Error('Invalid request sequence');
    for (const a of ledger.history.filter((item: any) => ['ACTIVE','RESERVED'].includes(item.storedStatus))) {
      await tx.collectionAttempt.update({ where: { id: a.id }, data: { status: 'EXPIRED' } });
    }
    const requestedPaise = input == null ? ledger.balance : hundredths(input);
    if (requestedPaise < 100 || requestedPaise > ledger.balance || (requestedPaise < ledger.balance && ledger.balance - requestedPaise < 100))
      throw new Error('Invalid request or remaining balance below INR 1.');
    const cashfreeOrderId = newReference();
    const attempt = await tx.collectionAttempt.create({ data: reservation(id, cashfreeOrderId, requestedPaise,
      requestedPaise === ledger.balance ? 'BALANCE' : ledger.received ? 'PARTIAL' : 'ADVANCE') });
    await tx.customOrder.update({ where: { id }, data: { cashfreeOrderId, expiresAt: attempt.expiresAt, qrImageUrl: null, paymentLink: null,
      paymentStatus: ledger.received ? 'PARTIALLY_PAID' : 'AWAITING_PAYMENT' } });
    return { order, attempt };
  });
  return activateCollection({ order, attempt }, origin);
}

export async function activateCollection({ order, attempt }: { order: any; attempt: any }, origin: string) {
  const id = order.id;
  // A timeout may mean Cashfree accepted the request. Keep the reservation
  // until expiry even on failure so retries cannot create a competing charge.
  const qr = await generateCashfreeCustomOrderQr({
    orderDbId: id, amount: Number(attempt.requestedPaise) / 100, customerName: order.customerName,
    phone: order.phone, email: order.email, description: order.customOrderName, deliveryType: order.deliveryType,
    validityMinutes: 60, publicOrigin: origin,
    attempt: { reference: attempt.cashfreeOrderId, expiresAt: new Date(attempt.expiresAt) }
  });
  if (qr.orderId !== attempt.cashfreeOrderId) throw new Error('Unexpected Cashfree reference');
  const updated = await locked(id, async (tx, fresh) => {
    const a = await tx.collectionAttempt.findUnique({ where: { id: attempt.id } });
    if (a.status !== 'RESERVED' || expired(a)) return fresh;
    const { balance, received } = (await ledgers([fresh], tx)).get(id);
    if (Number(a.requestedPaise) > balance) return fresh;
    await tx.collectionAttempt.update({ where: { id: a.id }, data: { status: 'ACTIVE' } });
    return tx.customOrder.update({ where: { id }, data: {
      paymentStatus: received ? 'PARTIALLY_PAID' : 'AWAITING_PAYMENT',
      qrImageUrl: qr.qrImageUrl, paymentLink: qr.paymentLink, isSimulated: qr.isSimulated
    } });
  });
  const result = await withLedger(updated);
  if (!result.ledger.request && result.cashfreeOrderId === attempt.cashfreeOrderId && result.paymentStatus !== 'PAID') {
    if (getCashfreeConfig().isConfigured) await terminateCashfreeOrder(attempt.cashfreeOrderId);
    throw new Error('Balance changed during QR creation. Check the latest receipts before retrying.');
  }
  return result;
}

export async function settle(reference: string, payment: any, source: 'WEBHOOK' | 'CASHFREE_API') {
  const attempt = await prisma.$transaction(tx => tx.collectionAttempt.findUnique({ where: { cashfreeOrderId: reference } }));
  const id = String(payment?.cf_payment_id ?? '').trim();
  const amount = hundredths(payment?.payment_amount);
  const paidAt = new Date(payment?.payment_time || Date.now());
  if (!attempt || !id || id.length > 100 || payment.payment_status !== 'SUCCESS' || payment.payment_currency !== 'INR' ||
      !amount || amount !== Number(attempt.requestedPaise) || !Number.isFinite(paidAt.getTime()) ||
      (payment.order_id && payment.order_id !== reference)) return null;
  const result = await locked(attempt.customOrderId, async (tx, order) => {
    const previous = await tx.collectionReceipt.findUnique({ where: { id } });
    if (previous) return previous.attemptId === attempt.id ? order : null;
    const ledger = (await ledgers([order], tx)).get(order.id);
    const a = ledger.history.find((item: any) => item.id === attempt.id);
    const review = [expired(a) || !open(a) || order.paymentStatus === 'CANCELLED' ? 'LATE' : '',
      amount > ledger.balance ? 'EXCESS' : ''].filter(Boolean).join(',') || null;
    const receipt = { id, attemptId: a.id, verifiedPaise: amount, paidAt, source, review, recordedAt: new Date() };
    const pdf = await acknowledgement({ id: order.id, ledger }, receipt);
    await tx.collectionReceipt.create({ data: { ...receipt, acknowledgement: pdf.toString('base64') } });
    await tx.collectionAttempt.update({ where: { id: a.id }, data: { status: 'VERIFIED' } });
    if (['CANCELLED', 'PAID'].includes(order.paymentStatus)) return order;
    const full = amount >= ledger.balance;
    // Persist the invoice job with settlement. A crash before the immediate
    // worker runs leaves a durable claim for the existing retry processor.
    if (full) await tx.invoiceGenerationJob.upsert({
      where: { customOrderId: order.id }, update: {},
      create: { jobType: 'CUSTOM_ORDER_INVOICE', customOrderId: order.id, trigger: 'PAYMENT_VERIFIED',
        paymentReference: id, status: 'PENDING', attempts: 0, maxAttempts: 5, nextRetryAt: new Date() }
    });
    const clear = full || order.cashfreeOrderId === reference || ledger.request > ledger.balance - amount;
    return tx.customOrder.update({ where: { id: order.id }, data: {
      paymentStatus: full ? 'PAID' : 'PARTIALLY_PAID',
      ...(full ? { paidAt, cashfreePaymentId: id, paymentVerificationSource: 'CASHFREE_VERIFIED' } : {}),
      ...(clear ? { qrImageUrl: null, paymentLink: null } : {})
    } });
  });
  // A late receipt may make an already distributed replacement QR too large.
  // Never hold the row lock over a network call or reverse a verified receipt.
  if (result && result.cashfreeOrderId !== reference && !result.paymentLink && getCashfreeConfig().isConfigured) {
    const ok = await terminateCashfreeOrder(result.cashfreeOrderId);
    if (!ok) console.error('Review outstanding Cashfree request', result.cashfreeOrderId);
  }
  return result;
}

export async function reconcile(order: any, beforeReplacement = false) {
  const cfg = getCashfreeConfig();
  if (!cfg.isConfigured) {
    if (process.env.NODE_ENV === 'test') return order;
    throw new Error('Cashfree verification unavailable');
  }
  const reference = order.cashfreeOrderId;
  const response = await fetch(cfg.baseUrl + '/orders/' + encodeURIComponent(reference) + '/payments', { headers: getCashfreeHeaders(cfg), signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('Cashfree verification unavailable');
  for (const p of await response.json() as any[]) {
    if (p.payment_status === 'SUCCESS') {
      const result = await settle(reference, p, 'CASHFREE_API');
      if (!result) throw new Error('Cashfree payment requires reconciliation');
      order = result;
    }
  }
  if (beforeReplacement && order.paymentStatus !== 'PAID') {
    const current = await getCashfreeOrderSession(reference);
    if (!current || current.orderId !== reference || !['PAID', 'EXPIRED', 'CANCELLED', 'TERMINATED'].includes(current.orderStatus))
      throw new Error('Previous Cashfree request is still active or could not be verified.');
    if (current.orderStatus === 'PAID') {
      const { ledger } = await withLedger(order);
      if (!ledger.history.some((a: any) => a.cashfreeOrderId === reference && a.receipts.length))
        throw new Error('Cashfree settlement is pending verification.');
    }
  }
  return order;
}

export function acknowledgement(order: any, receipt: any, sample = false): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 48 });
    const chunks: Buffer[] = [];
    doc.on('data', c => chunks.push(c)).on('error', reject).on('end', () => resolve(Buffer.concat(chunks)));
    doc.rect(0, 0, 596, 145).fill('#142341');
    doc.fillColor('#96d5ff').font('Helvetica-Bold').fontSize(16).text('NEXRA 3D', 48, 40);
    doc.fillColor('white').fontSize(24).text('Payment acknowledgement', 48, 79);
    doc.fontSize(11).text('NOT A TAX INVOICE', 48, 113);
    doc.fillColor('#184683').fontSize(32).text('INR ' + (receipt.verifiedPaise / 100).toFixed(2), 48, 190);
    const attempt = order.ledger.history.find((a: any) => a.id === receipt.attemptId);
    const rows = [['Custom order', order.id], ['Payment type', attempt.kind], ['Cashfree payment', receipt.id],
      ['Cashfree order', attempt.cashfreeOrderId], ['Payment time (UTC)', new Date(receipt.paidAt).toISOString()],
      ['Verification', receipt.source], ['Review', receipt.review || 'None']];
    rows.forEach(([label, text], i) => {
      const y = 265 + i * 46;
      doc.font('Helvetica').fontSize(11).fillColor('#516481').text(label, 48, y);
      doc.fillColor('#122345').text(String(text), 205, y, { width: 335 });
      doc.moveTo(48,y+25).lineTo(545,y+25).strokeColor('#dbe4f1').stroke();
    });
    doc.text('This acknowledges a verified receipt only. Keep this document for your records.', 48, 620);
    if (sample) doc.save().opacity(0.18).rotate(-32, { origin: [300,420] }).fontSize(56).text('SAMPLE', 175, 390).restore();
    doc.end();
  });
}
