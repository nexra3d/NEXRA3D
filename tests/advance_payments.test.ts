import { blockedCustomerIds, signUserToken } from '../src/lib/authSecurity';
import * as invoices from '../src/lib/invoices';
import { claimAndProcessInvoiceJob } from '../src/lib/invoiceJobs';
import { buildCustomOrderPayUrl } from '../src/lib/notifications';
import { checkoutAccess } from '../src/lib/customPayAccess';
import { beforeAll, expect, it, vi } from 'vitest';
import request from 'supertest';
import crypto from 'node:crypto';
import fs from 'node:fs';
import app from '../app';
import { createAdmin } from './accounts';
import { prisma } from '../src/lib/prisma';
import { advancePaise, acknowledgement, withLedger } from '../src/lib/collections';
import { generateInvoiceForCustomOrder, getInvoicePdfBuffer, updateCompanyGstSettings } from '../src/lib/invoices';

const base = '/api/admin/custom-orders';
let auth = '';
const get = (path: string) => request(app).get(path).set('Authorization', auth);
const post = (path: string, body: any) => request(app).post(base + path).set('Authorization', auth).send(body);
const orderById = async (id: string) => (await get(base + '/' + id).expect(200)).body;
const next = (id: string, amount?: number) => post('/' + id + '/collection', { amount });

beforeAll(async () => {
  process.env.CUSTOM_ORDER_ADVANCE_PAYMENTS_ENABLED = 'true';
  process.env.CASHFREE_WEBHOOK_SECRET = 'fixture-key';
  const admin = await createAdmin({ email: 'ledger@example.invalid', password: 'Secure123!', name: 'Ledger admin' });
  auth = 'Bearer ' + admin.body.token;
  await updateCompanyGstSettings({
    legalName: 'NEXRA 3D SAMPLE COMPANY', tradeName: 'NEXRA 3D', registrationType: 'REGULAR',
    gstin: '36AAMCV9555G1ZO', state: 'Telangana', stateCode: '36', addressLine1: 'Sample Road',
    city: 'Hyderabad', pincode: '500090', email: 'sample@example.invalid', invoicePrefix: 'DEMO',
    invoiceIssuanceTiming: 'ON_PAYMENT'
  });
});

async function create(name: string, type = 'FIXED', value = '3000') {
  const body = { customerName: 'Sample buyer', phone: '9000000001', email: 'buyer@example.invalid',
    customOrderName: name, quantity: 1, unitPrice: 10000, gstMode: 'INCLUSIVE', gstRate: 18,
    hsnSacCode: '39269099', deliveryType: 'STORE_PICKUP', sendNotifications: false, collection: { type, value } };
  const preview = await post('/preview', body).expect(200);
  const payload = { ...body, previewConfirmed: true, previewApprovalHash: preview.body.approvedPayloadHash };
  if (type !== 'FULL') await post('', { ...payload, collection: { type: 'FULL' } }).expect(400);
  const result = await post('', payload);
  expect(result.status, result.body.error).toBe(201);
  return result.body.customOrder;
}

function webhook(order: any, id: string, amount: number, currency = 'INR', key = 'fixture-key') {
  const timestamp = String(Date.now());
  const body = { type: 'PAYMENT_SUCCESS_WEBHOOK', data: {
    order: { order_id: order.cashfreeOrderId, order_currency: 'INR' },
    payment: { cf_payment_id: id, payment_status: 'SUCCESS', payment_amount: amount, payment_currency: currency,
      payment_time: new Date().toISOString() }
  } };
  const signature = crypto.createHmac('sha256', key).update(timestamp + JSON.stringify(body)).digest('base64');
  return request(app).post('/api/payments/cashfree/webhook').set('x-webhook-timestamp', timestamp)
    .set('x-webhook-signature', signature).send(body);
}

it('fails closed for creation while keeping full payments, prior receipts and verification available', async () => {
  const order = await create('Before pause');
  const id = order.id;
  try {
    delete process.env.CUSTOM_ORDER_ADVANCE_PAYMENTS_ENABLED;
    expect((await get(base + '?page=1')).body.advanceEnabled).toBe(false);
    await create('Full while paused', 'FULL');
    for (const value of ['false', '1', 'TRUE']) {
      process.env.CUSTOM_ORDER_ADVANCE_PAYMENTS_ENABLED = value;
      const body = { collection: { type: 'FIXED', value: 1000 } };
      await post('/preview', body).expect(403);
      await post('', body).expect(403);
      await next(id).expect(403);
      await post('/' + id + '/regenerate-qr', {}).expect(403);
    }
    await webhook(order, 'paused-receipt', 3000).expect(200);
    await post('/' + id + '/verify-status', {}).expect(200);
    expect((await orderById(id)).ledger.received).toBe(300000);
    await get(base + '/' + id + '/acknowledgements/paused-receipt').expect(200);
    await next(id).expect(403);
  } finally { process.env.CUSTOM_ORDER_ADVANCE_PAYMENTS_ENABLED = 'true'; }
});

it('enforces live admin identity, blocked accounts, checkout scope and private downloads', async () => {
  const first = await create('Authorization');
  const id = first.id;
  const guest = '/api/custom-orders/' + id;
  const freshLink = new URL(buildCustomOrderPayUrl({ ...first, paymentLink: 'https://offline.invalid/custom-pay/' + id }, 'https://offline.invalid'));
  await request(app).get(guest + '/checkout-session').set('X-Checkout-Access',freshLink.searchParams.get('access')!).expect(200);
  await request(app).get(guest + '/checkout-session').expect(404);
  await request(app).get(guest + '/qr.png').expect(404);
  await request(app).post(guest + '/verify-payment').expect(404);
  await request(app).get(guest + '/checkout-session').query({ access: checkoutAccess('unrelated') }).expect(404);
  await request(app).post(base + '/' + id + '/collection').expect(401);
  const users = [{ id:'other-buyer', role:'CUSTOMER' }, { id:blockedCustomerIds[0], role:'ADMIN' }] as const;
  for (const u of users) {
    const email = u.id + '@example.invalid';
    await prisma.user.create({ data: { ...u, email, password:'unused', name:'Synthetic', emailVerified:true } });
    const token = signUserToken({ userId:u.id, email, role:'ADMIN' });
    const header = 'Bearer ' + token;
    const denial = u.role === 'ADMIN' ? 401 : 403;
    await request(app).post(base + '/' + id + '/collection').set('Authorization',header).expect(denial);
    await request(app).get(base + '/' + id + '/acknowledgements/auth-1').set('Authorization',header).expect(denial);
  }
  await webhook(first,'auth-1',3000).expect(200);
  const last = (await next(id).expect(200)).body.customOrder;
  await request(app).get(guest + '/checkout-session').query({access: checkoutAccess(id, first.cashfreeOrderId)}).expect(404);
  await webhook(last,'auth-2',7000).expect(200);
  const session = await request(app).get(guest + '/checkout-session').query({ access: checkoutAccess(id,last.cashfreeOrderId) }).expect(200);
  expect(session.body.guestInvoiceDownloadUrl).toBeFalsy();
  const inv = await prisma.invoice.findUnique({where:{ customOrderId:id }});
  const authOther = 'Bearer ' + signUserToken({userId:'other-buyer',email:'other-buyer@example.invalid',role:'CUSTOMER'});
  await request(app).get('/api/invoices/' + inv!.id + '/pdf').set('Authorization',authOther).expect(403);
  await request(app).get(base + '/' + id + '/acknowledgements/auth-1').set('Authorization',authOther).expect(403);
});

it('keeps a timed-out provider reservation until reconciliation and accepts its verified payment', async () => {
  vi.stubEnv('CASHFREE_APP_ID','TEST-offline');
  vi.stubEnv('CASHFREE_SECRET_KEY','offline-key');
  vi.stubEnv('CASHFREE_ENV','SANDBOX');
  let reference = '';
  const provider = vi.spyOn(globalThis,'fetch').mockImplementation(async (_, init) => {
    reference = JSON.parse(String(init?.body)).order_id;
    throw Error('Synthetic response timeout');
  });
  try {
    const input = { customerName:'Offline',phone:'9000000011',customOrderName:'Timeout sample',quantity:1,
      unitPrice:10000,gstMode:'INCLUSIVE',gstRate:18,deliveryType:'STORE_PICKUP',sendNotifications:false,
      collection:{type:'FIXED',value:'3000'} };
    const preview = await post('/preview',input).expect(200);
    const payload = {...input,previewConfirmed:true,previewApprovalHash:preview.body.approvedPayloadHash};
    await post('',payload).expect(500);
    expect(reference).toMatch(/^cf_nxpay_/);
    const retried = (await post('',payload).expect(200)).body.customOrder;
    expect(retried.cashfreeOrderId).toBe(reference);
    expect(retried.ledger.reserved).toBe(true);
    await next(retried.id).expect(409);
    expect(provider).toHaveBeenCalledTimes(1);
    await webhook(retried,'timed-out',3000).expect(200);
    expect((await orderById(retried.id)).ledger.balance).toBe(700000);
  } finally { provider.mockRestore(); vi.unstubAllEnvs(); }
});

it('retains a paid order through invoice failure and retries the original job', async () => {
  const first = await create('Invoice retry');
  await webhook(first,'retry-1',3000).expect(200);
  const last = (await next(first.id).expect(200)).body.customOrder;
  const failure = vi.spyOn(invoices,'generateInvoiceForCustomOrder').mockRejectedValueOnce(Error('Synthetic PDF failure'));
  try { await webhook(last,'retry-2',7000).expect(200); } finally { failure.mockRestore(); }
  const order = await orderById(first.id);
  expect(order.ledger.received).toBe(1000000);
  expect(order.paymentStatus).toBe('PAID');
  const job = await prisma.invoiceGenerationJob.findUnique({ where: { customOrderId:first.id } });
  expect(job?.status).toBe('RETRY_PENDING');
  await prisma.invoiceGenerationJob.update({where:{id:job!.id},data:{nextRetryAt:new Date(0)}});
  await claimAndProcessInvoiceJob(job!.id);
  await webhook(last,'retry-2',7000).expect(200);
  expect(await prisma.invoice.count({where:{customOrderId:first.id}})).toBe(1);
});

it('keeps the existing full-payment path and never synthesizes historical receipts', async () => {
  const order = await create('Full sample', 'FULL');
  expect(order.paymentStatus).toBe('AWAITING_PAYMENT');
  expect(order.ledger).toBeUndefined();
  const legacy = { id: 'historic', paymentStatus: 'PAID', amount: 750 };
  expect(await withLedger(legacy)).toEqual(legacy);
});

it('rounds percent requests once in paise and rejects invalid amounts', async () => {
  expect(advancePaise({ type: 'PERCENT', value: '50' }, 10001)).toBe(5001);
  for (const value of ['0', '-10', '100', '0.001']) expect(() => advancePaise({ type: 'PERCENT', value }, 1000000)).toThrow();
  const order = await create('Percent sample', 'PERCENT', '30');
  expect(order.ledger.request).toBe(300000);
  await webhook(order, 'bad', 3000, 'INR', 'invalid').expect(400);
  await webhook(order, 'bad', 3001).expect(400);
  await webhook(order, 'bad', 3000, 'USD').expect(400);
  expect((await orderById(order.id)).ledger.received).toBe(0);
  expect(await prisma.cashfreeWebhookEvent.count({ where: { orderId: order.cashfreeOrderId, status: 'REVIEW' } })).toBe(2);
  await next(order.id).expect(409);
  await post('/' + order.id + '/regenerate-qr', {}).expect(409);
  await request(app).patch(base + '/' + order.id).set('Authorization', auth).send({ paymentStatus: 'PAID' }).expect(409);
});

it('settles multiple receipts once, preserves page totals and issues one immutable invoice', async () => {
  const before = (await get(base + '?page=1')).body;
  const order = await create('Prototype enclosure');
  const id = order.id;
  expect(order.ledger.request).toBe(300000);
  const attempt = order.ledger.history[0];
  expect(Date.parse(attempt.expiresAt) - Date.parse(attempt.createdAt)).toBeCloseTo(3600000, -2);
  await Promise.all([webhook(order, 'adv-1', 3000).expect(200), webhook(order, 'adv-1', 3000).expect(200)]);
  const partial = await orderById(id);
  expect(partial).toMatchObject({ paymentStatus: 'PARTIALLY_PAID', ledger: { received: 300000, balance: 700000, request: 0 } });
  expect(partial.ledger.payments).toHaveLength(1);
  expect((await generateInvoiceForCustomOrder(id, { trigger: 'ADMIN_MANUAL' })).invoice).toBeNull();
  expect(await prisma.invoice.count({ where: { customOrderId: id } })).toBe(0);
  const receipt = await get(base + '/' + id + '/acknowledgements/adv-1').expect(200);
  const duplicatePdf = await get(base + '/' + id + '/acknowledgements/adv-1').expect(200);
  expect(duplicatePdf.body.equals(receipt.body)).toBe(true);
  expect(receipt.body.subarray(0,4).toString()).toBe('%PDF');
  const search = (await get(base + '?page=1&limit=1&search=enclosure')).body;
  expect(search.total).toBe(1);
  expect(search.summary.total).toBe(before.summary.total + 1);
  expect(search.metrics.collected).toBeCloseTo(before.metrics.collected + 3000);
  expect(search.metrics.outstanding).toBeCloseTo(before.metrics.outstanding + 7000);
  expect((await get('/api/admin/analytics')).body.customOrdersRevenue).toBeCloseTo(search.metrics.collected);
  await next(id, 7001).expect(409);
  const results = await Promise.all([next(id, 1000), next(id, 1000)]);
  expect(results.map(r => r.status).sort()).toEqual([200,409]);
  const second = (await orderById(id));
  expect(second.cashfreeOrderId).not.toBe(order.cashfreeOrderId);
  await webhook(second, 'part-2', 1000).expect(200);
  const last = (await next(id).expect(200)).body.customOrder;
  expect(last.ledger.request).toBe(600000);
  const session = await request(app).get('/api/custom-orders/' + id + '/checkout-session').set('X-Checkout-Access', checkoutAccess(id, last.cashfreeOrderId)).expect(200);
  expect(session.body.collection).toMatchObject({ received: 400000, request: 600000, balance: 600000 });
  expect(session.body.collection.payments).toHaveLength(2);
  await Promise.all([webhook(last, 'final-3', 6000).expect(200), webhook(last, 'final-3', 6000).expect(200)]);
  expect(await orderById(id)).toMatchObject({ paymentStatus: 'PAID', ledger: { balance: 0, received: 1000000 } });
  const invoices = await prisma.invoice.findMany({ where: { customOrderId: id } });
  expect(invoices).toHaveLength(1);
  const original = await getInvoicePdfBuffer(invoices[0]);
  expect(original.toString('latin1').match(/\/Type \/Page\b/g)!.length).toBeGreaterThan(1);
  if (process.env.NEXRA_SAMPLE === '1') {
    fs.mkdirSync('docs/payment-samples', { recursive: true });
    fs.writeFileSync('docs/payment-samples/acknowledgement.pdf', await acknowledgement(partial, partial.ledger.payments[0], true));
    fs.writeFileSync('docs/payment-samples/final-invoice.pdf', original);
  }
  await webhook(order, 'excess-4', 3000).expect(200);
  const over = await orderById(id);
  expect(over.ledger.excess).toBe(300000);
  expect(over.ledger.payments.find((r: any) => r.id === 'excess-4').review).toContain('EXCESS');
  const unchanged = await generateInvoiceForCustomOrder(id);
  expect(unchanged.created).toBe(false);
  expect((await getInvoicePdfBuffer(unchanged.invoice)).equals(original)).toBe(true);
});

it('accepts successive partial requests on one order and rejects stale retries', async () => {
  const order = await create('Multiple instalments', 'FIXED', '2500.25');
  await webhook(order, 'multi-1', 2500.25).expect(200);
  const second = (await next(order.id, 500.25).expect(200)).body.customOrder;
  await webhook(second, 'multi-2', 500.25).expect(200);
  await post('/' + order.id + '/collection', {
    reference: order.cashfreeOrderId, received: 250025, amount: 500.25
  }).expect(409);
  const third = (await next(order.id, 999.50).expect(200)).body.customOrder;
  await webhook(third, 'multi-3', 999.50).expect(200);
  const current = await orderById(order.id);
  expect(current.ledger.balance).toBe(600000);
  expect(current.ledger.history.map((a: any) => a.kind)).toEqual(['ADVANCE', 'PARTIAL', 'PARTIAL']);
  expect(await prisma.invoice.count({ where: { customOrderId: order.id } })).toBe(0);
  const list = await get(base + '?status=PARTIALLY_PAID&search=instalments&page=1&limit=1');
  expect(list.body.total).toBe(1);
  expect(list.body.customOrders[0].id).toBe(order.id);
});

it('honours deferred invoice timing even after full settlement', async () => {
  await updateCompanyGstSettings({ invoiceIssuanceTiming: 'MANUAL_ADMIN' });
  try {
    const first = await create('Deferred issuance');
    await webhook(first, 'deferred-1', 3000).expect(200);
    const last = (await next(first.id).expect(200)).body.customOrder;
    await webhook(last, 'deferred-2', 7000).expect(200);
    expect((await orderById(first.id)).paymentStatus).toBe('PAID');
    expect(await prisma.invoice.count({ where: { customOrderId: first.id } })).toBe(0);
  } finally {
    await updateCompanyGstSettings({ invoiceIssuanceTiming: 'ON_PAYMENT' });
  }
});

it('creates only one provider order and deduplicates a verified API receipt against its webhook', async () => {
  vi.stubEnv('CASHFREE_APP_ID', 'TEST-fixture');
  vi.stubEnv('CASHFREE_SECRET_KEY', 'offline-fixture');
  vi.stubEnv('CASHFREE_ENV', 'SANDBOX');
  const requests: any[] = [];
  const fake = vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    const path = new URL(String(url)).pathname;
    if (path.endsWith('/orders') && init?.method === 'POST') {
      const body = JSON.parse(String(init.body));
      requests.push(body);
      return Response.json({ ...body, payment_session_id: 'synthetic-session' });
    }
    if (path.endsWith('/sessions')) return Response.json({ data: { payload: { qrcode_content: 'upi://synthetic' } } });
    if (path.endsWith('/payments')) return Response.json([{ payment_status: 'SUCCESS', payment_currency: 'INR',
      order_id: requests[0].order_id, cf_payment_id: 'api-receipt', payment_amount: 3000, payment_time: new Date().toISOString() }]);
    throw new Error('Unexpected provider call');
  });
  try {
    const first = await create('Offline provider');
    expect(requests).toHaveLength(1);
    expect(requests[0]).toMatchObject({ order_amount: 3000, order_currency: 'INR', order_id: first.cashfreeOrderId });
    expect(Date.parse(requests[0].order_expiry_time) - Date.now()).toBeGreaterThan(3500000);
    await post('/' + first.id + '/verify-status', {}).expect(200);
    await webhook(first, 'api-receipt', 3000).expect(200);
    const current = await orderById(first.id);
    expect(current.ledger.payments).toHaveLength(1);
    expect(current.ledger.payments[0].source).toBe('CASHFREE_API');
  } finally {
    fake.mockRestore();
    vi.unstubAllEnvs();
  }
});

it('permits cancellation only after expiry without receipts and records subsequent reconciliation', async () => {
  const order = await create('Unpaid cancellation');
  const url = '/' + order.id + '/cancel';
  await post(url, {}).expect(409);
  await prisma.collectionAttempt.update({ where: { id: order.ledger.history[0].id }, data: { expiresAt: new Date(0) } });
  await post(url, {}).expect(200);
  await webhook(order, 'cancel-late', 3000).expect(200);
  expect(await orderById(order.id)).toMatchObject({ paymentStatus: 'CANCELLED', ledger: { received: 300000, request: 0 } });
  await next(order.id).expect(409);
});

it('retains late receipts on expired references and blocks competing active QRs', async () => {
  const first = await create('Late payment');
  const id = first.id;
  await prisma.collectionAttempt.update({ where: { id: first.ledger.history[0].id }, data: { expiresAt: new Date(Date.now() - 5000) } });
  const replacement = (await post('/' + id + '/regenerate-qr', {}).expect(200)).body.customOrder;
  expect(replacement.ledger.request).toBe(300000);
  expect(replacement.id).toBe(id);
  expect(replacement.cashfreeOrderId).not.toBe(first.cashfreeOrderId);
  await webhook(first, 'late', 3000).expect(200);
  const current = await orderById(id);
  expect(current.ledger.payments[0].review).toContain('LATE');
  expect(current.ledger.balance).toBe(700000);
  await next(id).expect(409);
  await post('/' + id + '/cancel', {}).expect(409);
});
