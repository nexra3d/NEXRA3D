import { expect, it } from 'vitest';
import request from 'supertest';
import app from '../app';
import { createAdmin } from './accounts';
import { memoryStore } from '../src/lib/memoryDb';
import { blockedCustomerIds } from '../src/lib/authSecurity';
import { prisma } from '../src/lib/prisma';

it('keeps global custom order totals across pages, search and status filters', async () => {
  const { body } = await createAdmin({ name: 'Report', email: 'report@example.invalid', password: 'Report123!' });
  const get = async (path: string) => (await request(app).get('/api/admin/' + path)
    .set('Authorization', 'Bearer ' + body.token).expect(200)).body;
  const phone = '9876500123';
  await prisma.user.create({ data: {
    id: blockedCustomerIds[0], name: 'Blocked', phone, email: 'blocked@example.invalid', password: 'unused'
  } });
  // Replace only this isolated worker's seeded in-memory fixtures.
  const rows = memoryStore.collections.customOrder;
  const fixtures = Array.from({ length: 26 }, (_, i) => ({
    id: 'history-' + i, customerName: i === 22 ? 'Legacy Buyer' : 'Walk-in',
    phone: i === 21 ? phone : '9000000000', email: null,
    createdAt: new Date(Date.now() - i * 60000), expiresAt: new Date(Date.now() + 3600000),
    paymentStatus: ['AWAITING_PAYMENT', 'EXPIRED', 'CANCELLED'][i - 23] ?? 'PAID',
    amount: i === 22 ? 1501 : 999,
    finalPayableAmount: i < 19 ? 800 : [1425.82, 2000, 2000, null][i - 19] ?? null
  }));
  const seed = rows.splice(0, rows.length, ...fixtures);
  try {
    const first = await get('custom-orders?page=1');
    expect(first.customOrders).toHaveLength(20);
    expect(first.hasMore).toBe(true);
    expect(first.customOrders.reduce((sum: number, o: any) =>
      sum + Math.round(o.finalPayableAmount * 100), 0)).toBe(1662582);
    expect(first.summary).toEqual({ total: 26, awaiting: 1, paid: 23, expired: 1, cancelled: 1, totalCollected: 22126.82 });
    const next = await get('custom-orders?page=2');
    const cursorPage = await get('custom-orders?cursor=' + first.nextCursor);
    expect(cursorPage.customOrders).toEqual(next.customOrders);
    expect(next.summary).toEqual(first.summary);
    expect(next.hasMore).toBe(false);
    expect(new Set([...first.customOrders, ...next.customOrders].map(o => o.id)).size).toBe(26);
    const paid = await get('custom-orders?status=PAID&page=2');
    expect(paid.total).toBe(23);
    expect(paid.customOrders).toHaveLength(3);
    expect(paid.customOrders.some((o: any) => o.phone === phone)).toBe(true);
    const search = await get('custom-orders?format=object&search=LEGACY');
    expect(search.total).toBe(1);
    expect(search.customOrders[0].id).toBe('history-22');
    expect(search.summary).toEqual(first.summary);
    expect(await get('analytics')).toMatchObject({ customOrdersPaidCount: 23, customOrdersRevenue: 22126.82 });
  } finally {
    rows.splice(0, rows.length, ...seed);
  }
});
