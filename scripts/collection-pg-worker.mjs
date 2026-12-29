// Only the standalone local cluster harness supplies this one-use credential.
import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
const [, , mode, port] = process.argv;
const password = process.env.NX_AUDIT_PASSWORD;
assert(/^\d{4,5}$/.test(port) && /^[a-f0-9]{48}$/.test(password));
assert(!process.env.DATABASE_URL && !fs.existsSync('.env') && !fs.existsSync('/app/.dev.env.json'));
process.env.DATABASE_URL = 'postgresql://nx_app:' + password + '@127.0.0.1:' + port + '/nx_audit?connection_limit=2';
process.env.NODE_ENV = 'production';
process.env.CUSTOM_ORDER_ADVANCE_PAYMENTS_ENABLED = 'true';
process.env.JWT_SECRET = randomUUID();
globalThis.fetch = async () => { throw Error('External services forbidden'); };
const db = new PrismaClient();
const [identity] = await db.$queryRaw`SELECT current_user::text AS name, current_database() AS db,
  pg_backend_pid() AS pid, has_table_privilege(current_user,'collection_receipts','DELETE') AS can_delete`;
assert.equal(identity.name,'nx_app');
assert.equal(identity.db,'nx_audit');
assert.equal(identity.can_delete,false);
console.log(mode, identity);
const { settle, claimAdvance } = await tsImport('../src/lib/collections.ts', import.meta.url);
const reference = 'cf_nxpay_local';
const payment = { payment_amount: 30, payment_status: 'SUCCESS', payment_currency: 'INR',
  payment_time: new Date().toISOString(), cf_payment_id: 'synthetic-final' };
const attempt = { id: 'balance', kind: 'BALANCE', customOrderId: 'local', cashfreeOrderId: reference,
  requestedPaise: 3000, expiresAt: new Date(Date.now()+3600000), status: 'ACTIVE' };
if (mode === 'prepare') {
  await db.customOrder.create({data:{id:'race',customerName:'Synthetic',phone:'0000000000',amount:100}});
  await claimAdvance({ id:'local', customerName:'Synthetic', phone:'0000000000', amount:100,
    cashfreeOrderId:'cf_nxpay_first' },7000);
  await assert.rejects(db.collectionAttempt.create({data:attempt}), { code:'P2002' });
  await db.collectionAttempt.updateMany({ data:{status:'EXPIRED'} });
  await assert.rejects(db.collectionAttempt.create({data:{...attempt,cashfreeOrderId:'cf_nxpay_first'}}), {code:'P2002'});
  await db.collectionAttempt.create({data:attempt});
  await db.customOrder.update({where:{id:'local'},data:{cashfreeOrderId:reference}});
  await db.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM custom_orders WHERE id='local' FOR UPDATE`;
    await assert.rejects(db.$transaction(async other => {
      await other.$executeRawUnsafe("SET LOCAL lock_timeout = '150ms'");
      await other.$queryRaw`SELECT id FROM custom_orders WHERE id='local' FOR UPDATE`;
    }), e => e.meta?.code === '55P03');
  });
  await settle('cf_nxpay_first',{...payment,cf_payment_id:'synthetic-late',payment_amount:70},'WEBHOOK');
  assert.match((await db.collectionReceipt.findFirst()).review,/LATE/);
  assert.equal((await db.customOrder.findUnique({where:{id:'local'}})).paymentStatus,'PARTIALLY_PAID');
  await assert.rejects(db.$transaction(async tx => {
    await tx.collectionAttempt.update({where:{id:'balance'},data:{status:'VERIFIED'}});
    await tx.collectionReceipt.create({data:{id:'rolled-back',attemptId:'balance',verifiedPaise:3000,
      acknowledgement:'fixture',paidAt:new Date(),source:'WEBHOOK'}});
    throw Error('injected rollback');
  }), /injected rollback/);
  assert.equal(await db.collectionReceipt.count(),1);
  assert.equal((await db.collectionAttempt.findUnique({where:{id:'balance'}})).status,'ACTIVE');
  console.log('PASS unique claims, references, row lock, delayed settlement, transaction rollback');
} else if (mode === 'fail') {
  // Inject an actual DB privilege failure after the receipt insert, before commit.
  await assert.rejects(settle(reference,payment,'WEBHOOK'),/permission denied|denied access/i);
  assert.equal(await db.collectionReceipt.count(),1);
  assert.equal((await db.collectionAttempt.findUnique({where:{id:'balance'}})).status,'ACTIVE');
  assert.equal((await db.customOrder.findUnique({where:{id:'local'}})).paymentStatus,'PARTIALLY_PAID');
  console.log('PASS actual settlement rollback and FK delete restrictions');
} else if (mode === 'reserve') {
  try {
    await db.collectionAttempt.create({data:{...attempt,id:randomUUID(),customOrderId:'race',cashfreeOrderId:randomUUID()}});
  } catch (e) { assert.equal(e.code,'P2002'); }
} else if (mode === 'settle') {
  const result = await settle(reference,payment,'WEBHOOK');
  assert.equal(result.paymentStatus,'PAID');
} else if (mode === 'verify') {
  assert.equal(await db.collectionReceipt.count(),2);
  assert.equal(Number((await db.collectionReceipt.aggregate({_sum:{verifiedPaise:true}}))._sum.verifiedPaise),10000);
  assert.equal(await db.invoiceGenerationJob.count({where:{customOrderId:'local',status:'PENDING'}}),1);
  console.log('PASS restart, one receipt per payment, one durable invoice job');
} else if (mode === 'invoice') {
  const invoice = await db.invoice.findUnique({where:{id:'old'}});
  const id = randomUUID();
  try {
    await db.invoice.create({data:{...invoice,id,invoiceNumber:'SYN/'+id,customOrderId:'local'}});
  } catch (e) { assert.equal(e.code,'P2002'); }
}
await db.$disconnect();
