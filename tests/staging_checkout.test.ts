import { expect, it, afterEach, vi } from 'vitest';
import request from 'supertest';
import app from '../app';
import { prisma } from '../src/lib/prisma';
import { signUserToken } from '../src/lib/authSecurity';
import { createAdmin } from './accounts';
import { getCashfreeConfig, generateCashfreeCustomOrderQr } from '../src/lib/cashfree';
import { validCheckoutAccess } from '../src/lib/customPayAccess';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllEnvs(); });

it('accepts only explicitly marked sandbox credentials and never falls back to a merchant UPI QR', async () => {
  vi.stubEnv('NEXRA_LOCAL_STAGE','1');
  vi.stubEnv('CASHFREE_ENV','SANDBOX');
  vi.stubEnv('VITE_CASHFREE_ENV','sandbox');
  const input = { orderDbId:'stage-only', customerName:'Fixture', phone:'9999999999', amount:100,
    deliveryType:'STORE_PICKUP' as const, publicOrigin:'https://store.example.invalid',validityMinutes:60 };
  await expect(generateCashfreeCustomOrderQr(input)).rejects.toThrow('Sandbox credentials required');
  vi.stubEnv('CASHFREE_APP_ID','unmarked');
  vi.stubEnv('CASHFREE_SECRET_KEY','unmarked');
  expect(getCashfreeConfig).toThrow();
  vi.stubEnv('CASHFREE_APP_ID','TESTfixture');
  expect(getCashfreeConfig).toThrow();
  vi.stubEnv('CASHFREE_SECRET_KEY','cfsk_ma_test_fixture');
  vi.stubEnv('CASHFREE_ENV','PRODUCTION');
  expect(getCashfreeConfig).toThrow();
  vi.stubEnv('CASHFREE_ENV','SANDBOX');
  expect(getCashfreeConfig().baseUrl).toBe('https://sandbox.cashfree.com/pg');
  const provider = vi.spyOn(globalThis,'fetch').mockImplementation(async (url, options) => {
    expect(url).toBe('https://sandbox.cashfree.com/pg/orders');
    const body = JSON.parse(String(options?.body));
    expect(body.order_meta.notify_url).toBe(input.publicOrigin + '/api/payments/cashfree/webhook');
    return Response.json({ ...body, payment_session_id:'fixture' });
  });
  const qr = await generateCashfreeCustomOrderQr(input);
  expect(provider).toHaveBeenCalledTimes(1);
  expect(qr.paymentLink).toMatch(/^https:\/\/store\.example\.invalid\/custom-pay\/stage-only\?access=/);
  expect(qr.qrImageUrl.startsWith('data:image/png')).toBe(true);
});

it('keeps unsigned outstanding full-payment links available to their verified owner only and re-signs admin copies', async () => {
  vi.stubEnv('CUSTOM_ORDER_ADVANCE_PAYMENTS_ENABLED','false');
  const { body } = await createAdmin({name:'Stage admin',email:'bridge-admin@example.invalid',password:'Synthetic123!'});
  const makeUser = async (email: string) => {
    const u = await prisma.user.create({data:{name:'Fixture',email,emailVerified:true,password:'unused',role:'CUSTOMER'}});
    return signUserToken({userId:u.id,email,role:'CUSTOMER'});
  };
  const email='legacy@example.invalid';
  const owner = await makeUser(email);
  const other = await makeUser('other@example.invalid');
  const id='unsigned-stage';
  const path='/api/custom-orders/'+id;
  const order = await prisma.customOrder.create({data:{id,email,customerName:'Legacy buyer',phone:'9999999999',
    amount:450, paymentStatus:'AWAITING_PAYMENT',isSimulated:true, expiresAt:new Date(Date.now()+1800000),
    paymentLink:'https://store.example.invalid/custom-pay/'+id}});
  const session = () => request(app).get(path+'/checkout-session');
  await session().expect(404);
  await session().set('Cookie','auth_token='+other).expect(404);
  await session().set('Cookie','auth_token='+owner).set('X-Checkout-Access','invalid').expect(404);
  const allowed = await session().set('Cookie','auth_token='+owner).expect(200);
  expect(allowed.body.amount).toBe(450);
  expect(allowed.body.guestInvoiceDownloadUrl).toBeFalsy();
  const list = await request(app).get('/api/admin/custom-orders?page=1&search='+id)
    .set('Authorization','Bearer '+body.token).expect(200);
  const copy = list.body.customOrders[0];
  expect(validCheckoutAccess(order,new URL(copy.paymentLink).searchParams.get('access'))).toBe(true);
  expect(copy.qrImageUrl).toMatch(/^data:image\/png/);
  expect((await prisma.customOrder.findUnique({where:{id}}))?.paymentLink).toBe(order.paymentLink);
  await prisma.customOrder.update({where:{id},data:{paymentStatus:'PAID'}});
  await session().set('Cookie','auth_token='+owner).expect(404);
});
