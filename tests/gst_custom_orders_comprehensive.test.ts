import { checkoutAccess } from '../src/lib/customPayAccess';
import { describe, it, expect, vi, afterEach, beforeAll } from 'vitest';
import crypto from 'crypto';
import request from 'supertest';
import bcrypt from 'bcryptjs';
import axios from 'axios';
import app from '../app';
import { prisma, isStrictProductionMode, isRuntimeDdlAllowed } from '../src/lib/prisma';
import { calculateGstBreakdown } from '../src/lib/gst';
import * as delhiveryLib from '../src/lib/shipping/delhivery';
import { sendCustomOrderSmsOrWhatsapp } from '../src/lib/notifications';

describe('NEXRA 3D — Centralized GST, Delhivery Custom Calculator, 1-Hr QR, Notifications & Hardened Webhook', () => {
  let adminToken = '';
  let customerToken = '';
  let testProductId = '';

  const origEnv = { ...process.env };
  const origFetch = global.fetch;

  beforeAll(async () => {
    const adminEmail = `gst_admin_${Date.now()}@example.com`;
    const custEmail = `gst_cust_${Date.now()}@example.com`;
    const hash = await bcrypt.hash('TestPass@123', 10);

    await prisma.user.create({
      data: {
        email: adminEmail,
        name: 'GST Admin',
        password: hash,
        emailVerified: true,
        role: 'ADMIN'
      }
    });
    await prisma.user.create({
      data: {
        email: custEmail,
        name: 'GST Customer',
        phone: '9876543210',
        password: hash,
        emailVerified: true,
        role: 'CUSTOMER'
      }
    });

    const [aLogin, cLogin] = await Promise.all([
      request(app).post('/api/auth/login').send({ email: adminEmail, password: 'TestPass@123' }),
      request(app).post('/api/auth/login').send({ email: custEmail, password: 'TestPass@123' })
    ]);
    adminToken = aLogin.body.token;
    customerToken = cLogin.body.token;

    let cat = await prisma.category.findFirst().catch(() => null);
    if (!cat) {
      cat = await prisma.category.create({
        data: {
          name: 'Custom Prints',
          slug: `custom-prints-${Date.now()}`
        }
      });
    }

    const createdProd = await prisma.product.create({
      data: {
        name: 'Custom Taxed Moon Lamp',
        slug: `custom-taxed-moon-lamp-${Date.now()}`,
        sku: `NX-GST-${Date.now()}`,
        price: 1000,
        mrp: 1200,
        stockQuantity: 25,
        taxPercentage: 18,
        categoryId: cat.id,
        isActive: true
      }
    });
    testProductId = createdProd.id;
  });

  afterEach(() => {
    process.env = { ...origEnv };
    global.fetch = origFetch;
    vi.restoreAllMocks();
  });

  describe('1. Centralized Integer-Paise GST Engine', () => {
    it('computes Intra-State CGST + SGST accurately for Store Pickup (Exclusive)', () => {
      const result = calculateGstBreakdown({
        items: [{ name: 'Moon Lamp', quantity: 2, unitPrice: 500, gstRate: 18 }],
        discountAmount: 0,
        deliveryMethod: 'STORE_PICKUP',
        deliveryCharges: 250, // forced to 0 for store pickup
        supplierState: 'Telangana',
        destinationState: 'Karnataka', // ignored for store pickup
        defaultPricingMode: 'EXCLUSIVE'
      });

      expect(result.productSubtotal).toBe(1000);
      expect(result.deliveryCharges).toBe(0);
      expect(result.placeOfSupplyState).toBe('Telangana');
      expect(result.taxType).toBe('CGST_SGST');
      expect(result.taxableAmount).toBe(1000);
      expect(result.cgstAmount).toBe(90);
      expect(result.sgstAmount).toBe(90);
      expect(result.igstAmount).toBe(0);
      expect(result.totalGstAmount).toBe(180);
      expect(result.finalPayableAmount).toBe(1180);
    });

    it('computes Inter-State IGST including composite GST on delivery charges (Exclusive)', () => {
      const result = calculateGstBreakdown({
        items: [{ name: 'Lithophane', quantity: 1, unitPrice: 1000, gstRate: 18 }],
        discountAmount: 100,
        deliveryMethod: 'HOME_DELIVERY',
        deliveryCharges: 100,
        supplierState: 'Telangana',
        destinationState: 'Maharashtra',
        defaultPricingMode: 'EXCLUSIVE'
      });

      // Net product = 1000 - 100 = 900; delivery = 100 => taxable = 1000; 18% IGST = 180
      expect(result.taxType).toBe('IGST');
      expect(result.taxableAmount).toBe(1000);
      expect(result.deliveryGstAmount).toBe(18);
      expect(result.igstAmount).toBe(180);
      expect(result.cgstAmount).toBe(0);
      expect(result.sgstAmount).toBe(0);
      expect(result.totalGstAmount).toBe(180);
      expect(result.finalPayableAmount).toBe(1180);
    });

    it('computes GST-Inclusive pricing without double taxation', () => {
      const result = calculateGstBreakdown({
        items: [{ name: 'Inclusive Product', quantity: 1, unitPrice: 1180, gstRate: 18 }],
        discountAmount: 0,
        deliveryMethod: 'STORE_PICKUP',
        deliveryCharges: 0,
        supplierState: 'Telangana',
        destinationState: 'Telangana',
        defaultPricingMode: 'INCLUSIVE'
      });

      expect(result.taxableAmount).toBe(1000);
      expect(result.cgstAmount).toBe(90);
      expect(result.sgstAmount).toBe(90);
      expect(result.totalGstAmount).toBe(180);
      expect(result.finalPayableAmount).toBe(1180);
    });
  });

  describe('2. Delhivery Volumetric Weight & Rate Estimator (No Mock Fallbacks, No Shipment Creation)', () => {
    it('calculates volumetric weight from configurable divisor & chargeable weight accurately', () => {
      process.env.DELHIVERY_VOLUMETRIC_DIVISOR = '5000';
      const divisorInfo = delhiveryLib.getDelhiveryVolumetricDivisor('S');
      expect(divisorInfo.divisor).toBe(5000);

      // 30 x 20 x 20 / 5000 = 2.4 kg vs actual 1.0 kg -> chargeable = 2.4 kg
      const weights = delhiveryLib.calculatePackageWeights({
        lengthCm: 30,
        widthCm: 20,
        heightCm: 20,
        actualWeightKg: 1.0,
        mode: 'S'
      });
      expect(weights.volumetricWeightKg).toBe(2.4);
      expect(weights.chargeableWeightKg).toBe(2.4);
    });

    it('returns live Delhivery shipping rate without invoking createShipment', async () => {
      process.env.DELHIVERY_API_TOKEN = 'test_dlv_token';
      process.env.DELHIVERY_ORIGIN_PINCODE = '500090';
      process.env.DELHIVERY_RATE_API_URL = 'https://track.delhivery.com/api/kinko/v1/invoice/charges/.json';
      process.env.DELHIVERY_VOLUMETRIC_DIVISOR = '5000';

      const createShipmentSpy = vi.spyOn(delhiveryLib, 'createShipment');

      vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
        if (url.includes('/c/api/pin-codes/json/')) {
          return {
            status: 200,
            data: {
              delivery_codes: [{ postal_code: { pin: '560001', city: 'Bengaluru', state_code: 'KA', pre_paid: 'Y', cod: 'Y' } }]
            }
          } as any;
        }
        if (url.includes('/api/kinko/v1/invoice/charges/.json')) {
          return {
            status: 200,
            data: [{ total_amount: 142.5 }]
          } as any;
        }
        throw new Error(`Unexpected URL: ${url}`);
      });

      const res = await request(app)
        .post('/api/admin/custom-orders/calculate-shipping')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          destinationPincode: '560001',
          lengthCm: 25,
          widthCm: 20,
          heightCm: 15,
          actualWeightKg: 0.8
        });

      expect(res.status).toBe(200);
      expect(res.body.serviceable).toBe(true);
      expect(res.body.originPincode).toBe('500090');
      expect(res.body.volumetricWeightKg).toBe(1.5);
      expect(res.body.chargeableWeightKg).toBe(1.5);
      expect(res.body.deliveryCharges).toBe(143); // rounded integer rupee charge
      expect(createShipmentSpy).not.toHaveBeenCalled();
    });

    it('blocks rate calculation when pincode is unserviceable (no fake fallback charges)', async () => {
      process.env.DELHIVERY_API_TOKEN = 'test_dlv_token';
      vi.spyOn(axios, 'get').mockResolvedValue({
        status: 200,
        data: { delivery_codes: [] }
      } as any);

      const res = await request(app)
        .post('/api/admin/custom-orders/calculate-shipping')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          destinationPincode: '999999',
          lengthCm: 10,
          widthCm: 10,
          heightCm: 10,
          actualWeightKg: 0.5
        });

      expect(res.status).toBe(400);
      expect(res.body.serviceable).toBe(false);
    });
  });

  describe('3. Preview Approval Gate, 1-Hr QR, Regenerate QR, Notifications & Webhook Idempotency', () => {
    it('enforces preview signature on structured custom orders, sets 1-hr QR validity, tracks FAILED SMS honestly, allows resend & QR regeneration', async () => {
      delete process.env.CASHFREE_APP_ID;
      delete process.env.CASHFREE_SECRET_KEY;
      delete process.env.RESEND_API_KEY;
      delete process.env.WHATSAPP_CLOUD_ACCESS_TOKEN;
      delete process.env.TWILIO_ACCOUNT_SID;
      delete process.env.MSG91_AUTH_KEY;

      process.env.DELHIVERY_API_TOKEN = 'test_dlv_token';
      process.env.DELHIVERY_ORIGIN_PINCODE = '500090';
      vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
        if (url.includes('/c/api/pin-codes/json/')) {
          return {
            status: 200,
            data: {
              delivery_codes: [{ postal_code: { pin: '400001', city: 'Mumbai', state_code: 'MH', pre_paid: 'Y', cod: 'Y' } }]
            }
          } as any;
        }
        if (url.includes('/api/kinko/v1/invoice/charges/.json')) {
          return {
            status: 200,
            data: [{ total_amount: 120 }]
          } as any;
        }
        throw new Error(`Unexpected axios URL: ${url}`);
      });

      const orderInput = {
        customerName: 'Ramesh Verma',
        phone: '9876543219',
        email: 'ramesh.verma@example.com',
        customOrderName: 'Industrial Bracket Assembly',
        description: 'PETG Carbon Reinforced',
        quantity: 2,
        unitPrice: 500,
        discountAmount: 0,
        gstRate: 18,
        gstMode: 'EXCLUSIVE',
        deliveryType: 'HOME_DELIVERY',
        deliveryAddressLine1: '14 MG Road',
        deliveryCity: 'Mumbai',
        deliveryState: 'Maharashtra',
        deliveryPincode: '400001',
        packageLengthCm: 20,
        packageWidthCm: 15,
        packageHeightCm: 10,
        actualWeightKg: 1.0
      };

      // 1) Attempting to create without preview approval hash must fail
      const unapprovedRes = await request(app)
        .post('/api/admin/custom-orders')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(orderInput);
      expect(unapprovedRes.status).toBe(400);
      expect(unapprovedRes.body.error.toLowerCase()).toContain('preview');

      // 2) Preview computes authoritative totals & returns approval hash
      const previewRes = await request(app)
        .post('/api/admin/custom-orders/preview')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(orderInput);
      // Product = ₹1000 (EXCLUSIVE, +18% = ₹180 -> ₹1180) + Delhivery ₹120 (INCLUSIVE: ₹101.69 taxable + ₹18.31 GST)
      // Total taxable = 1101.69, IGST = 198.31, Final Payable = 1300 (zero double-taxation on Delhivery inclusive freight)
      expect(previewRes.status).toBe(200);
      expect(previewRes.body.preview.gstBreakdown.taxableAmount).toBe(1101.69);
      expect(previewRes.body.preview.gstBreakdown.igstAmount).toBe(198.31);
      expect(previewRes.body.preview.gstBreakdown.finalPayableAmount).toBe(1300);
      expect(previewRes.body.approvedPayloadHash).toBeTruthy();

      // 3) Tampering after preview fails
      const tamperedRes = await request(app)
        .post('/api/admin/custom-orders')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          ...orderInput,
          unitPrice: 400,
          previewConfirmed: true,
          previewApprovalHash: previewRes.body.approvedPayloadHash
        });
      expect(tamperedRes.status).toBe(400);

      // 4) Confirm with matching preview signature creates order with 1-hour expiry & honest FAILED notification statuses
      const createRes = await request(app)
        .post('/api/admin/custom-orders')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          ...orderInput,
          previewConfirmed: true,
          previewApprovalHash: previewRes.body.approvedPayloadHash
        });
      expect(createRes.status).toBe(201);
      const created = createRes.body.customOrder;
      expect(created.finalPayableAmount).toBe(1300);
      expect(created.igstAmount).toBe(198.31);
      expect(created.smsNotificationStatus).toBe('FAILED');
      expect(created.emailNotificationStatus).toBe('FAILED');

      // Check 1-hour validity window (~60 mins)
      const expiresMs = new Date(created.expiresAt).getTime();
      const createdMs = new Date(created.createdAt).getTime();
      const diffMins = (expiresMs - createdMs) / 60000;
      expect(diffMins).toBeGreaterThan(58);
      expect(diffMins).toBeLessThan(62);

      // 5) Resend Message works independently without creating duplicate Cashfree order
      process.env.WHATSAPP_CLOUD_ACCESS_TOKEN = 'wa_live_token';
      process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID = '1029384756';
      global.fetch = vi.fn(async (input: any) => {
        if (String(input).includes('graph.facebook.com')) {
          return new Response(JSON.stringify({ messages: [{ id: 'wamid.test123' }] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
          });
        }
        return new Response(JSON.stringify({}), { status: 404 });
      }) as any;

      const resendMsgRes = await request(app)
        .post(`/api/admin/custom-orders/${created.id}/resend-message`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(resendMsgRes.status).toBe(200);
      expect(resendMsgRes.body.customOrder.smsNotificationStatus).toBe('SENT');
      expect(resendMsgRes.body.customOrder.smsMessageId).toBe('wamid.test123');

      // 6) Active non-expired QR cannot be regenerated yet
      const regenTooEarly = await request(app)
        .post(`/api/admin/custom-orders/${created.id}/regenerate-qr`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(regenTooEarly.status).toBe(400);

      // Force expire past 1 hour in DB, verify QR regeneration creates a fresh 1-hour QR on the SAME order row
      await prisma.customOrder.update({
        where: { id: created.id },
        data: {
          expiresAt: new Date(Date.now() - 120_000),
          paymentStatus: 'EXPIRED'
        }
      });

      const regenOk = await request(app)
        .post(`/api/admin/custom-orders/${created.id}/regenerate-qr`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(regenOk.status).toBe(200);
      expect(regenOk.body.customOrder.id).toBe(created.id);
      expect(regenOk.body.customOrder.paymentStatus).toBe('AWAITING_PAYMENT');
      expect(regenOk.body.customOrder.qrRegeneratedCount).toBe(1);
    });

    it('validates Cashfree webhook HMAC signature, amount match, and DB idempotency', async () => {
      delete process.env.CASHFREE_APP_ID;
      delete process.env.CASHFREE_SECRET_KEY;

      const previewRes = await request(app)
        .post('/api/admin/custom-orders/preview')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          customerName: 'Webhook Buyer',
          phone: '9888877777',
          customOrderName: 'Bracket Part',
          quantity: 1,
          unitPrice: 1000,
          gstRate: 18,
          gstMode: 'EXCLUSIVE',
          deliveryType: 'STORE_PICKUP'
        });

      const createRes = await request(app)
        .post('/api/admin/custom-orders')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          customerName: 'Webhook Buyer',
          phone: '9888877777',
          customOrderName: 'Bracket Part',
          quantity: 1,
          unitPrice: 1000,
          gstRate: 18,
          gstMode: 'EXCLUSIVE',
          deliveryType: 'STORE_PICKUP',
          previewConfirmed: true,
          previewApprovalHash: previewRes.body.approvedPayloadHash
        });

      expect(createRes.status).toBe(201);
      const order = createRes.body.customOrder;
      const cfOrderId = order.razorpayOrderId || order.cashfreeOrderId;
      expect(order.finalPayableAmount).toBe(1180);

      const secret = 'webhook_hmac_test_secret';
      process.env.CASHFREE_WEBHOOK_SECRET = secret;

      const signPayload = (bodyObj: any, ts: string) => {
        const raw = JSON.stringify(bodyObj);
        const sig = crypto.createHmac('sha256', secret).update(`${ts}${raw}`).digest('base64');
        return { raw, sig };
      };

      const badAmountBody = {
        type: 'PAYMENT_SUCCESS_WEBHOOK',
        data: {
          order: { order_id: cfOrderId, order_amount: 100 },
          payment: { cf_payment_id: 'cf_pay_mismatch_1', payment_amount: 100, payment_status: 'SUCCESS' }
        }
      };
      const ts1 = String(Date.now());
      const { raw: badRaw, sig: badSig } = signPayload(badAmountBody, ts1);

      const mismatchRes = await request(app)
        .post('/api/webhooks/cashfree')
        .set('Content-Type', 'application/json')
        .set('x-webhook-timestamp', ts1)
        .set('x-webhook-signature', badSig)
        .send(badRaw);
      expect(mismatchRes.status).toBe(400);

      // Valid amount webhook -> marks PAID and creates CashfreeWebhookEvent
      const okBody = {
        type: 'PAYMENT_SUCCESS_WEBHOOK',
        data: {
          order: { order_id: cfOrderId, order_amount: 1180 },
          payment: { cf_payment_id: 'cf_pay_valid_999', payment_amount: 1180, payment_status: 'SUCCESS' }
        }
      };
      const ts2 = String(Date.now() + 1000);
      const { raw: okRaw, sig: okSig } = signPayload(okBody, ts2);

      const okRes = await request(app)
        .post('/api/webhooks/cashfree')
        .set('Content-Type', 'application/json')
        .set('x-webhook-timestamp', ts2)
        .set('x-webhook-signature', okSig)
        .send(okRaw);
      expect(okRes.status).toBe(200);

      const refreshedRes = await request(app)
        .get(`/api/admin/custom-orders/${order.id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(refreshedRes.status).toBe(200);
      expect(refreshedRes.body.paymentStatus).toBe('PAID');

      // Duplicate delivery returns idempotent duplicate: true
      const dupRes = await request(app)
        .post('/api/webhooks/cashfree')
        .set('Content-Type', 'application/json')
        .set('x-webhook-timestamp', ts2)
        .set('x-webhook-signature', okSig)
        .send(okRaw);
      expect(dupRes.status).toBe(200);
      expect(dupRes.body.duplicate).toBe(true);
    });
  });

  describe('4. Website Store Pickup & Home Delivery Checkout + Admin Analytics Breakdown', () => {
    it('computes identical GST preview and stores full GST breakdown on regular STORE_PICKUP and HOME_DELIVERY orders', async () => {
      const pickupPreview = await request(app)
        .post('/api/checkout/gst-preview')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          deliveryMethod: 'STORE_PICKUP',
          deliveryCharges: 99,
          destinationState: 'Karnataka',
          items: [{ productId: testProductId, quantity: 1, unitPrice: 1000, taxPercentage: 18 }]
        });
      expect(pickupPreview.status).toBe(200);
      expect(pickupPreview.body.deliveryCharges).toBe(0);
      expect(pickupPreview.body.cgstAmount).toBe(90);
      expect(pickupPreview.body.sgstAmount).toBe(90);
      expect(pickupPreview.body.igstAmount).toBe(0);
      expect(pickupPreview.body.finalPayableAmount).toBe(1180);

      const pickupOrderRes = await request(app)
        .post('/api/checkout')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          deliveryMethod: 'STORE_PICKUP',
          paymentMethod: 'COD',
          items: [{ productId: testProductId, quantity: 1 }]
        });
      expect(pickupOrderRes.status).toBe(201);
      expect(pickupOrderRes.body.order.deliveryMethod).toBe('STORE_PICKUP');
      expect(pickupOrderRes.body.order.shippingFee).toBe(0);
      expect(pickupOrderRes.body.order.cgstAmount).toBe(90);
      expect(pickupOrderRes.body.order.sgstAmount).toBe(90);
      expect(pickupOrderRes.body.order.totalAmount).toBe(1180);

      const interStateOrderRes = await request(app)
        .post('/api/checkout')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          deliveryMethod: 'HOME_DELIVERY',
          paymentMethod: 'COD',
          shippingFee: 100,
          shippingAddress: {
            fullName: 'GST Customer',
            phone: '9876543210',
            streetAddress: '45 Brigade Road',
            city: 'Bengaluru',
            state: 'Karnataka',
            postalCode: '560001',
            country: 'India'
          },
          items: [{ productId: testProductId, quantity: 1 }]
        });
      expect(interStateOrderRes.status).toBe(201);
      expect(interStateOrderRes.body.order.deliveryMethod).toBe('HOME_DELIVERY');
      expect(interStateOrderRes.body.order.placeOfSupplyState).toBe('Karnataka');

      const serverShipping = Number(interStateOrderRes.body.order.shippingFee);
      const interStatePreview = await request(app)
        .post('/api/checkout/gst-preview')
        .set('Authorization', `Bearer ${customerToken}`)
        .send({
          deliveryMethod: 'HOME_DELIVERY',
          deliveryCharges: serverShipping,
          destinationState: 'Karnataka',
          items: [{ productId: testProductId, quantity: 1, unitPrice: 1000, taxPercentage: 18 }]
        });
      expect(interStatePreview.status).toBe(200);
      expect(interStateOrderRes.body.order.igstAmount).toBe(interStatePreview.body.igstAmount);
      expect(interStateOrderRes.body.order.cgstAmount).toBe(0);
      expect(interStateOrderRes.body.order.totalAmount).toBe(interStatePreview.body.finalPayableAmount);
    });

    it('returns paid-only customOrdersBreakdown metrics in /api/admin/analytics', async () => {
      const res = await request(app)
        .get('/api/admin/analytics')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).toBe(200);
      expect(res.body).toHaveProperty('customOrdersBreakdown');
      const b = res.body.customOrdersBreakdown;
      expect(typeof b.productRevenue).toBe('number');
      expect(typeof b.shippingCollected).toBe('number');
      expect(typeof b.gstCollected).toBe('number');
      expect(typeof b.cgstCollected).toBe('number');
      expect(typeof b.sgstCollected).toBe('number');
      expect(typeof b.igstCollected).toBe('number');
      expect(typeof b.totalCollected).toBe('number');
      expect(typeof b.pendingPaymentsAmount).toBe('number');
      expect(b.pendingPaymentsCount).toBeGreaterThanOrEqual(1);
      expect(b.successfulPaymentsCount).toBeGreaterThanOrEqual(1);
      expect(b.gstCollected).toBeCloseTo(b.cgstCollected + b.sgstCollected + b.igstCollected, 2);
    });
  });

  describe('5. Production-Readiness Audit Regressions (Strict Paise, Retry Idempotency, Quote Drift, QR Lifecycle, Templates, Prod Guards)', () => {
    it('supports Delhivery EXCLUSIVE mode & tax_data breakdown accurately without double taxation', async () => {
      process.env.DELHIVERY_API_TOKEN = 'test_dlv_token';
      process.env.DELHIVERY_ORIGIN_PINCODE = '500090';
      process.env.DELHIVERY_RATES_GST_MODE = 'EXCLUSIVE';

      vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
        if (url.includes('/c/api/pin-codes/json/')) {
          return {
            status: 200,
            data: { delivery_codes: [{ postal_code: { pin: '400001', city: 'Mumbai', state_code: 'MH', pre_paid: 'Y' } }] }
          } as any;
        }
        if (url.includes('/api/kinko/v1/invoice/charges/.json')) {
          return {
            status: 200,
            data: [{ gross_amount: 100, tax_data: { CGST: 9, SGST: 9 }, total_amount: 118 }]
          } as any;
        }
        throw new Error(`Unexpected URL: ${url}`);
      });

      const rateRes = await request(app)
        .post('/api/admin/custom-orders/calculate-shipping')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          destinationPincode: '400001',
          lengthCm: 20,
          widthCm: 15,
          heightCm: 10,
          actualWeightKg: 1
        });
      expect(rateRes.status).toBe(200);
      // Even when carrier response contains tax_data & gross_amount, chargesIncludeGst detects INCLUSIVE total_amount (118) vs EXCLUSIVE base (100)
      expect(rateRes.body.deliveryCharges).toBe(118);
      expect(rateRes.body.deliveryChargesPricingMode).toBe('INCLUSIVE');

      // When carrier returns raw exclusive amount without tax_data and DELHIVERY_RATES_GST_MODE=EXCLUSIVE
      vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
        if (url.includes('/c/api/pin-codes/json/')) {
          return {
            status: 200,
            data: { delivery_codes: [{ postal_code: { pin: '400001', city: 'Mumbai', state_code: 'MH', pre_paid: 'Y' } }] }
          } as any;
        }
        return { status: 200, data: [{ total_amount: 120 }] } as any;
      });

      const exclPreview = await request(app)
        .post('/api/admin/custom-orders/preview')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          customerName: 'Excl Freight Buyer',
          phone: '9876543211',
          customOrderName: 'Excl Bracket',
          quantity: 1,
          unitPrice: 1000,
          gstRate: 18,
          gstMode: 'EXCLUSIVE',
          deliveryType: 'HOME_DELIVERY',
          deliveryAddressLine1: '10 Marine Drive',
          deliveryCity: 'Mumbai',
          deliveryState: 'Maharashtra',
          deliveryPincode: '400001',
          packageLengthCm: 20,
          packageWidthCm: 15,
          packageHeightCm: 10,
          actualWeightKg: 1
        });
      expect(exclPreview.status).toBe(200);
      expect(exclPreview.body.preview.gstBreakdown.taxableAmount).toBe(1120);
      expect(exclPreview.body.preview.gstBreakdown.igstAmount).toBe(201.6);
      expect(exclPreview.body.preview.gstBreakdown.finalPayableAmount).toBe(1321.6);
    });

    it('rejects 1-paisa Cashfree webhook mismatch, deduplicates retries across different timestamps, and serves 410 on expired/paid QR PNG', async () => {
      delete process.env.CASHFREE_APP_ID;
      delete process.env.CASHFREE_SECRET_KEY;
      const secret = 'audit_webhook_secret';
      process.env.CASHFREE_WEBHOOK_SECRET = secret;

      const previewRes = await request(app)
        .post('/api/admin/custom-orders/preview')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          customerName: 'Strict Paise Buyer',
          phone: '9811122233',
          customOrderName: 'Precision Gear',
          quantity: 1,
          unitPrice: 1000,
          gstRate: 18,
          gstMode: 'EXCLUSIVE',
          deliveryType: 'STORE_PICKUP'
        });

      const createRes = await request(app)
        .post('/api/admin/custom-orders')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          customerName: 'Strict Paise Buyer',
          phone: '9811122233',
          customOrderName: 'Precision Gear',
          quantity: 1,
          unitPrice: 1000,
          gstRate: 18,
          gstMode: 'EXCLUSIVE',
          deliveryType: 'STORE_PICKUP',
          previewConfirmed: true,
          previewApprovalHash: previewRes.body.approvedPayloadHash
        });
      expect(createRes.status).toBe(201);
      const order = createRes.body.customOrder;
      const cfOrderId = order.cashfreeOrderId || order.razorpayOrderId;

      // Active QR PNG endpoint returns 200 with private no-store
      const activeQrRes = await request(app).get(`/api/custom-orders/${order.id}/qr.png`).query({ access: checkoutAccess(order.id) });
      expect(activeQrRes.status).toBe(200);
      expect(String(activeQrRes.headers['cache-control'] || '')).toContain('no-store');

      // Duplicate submission with same previewApprovalHash returns existing active QR without creating a second order
      const dupCreateRes = await request(app)
        .post('/api/admin/custom-orders')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          customerName: 'Strict Paise Buyer',
          phone: '9811122233',
          customOrderName: 'Precision Gear',
          quantity: 1,
          unitPrice: 1000,
          gstRate: 18,
          gstMode: 'EXCLUSIVE',
          deliveryType: 'STORE_PICKUP',
          previewConfirmed: true,
          previewApprovalHash: previewRes.body.approvedPayloadHash
        });
      expect(dupCreateRes.status).toBe(200);
      expect(dupCreateRes.body.reusedActiveQr).toBe(true);
      expect(dupCreateRes.body.customOrder.id).toBe(order.id);

      const sign = (bodyObj: any, ts: string) => {
        const raw = JSON.stringify(bodyObj);
        const sig = crypto.createHmac('sha256', secret).update(`${ts}${raw}`).digest('base64');
        return { raw, sig };
      };

      // 1-paisa mismatch (1179.99 vs 1180.00) must fail
      const onePaisaShort = sign(
        {
          type: 'PAYMENT_SUCCESS_WEBHOOK',
          data: {
            order: { order_id: cfOrderId, order_amount: 1179.99 },
            payment: { cf_payment_id: 'cf_pay_short_1p', payment_amount: 1179.99, payment_status: 'SUCCESS' }
          }
        },
        '1700000000001'
      );
      const shortRes = await request(app)
        .post('/api/payments/cashfree/webhook')
        .set('Content-Type', 'application/json')
        .set('x-webhook-timestamp', '1700000000001')
        .set('x-webhook-signature', onePaisaShort.sig)
        .send(onePaisaShort.raw);
      expect(shortRes.status).toBe(400);

      // Exact match passes
      const exactBody = {
        type: 'PAYMENT_SUCCESS_WEBHOOK',
        data: {
          order: { order_id: cfOrderId, order_amount: 1180 },
          payment: { cf_payment_id: 'cf_pay_exact_100', payment_amount: 1180, payment_status: 'SUCCESS' }
        }
      };
      const firstSign = sign(exactBody, '1700000000002');
      const firstOk = await request(app)
        .post('/api/payments/cashfree/webhook')
        .set('Content-Type', 'application/json')
        .set('x-webhook-timestamp', '1700000000002')
        .set('x-webhook-signature', firstSign.sig)
        .send(firstSign.raw);
      expect(firstOk.status).toBe(200);

      // Cashfree retry with a NEW timestamp must still be treated as duplicate
      const retrySign = sign(exactBody, '1700000099999');
      const retryRes = await request(app)
        .post('/api/payments/cashfree/webhook')
        .set('Content-Type', 'application/json')
        .set('x-webhook-timestamp', '1700000099999')
        .set('x-webhook-signature', retrySign.sig)
        .send(retrySign.raw);
      expect(retryRes.status).toBe(200);
      expect(retryRes.body.duplicate).toBe(true);

      // Paid order QR PNG must return 410 Gone with no-store
      const paidQrRes = await request(app).get(`/api/custom-orders/${order.id}/qr.png`).query({ access: checkoutAccess(order.id) });
      expect(paidQrRes.status).toBe(410);
      expect(String(paidQrRes.headers['cache-control'] || '')).toContain('no-store');
    });

    it('rejects expired preview approval hashes, rejects stale Delhivery quotes, and aborts QR regen if Cashfree deactivation fails', async () => {
      // 1) Reject expired preview approval hash (backdated timestamp)
      const expiredRes = await request(app)
        .post('/api/admin/custom-orders')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          customerName: 'Expired Hash User',
          phone: '9822233344',
          customOrderName: 'Enclosure',
          quantity: 1,
          unitPrice: 500,
          gstRate: 18,
          gstMode: 'EXCLUSIVE',
          deliveryType: 'STORE_PICKUP',
          previewConfirmed: true,
          previewApprovalHash: `${Date.now() - 60_000}.deadbeef`
        });
      expect(expiredRes.status).toBe(400);
      expect(String(expiredRes.body.error || '').toLowerCase()).toContain('expired');

      // 2) Reject when Delhivery shipping quote changed between preview and confirm
      process.env.DELHIVERY_API_TOKEN = 'test_dlv_token';
      process.env.DELHIVERY_ORIGIN_PINCODE = '500090';
      let currentRate = 120;
      vi.spyOn(axios, 'get').mockImplementation(async (url: string) => {
        if (url.includes('/c/api/pin-codes/json/')) {
          return {
            status: 200,
            data: { delivery_codes: [{ postal_code: { pin: '560001', city: 'Bengaluru', state_code: 'KA', pre_paid: 'Y' } }] }
          } as any;
        }
        return { status: 200, data: [{ total_amount: currentRate }] } as any;
      });

      const homeInput = {
        customerName: 'Quote Drift User',
        phone: '9833344455',
        customOrderName: 'Drone Canopy',
        quantity: 1,
        unitPrice: 1000,
        gstRate: 18,
        gstMode: 'EXCLUSIVE',
        deliveryType: 'HOME_DELIVERY',
        deliveryAddressLine1: '100 MG Road',
        deliveryCity: 'Bengaluru',
        deliveryState: 'Karnataka',
        deliveryPincode: '560001',
        packageLengthCm: 20,
        packageWidthCm: 20,
        packageHeightCm: 10,
        actualWeightKg: 1
      };

      const previewRes = await request(app)
        .post('/api/admin/custom-orders/preview')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(homeInput);
      expect(previewRes.status).toBe(200);

      // Simulate courier rate shift before confirm
      currentRate = 195;
      const confirmDriftRes = await request(app)
        .post('/api/admin/custom-orders')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          ...homeInput,
          previewConfirmed: true,
          previewApprovalHash: previewRes.body.approvedPayloadHash
        });
      expect(confirmDriftRes.status).toBe(400);

      // 3) QR regeneration aborts with 502 if existing active Cashfree link cannot be deactivated
      process.env.CASHFREE_APP_ID = 'cf_app_test';
      process.env.CASHFREE_SECRET_KEY = 'cf_secret_test';
      process.env.CASHFREE_ENV = 'sandbox';

      const createdForRegen = await (prisma as any).customOrder.create({
        data: {
          id: `ORD-AUDIT-REGEN-${Date.now()}`,
          customerName: 'Active Link Fail User',
          phone: '9844455566',
          customOrderName: 'Custom Case',
          amount: 500,
          finalPayableAmount: 500,
          deliveryType: 'STORE_PICKUP',
          paymentStatus: 'EXPIRED',
          cashfreeOrderId: 'cf_ord_active_lock',
          cashfreeLinkId: 'nxcustom_link_active_lock',
          isSimulated: false,
          expiresAt: new Date(Date.now() - 60_000).toISOString(),
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString()
        }
      });

      global.fetch = vi.fn(async (input: any, init?: any) => {
        const url = String(input);
        const method = String(init?.method || 'GET').toUpperCase();
        if (url.includes('/pg/links/nxcustom_link_active_lock/cancel')) {
          return new Response(JSON.stringify({ message: 'Upstream 500' }), { status: 500 });
        }
        if (url.includes('/pg/links/nxcustom_link_active_lock')) {
          return new Response(JSON.stringify({ link_status: 'ACTIVE' }), { status: 200 });
        }
        if (url.includes('/pg/orders/cf_ord_active_lock') && method === 'PATCH') {
          return new Response(JSON.stringify({ message: 'Terminate failed' }), { status: 500 });
        }
        if (url.includes('/pg/orders/cf_ord_active_lock') && method === 'GET') {
          return new Response(JSON.stringify({ order_status: 'ACTIVE' }), { status: 200 });
        }
        return new Response(JSON.stringify({}), { status: 500 });
      }) as any;

      const regenFailRes = await request(app)
        .post(`/api/admin/custom-orders/${createdForRegen.id}/regenerate-qr`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(regenFailRes.status).toBe(502);
      expect(regenFailRes.body.error.toLowerCase()).toContain('deactivate');
    });

    it('sends Meta WhatsApp template payload when template configured and enforces strict production runtime guards', async () => {
      // Meta WhatsApp template format check
      process.env.WHATSAPP_CLOUD_ACCESS_TOKEN = 'wa_live_token';
      process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID = '1029384756';
      process.env.WHATSAPP_CLOUD_TEMPLATE_NAME = 'nexra_custom_order_payment';
      process.env.WHATSAPP_CLOUD_TEMPLATE_LANG = 'en_IN';

      let capturedWaBody: any = null;
      global.fetch = vi.fn(async (_input: any, init?: any) => {
        capturedWaBody = JSON.parse(String(init?.body || '{}'));
        return new Response(JSON.stringify({ messages: [{ id: 'wamid.template.1' }] }), { status: 200 });
      }) as any;

      const waRes = await sendCustomOrderSmsOrWhatsapp({
        id: 'ORD-TPL-1',
        customerName: 'Aarav',
        phone: '9876543210',
        finalPayableAmount: 1180,
        deliveryType: 'STORE_PICKUP'
      });
      expect(waRes.success).toBe(true);
      expect(capturedWaBody?.type).toBe('template');
      expect(capturedWaBody?.template?.name).toBe('nexra_custom_order_payment');
      expect(capturedWaBody?.template?.language?.code).toBe('en_IN');

      // Simulate strict production mode temporarily and verify DDL + template/DLT checks
      const savedNodeEnv = process.env.NODE_ENV;
      const savedVitest = process.env.VITEST;
      try {
        process.env.NODE_ENV = 'production';
        delete process.env.VITEST;
        delete process.env.ALLOW_RUNTIME_DDL;

        expect(isStrictProductionMode()).toBe(true);
        expect(isRuntimeDdlAllowed()).toBe(false);

        // Without template in strict prod, Meta WhatsApp rejects unapproved free-form
        delete process.env.WHATSAPP_CLOUD_TEMPLATE_NAME;
        const blockedWa = await sendCustomOrderSmsOrWhatsapp({
          id: 'ORD-TPL-2',
          customerName: 'Aarav',
          phone: '9876543210',
          finalPayableAmount: 500,
          deliveryType: 'STORE_PICKUP'
        });
        expect(blockedWa.success).toBe(false);
        expect(blockedWa.error).toContain('WHATSAPP_CLOUD_TEMPLATE_NAME');

        // Without DLT template ID in strict prod, MSG91 SMS rejects
        delete process.env.WHATSAPP_CLOUD_ACCESS_TOKEN;
        delete process.env.WHATSAPP_CLOUD_PHONE_NUMBER_ID;
        process.env.MSG91_AUTH_KEY = 'msg91_key_test';
        delete process.env.MSG91_TEMPLATE_ID;
        const blockedSms = await sendCustomOrderSmsOrWhatsapp({
          id: 'ORD-TPL-3',
          customerName: 'Aarav',
          phone: '9876543210',
          finalPayableAmount: 500,
          deliveryType: 'STORE_PICKUP'
        });
        expect(blockedSms.success).toBe(false);
        expect(blockedSms.error).toContain('MSG91_TEMPLATE_ID');
      } finally {
        process.env.NODE_ENV = savedNodeEnv;
        if (savedVitest !== undefined) process.env.VITEST = savedVitest;
      }
    });
  });

  describe('6. Strict CORS & Multi-Instance DB Idempotency Guards', () => {
    it('allows only nexra3d.in, www.nexra3d.in, and explicitly configured Cloudflare origins; blocks arbitrary pages.dev/workers.dev', async () => {
      const savedAllowed = process.env.CLOUDFLARE_ALLOWED_ORIGINS;
      try {
        process.env.CLOUDFLARE_ALLOWED_ORIGINS = 'https://nexra3d-deploy.pages.dev';

        const okPrimary = await request(app)
          .options('/api/products')
          .set('Origin', 'https://nexra3d.in')
          .set('Access-Control-Request-Method', 'GET');
        expect(okPrimary.status).toBe(204);
        expect(okPrimary.headers['access-control-allow-origin']).toBe('https://nexra3d.in');

        const okWww = await request(app)
          .options('/api/products')
          .set('Origin', 'https://www.nexra3d.in')
          .set('Access-Control-Request-Method', 'GET');
        expect(okWww.status).toBe(204);
        expect(okWww.headers['access-control-allow-origin']).toBe('https://www.nexra3d.in');

        const okExplicitCf = await request(app)
          .options('/api/products')
          .set('Origin', 'https://nexra3d-deploy.pages.dev')
          .set('Access-Control-Request-Method', 'GET');
        expect(okExplicitCf.status).toBe(204);
        expect(okExplicitCf.headers['access-control-allow-origin']).toBe('https://nexra3d-deploy.pages.dev');

        const blockedPagesDev = await request(app)
          .options('/api/products')
          .set('Origin', 'https://arbitrary-thirdparty.pages.dev')
          .set('Access-Control-Request-Method', 'POST');
        expect(blockedPagesDev.status).toBe(403);

        const blockedWorkersDev = await request(app)
          .options('/api/products')
          .set('Origin', 'https://arbitrary-worker.workers.dev')
          .set('Access-Control-Request-Method', 'POST');
        expect(blockedWorkersDev.status).toBe(403);
      } finally {
        if (savedAllowed !== undefined) process.env.CLOUDFLARE_ALLOWED_ORIGINS = savedAllowed;
        else delete process.env.CLOUDFLARE_ALLOWED_ORIGINS;
      }
    });

    it('deduplicates concurrent custom-order creation, enforces qrLockUntil 409, and deduplicates concurrent webhooks at DB level', async () => {
      delete process.env.CASHFREE_APP_ID;
      delete process.env.CASHFREE_SECRET_KEY;

      const previewRes = await request(app)
        .post('/api/admin/custom-orders/preview')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          customerName: 'Parallel Buyer',
          phone: '9876501234',
          customOrderName: 'Dual Bracket',
          quantity: 1,
          unitPrice: 500,
          gstRate: 18,
          gstMode: 'EXCLUSIVE',
          deliveryType: 'STORE_PICKUP'
        });
      expect(previewRes.status).toBe(200);

      const payload = {
        customerName: 'Parallel Buyer',
        phone: '9876501234',
        customOrderName: 'Dual Bracket',
        quantity: 1,
        unitPrice: 500,
        gstRate: 18,
        gstMode: 'EXCLUSIVE',
        deliveryType: 'STORE_PICKUP',
        previewConfirmed: true,
        previewApprovalHash: previewRes.body.approvedPayloadHash
      };

      const [r1, r2] = await Promise.all([
        request(app).post('/api/admin/custom-orders').set('Authorization', `Bearer ${adminToken}`).send(payload),
        request(app).post('/api/admin/custom-orders').set('Authorization', `Bearer ${adminToken}`).send(payload)
      ]);

      expect([200, 201]).toContain(r1.status);
      expect([200, 201]).toContain(r2.status);
      expect(r1.body.customOrder.id).toBe(r2.body.customOrder.id);
      const statuses = [r1.status, r2.status].sort();
      expect(statuses).toEqual([200, 201]);

      const orderId = r1.body.customOrder.id;

      // Active qrLockUntil from another instance blocks QR regeneration with 409
      await (prisma as any).customOrder.update({
        where: { id: orderId },
        data: {
          expiresAt: new Date(Date.now() - 60_000),
          paymentStatus: 'EXPIRED',
          qrLockUntil: new Date(Date.now() + 30_000)
        }
      });

      const lockedRegenRes = await request(app)
        .post(`/api/admin/custom-orders/${orderId}/regenerate-qr`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(lockedRegenRes.status).toBe(409);

      // Clear lock and reset to AWAITING_PAYMENT for concurrent webhook verification
      await (prisma as any).customOrder.update({
        where: { id: orderId },
        data: {
          qrLockUntil: null,
          paymentStatus: 'AWAITING_PAYMENT',
          expiresAt: new Date(Date.now() + 3600_000)
        }
      });

      const secret = 'concurrent_webhook_secret';
      process.env.CASHFREE_WEBHOOK_SECRET = secret;
      const cfOrderId = r1.body.customOrder.cashfreeOrderId || r1.body.customOrder.razorpayOrderId;
      const whBody = JSON.stringify({
        type: 'PAYMENT_SUCCESS_WEBHOOK',
        data: {
          order: { order_id: cfOrderId, order_amount: 590 },
          payment: { cf_payment_id: `cf_pay_conc_${Date.now()}`, payment_amount: 590, payment_status: 'SUCCESS' }
        }
      });
      const ts = String(Date.now());
      const sig = crypto.createHmac('sha256', secret).update(`${ts}${whBody}`).digest('base64');

      const [wh1, wh2] = await Promise.all([
        request(app)
          .post('/api/webhooks/cashfree')
          .set('Content-Type', 'application/json')
          .set('x-webhook-timestamp', ts)
          .set('x-webhook-signature', sig)
          .send(whBody),
        request(app)
          .post('/api/webhooks/cashfree')
          .set('Content-Type', 'application/json')
          .set('x-webhook-timestamp', ts)
          .set('x-webhook-signature', sig)
          .send(whBody)
      ]);

      expect(wh1.status).toBe(200);
      expect(wh2.status).toBe(200);
      const dupFlags = [Boolean(wh1.body.duplicate), Boolean(wh2.body.duplicate)].sort();
      expect(dupFlags).toEqual([false, true]);
    });
  });
});

