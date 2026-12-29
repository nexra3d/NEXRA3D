import { checkoutAccess } from '../src/lib/customPayAccess';
import { describe, it, expect, vi, afterEach } from 'vitest';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import app from '../app';
import { prisma } from '../src/lib/prisma';

describe('Custom Orders & Cashfree Dynamic QR REST API', () => {
  let adminToken = '';
  let createdOrderId = '';

  const origEnv = { ...process.env };
  const origFetch = global.fetch;

  afterEach(() => {
    process.env = { ...origEnv };
    global.fetch = origFetch;
    vi.restoreAllMocks();
  });

  it('Setup: Create & authenticate as Admin user', async () => {
    const adminEmail = `admin_${Date.now()}@example.com`;
    const passwordHash = await bcrypt.hash('admin123', 10);

    await prisma.user.create({
      data: {
        email: adminEmail,
        name: 'Custom Order Admin',
        password: passwordHash,
        emailVerified: true,
        role: 'ADMIN'
      }
    });

    const loginRes = await request(app)
      .post('/api/auth/login')
      .send({
        email: adminEmail,
        password: 'admin123'
      });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body).toHaveProperty('token');
    adminToken = loginRes.body.token;
  });

  it('1. GET /api/admin/custom-orders returns list of custom orders', async () => {
    const res = await request(app)
      .get('/api/admin/custom-orders')
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(Array.isArray(res.body)).toBe(true);
  });

  it('2. POST /api/admin/custom-orders creates a custom order with dynamic QR and UPI link (simulated when keys unset)', async () => {
    const res = await request(app)
      .post('/api/admin/custom-orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerName: 'Aarav Gupta',
        phone: '9876543210',
        email: 'aarav.gupta@example.com',
        description: '3D Printed Mechanical Gear Prototype',
        amount: 850,
        deliveryType: 'STORE_PICKUP',
        notes: '0.12mm layer height, PETG Black'
      });

    expect(res.status).toBe(201);
    expect(res.body).toHaveProperty('customOrder');
    const order = res.body.customOrder;
    expect(order.customerName).toBe('Aarav Gupta');
    expect(order.amount).toBe(850);
    expect(order.paymentStatus).toBe('AWAITING_PAYMENT');
    expect(order.isSimulated).toBe(true);
    expect(order).toHaveProperty('qrImageUrl');
    expect(order).toHaveProperty('paymentLink');
    expect(order.qrImageUrl).toContain('data:image/png;base64,');
    expect(order.id).toMatch(/^N3D-CO-\d{4}-\d{8}$/);
    createdOrderId = order.id;
  });

  it('3. GET /api/admin/custom-orders/:id retrieves the created custom order', async () => {
    const res = await request(app)
      .get(`/api/admin/custom-orders/${createdOrderId}`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body.id).toBe(createdOrderId);
    expect(res.body.customerName).toBe('Aarav Gupta');
  });

  it('4. POST /api/admin/custom-orders/:id/verify-status checks payment state', async () => {
    const res = await request(app)
      .post(`/api/admin/custom-orders/${createdOrderId}/verify-status`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(res.status).toBe(200);
    expect(res.body).toHaveProperty('customOrder');
  });

  it('5. POST /api/admin/custom-orders/:id/mark-paid marks order as paid', async () => {
    const res = await request(app)
      .post(`/api/admin/custom-orders/${createdOrderId}/mark-paid`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        paymentMethod: 'UPI_OFFLINE',
        paymentReference: 'UTR1234567890',
        amountReceived: 850,
        paymentDate: new Date().toISOString().slice(0, 10),
        reason: 'Customer paid at store counter via direct UPI'
      });

    expect(res.status).toBe(200);
    expect(res.body.customOrder.paymentStatus).toBe('PAID');
    expect(res.body.customOrder.paidAt).not.toBeNull();
  });

  it('6. POST /api/admin/custom-orders/:id/cancel cancels an order', async () => {
    const createRes = await request(app)
      .post('/api/admin/custom-orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerName: 'Rohan Mehta',
        phone: '9123456780',
        amount: 500,
        deliveryType: 'STORE_PICKUP'
      });

    const newOrderId = createRes.body.customOrder.id;

    const cancelRes = await request(app)
      .post(`/api/admin/custom-orders/${newOrderId}/cancel`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.customOrder.paymentStatus).toBe('CANCELLED');
  });

  it('7. Live Cashfree Tier 1: Uses /orders + /orders/sessions (2023-08-01) for native UPI QR & verifies via PG order', async () => {
    process.env.CASHFREE_APP_ID = 'TEST123456APP';
    process.env.CASHFREE_SECRET_KEY = 'test_secret_key_for_cashfree';
    process.env.CASHFREE_ENV = 'SANDBOX';

    const fetchCalls: string[] = [];
    global.fetch = vi.fn(async (input: any, init?: any) => {
      const url = String(input);
      fetchCalls.push(`${init?.method || 'GET'} ${url}`);

      if (url.endsWith('/pg/orders') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            cf_order_id: 99112233,
            order_id: 'cf_live_test_1',
            payment_session_id: 'session_live_abc',
            order_status: 'ACTIVE',
            order_amount: 1200,
            order_currency: 'INR'
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith('/pg/orders/sessions') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            channel: 'qrcode',
            data: {
              payload: {
                qrcode: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
                qrcode_content: 'upi://pay?pa=cashfree@icici&pn=NEXRA3D&am=1200.00&cu=INR'
              }
            }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith('/pg/orders/cf_live_test_1')) {
        return new Response(
          JSON.stringify({
            order_id: 'cf_live_test_1',
            order_status: 'PAID',
            payment_session_id: 'session_live_abc',
            order_amount: 1200
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith('/pg/orders/cf_live_test_1/payments')) {
        return new Response(
          JSON.stringify([
            {
              cf_payment_id: '41098765',
              payment_status: 'SUCCESS',
              payment_amount: 1200,
              payment_group: 'upi'
            }
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(JSON.stringify({ message: 'Not found' }), { status: 404 });
    }) as any;

    const createRes = await request(app)
      .post('/api/admin/custom-orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerName: 'Vikram Sai',
        phone: '9876501234',
        amount: 1200,
        deliveryType: 'HOME_DELIVERY'
      });

    expect(createRes.status).toBe(201);
    const ord = createRes.body.customOrder;
    expect(ord.isSimulated).toBe(false);
    expect(ord.razorpayOrderId).toBe('cf_live_test_1');
    expect(ord.paymentLink).toContain('upi://pay?');
    expect(fetchCalls.some((c) => c.includes('/pg/orders/sessions'))).toBe(true);
    expect(fetchCalls.some((c) => c.includes('/pg/orders/pay'))).toBe(false);

    const verifyRes = await request(app)
      .post(`/api/admin/custom-orders/${ord.id}/verify-status`)
      .set('Authorization', `Bearer ${adminToken}`);

    expect(verifyRes.status).toBe(200);
    expect(verifyRes.body.customOrder.paymentStatus).toBe('PAID');
  });

  it('8. Live Cashfree Tier 2: Falls back cleanly to Payment Links (/links) when S2S /orders/sessions is disabled', async () => {
    process.env.CASHFREE_APP_ID = 'TEST123456APP';
    process.env.CASHFREE_SECRET_KEY = 'test_secret_key_for_cashfree';
    process.env.CASHFREE_ENV = 'SANDBOX';

    global.fetch = vi.fn(async (input: any, init?: any) => {
      const url = String(input);

      if (url.endsWith('/pg/orders') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            cf_order_id: 778899,
            order_id: 'cf_temp_order_1',
            payment_session_id: 'session_temp_1',
            order_status: 'ACTIVE'
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.endsWith('/pg/orders/sessions')) {
        return new Response(JSON.stringify({ message: 'S2S not enabled on account' }), {
          status: 403,
          headers: { 'Content-Type': 'application/json' }
        });
      }

      if (url.endsWith('/pg/links') && init?.method === 'POST') {
        return new Response(
          JSON.stringify({
            cf_link_id: '1996567',
            link_id: 'cflink_custom_1',
            link_status: 'ACTIVE',
            link_url: 'https://payments-test.cashfree.com/links/cflink_custom_1',
            link_qrcode: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (url.includes('/pg/orders/cf_temp_order_1') && init?.method === 'PATCH') {
        return new Response(JSON.stringify({ order_status: 'TERMINATED' }), { status: 200 });
      }

      return new Response(JSON.stringify({ message: 'Not found' }), { status: 404 });
    }) as any;

    const createRes = await request(app)
      .post('/api/admin/custom-orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerName: 'Sneha Rao',
        phone: '9888777666',
        amount: 650,
        deliveryType: 'STORE_PICKUP'
      });

    expect(createRes.status).toBe(201);
    const ord = createRes.body.customOrder;
    expect(ord.isSimulated).toBe(false);
    expect(ord.razorpayQrId).toBe('cflink_custom_1');
    expect(ord.paymentLink).toBe('https://payments-test.cashfree.com/links/cflink_custom_1');
  });

  it('9. Live Cashfree Strict Error: Returns 500 error instead of silent fake static QR if configured Cashfree rejects all calls', async () => {
    process.env.CASHFREE_APP_ID = 'TEST123456APP';
    process.env.CASHFREE_SECRET_KEY = 'bad_secret_key';
    process.env.CASHFREE_ENV = 'SANDBOX';

    global.fetch = vi.fn(async () => {
      return new Response(JSON.stringify({ message: 'authentication Failed' }), {
        status: 401,
        headers: { 'Content-Type': 'application/json' }
      });
    }) as any;

    const createRes = await request(app)
      .post('/api/admin/custom-orders')
      .set('Authorization', `Bearer ${adminToken}`)
      .send({
        customerName: 'Fail Test User',
        phone: '9876543211',
        amount: 999,
        deliveryType: 'STORE_PICKUP'
      });

    expect(createRes.status).toBe(500);
    expect(createRes.body.error).toContain('Cashfree');
  });

  it('10. Public /api/custom-orders/:id/checkout-session returns sanitized session data without leaking phone/email PII', async () => {
    const res = await request(app).get(`/api/custom-orders/${createdOrderId}/checkout-session`).set('X-Checkout-Access', checkoutAccess(createdOrderId));
    expect(res.status).toBe(200);
    expect(res.body.id).toBe(createdOrderId);
    expect(res.body.customerFirstName).toBe('Aarav');
    expect(res.body.amount).toBe(850);
    expect(res.body.phone).toBeUndefined();
    expect(res.body.email).toBeUndefined();
  });
});
