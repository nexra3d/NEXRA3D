// Run only via stage.py. No dotenv inputs and no inherited integration keys.
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { tsImport } from 'tsx/esm/api';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import express from 'express';
import axios from 'axios';

const env = process.env;
const mode = process.argv[2];
const offline = mode !== 'sandbox';
const check = ['verify','prepare'].includes(mode);
const local = 'https://127.0.0.1:9443';
const webhook = '/api/payments/cashfree/webhook';
const dbUrl = new URL(env.DATABASE_URL);
const ensure = (ok, msg) => { if (!ok) throw Error(msg); };
ensure(['prepare','verify','start','sandbox'].includes(mode) && env.NEXRA_LOCAL_STAGE === '1' &&
  env.NODE_ENV === 'production' && env.CASHFREE_ENV === 'SANDBOX' && env.VITE_CASHFREE_ENV === 'sandbox' &&
  env.ALLOW_RUNTIME_DDL === 'false' && env.CUSTOM_ORDER_ADVANCE_PAYMENTS_ENABLED === 'true' &&
  !fs.existsSync('.env') && !fs.existsSync('/app/.dev.env.json') &&
  !Object.keys(env).some(k => /^(SUPABASE|VITE_SUPABASE|DIRECT_URL|DELHIVERY|RESEND|TWILIO|SMTP|NIMBUSPOST|CASHFREE_CLIENT|VITEST)/.test(k)),
  'Unexpected staging configuration');
ensure(dbUrl.hostname === '127.0.0.1' && dbUrl.pathname === '/nx_synthetic_stage' && dbUrl.username === 'nx_stage_app' &&
  !dbUrl.search && !dbUrl.hash && dbUrl.port && fs.existsSync('identity.json'), 'Local staging identity required');
const identity = JSON.parse(fs.readFileSync('identity.json','utf8'));
ensure(identity.system === env.NX_STAGE_ID && identity.port === dbUrl.port, 'Unexpected cluster');
const db = new PrismaClient();
const [server] = await db.$queryRaw`SELECT current_user::text AS role,current_database() AS db,system_id,
  inet_server_addr()::text AS ip, inet_server_port() AS port FROM nx_stage_identity`;
ensure(server?.db === 'nx_synthetic_stage' && server.role === 'nx_stage_app' && server.ip === '127.0.0.1/32'
  && server.system_id === env.NX_STAGE_ID && String(server.port) === dbUrl.port, 'Staging marker mismatch');

const users = ['admin','buyer','other'].map(name => name+'@example.invalid');
const adminPassword = env.NX_ADMIN_PASSWORD || crypto.randomBytes(32).toString('hex');
const customerPassword = env.NX_CUSTOMER_PASSWORD || crypto.randomBytes(32).toString('hex');
delete env.NX_ADMIN_PASSWORD;
delete env.NX_CUSTOMER_PASSWORD;
if (mode === 'prepare' || !check) {
  const passwords = await Promise.all([adminPassword,customerPassword].map(p => bcrypt.hash(p,10)));
  await db.$transaction(async tx => {
    for (const [i,email] of users.entries()) {
      const password = passwords[i ? 1 : 0];
      await tx.user.upsert({where:{email},create:{email,password,name:'Stage '+email.split('@')[0],
        emailVerified:true,role:i ? 'CUSTOMER':'ADMIN'},update:{password}});
    }
    if (mode !== 'prepare') return;
    const category = await tx.category.create({data:{name:'Stage prototypes',slug:'stage-prototypes'}});
    for (let i=1;i<=3;i++) await tx.product.create({data:{
      name:'Sample housing '+i,sku:'STAGE-'+i,slug:'stage-'+i,categoryId:category.id,
      price:100*i,mrp:110*i,stockQuantity:10
    }});
    const now = Date.now();
    for (let i=1;i<=24;i++) await tx.customOrder.create({data:{
      id:'SYN-'+String(i).padStart(3,'0'), customerName:'Stage buyer',email:users[1],phone:'9999999999',
      customOrderName:'Fixture '+i, amount:100, finalPayableAmount:100, deliveryType:'STORE_PICKUP',
      createdAt:new Date(now-i*60000), paymentStatus:i<=22?'PAID':i===23?'CANCELLED':'EXPIRED',
      paidAt:i<=22?new Date(now-i*60000):null, expiresAt:i===24?new Date(now-10000):null
    }});
  });
}
const count = await db.customOrder.count();
ensure(count>=24 && await db.product.count()>=3 && await db.user.count()>=3,'Missing staging fixtures');
console.log('Verified synthetic fixtures. Custom order count:',count);
await db.$disconnect();

// Payment Gateway fetch is the only permitted external server transport.
// Do not forward redirects, real customer contacts, messaging or shipping calls.
const nativeFetch = globalThis.fetch;
const deny = () => { throw Error('External transport blocked in staging'); };
globalThis.fetch = async (input, init={}) => {
  const url = new URL(String(input));
  if (offline || url.origin !== 'https://sandbox.cashfree.com' || url.username || url.password ||
      !/^\/pg\/orders(?:\/[a-zA-Z0-9_-]+(?:\/payments)?)?$/.test(url.pathname)) return deny();
  const headers = new Headers(init.headers);
  if (headers.get('x-client-id') !== env.CASHFREE_APP_ID || headers.get('x-client-secret') !== env.CASHFREE_SECRET_KEY) return deny();
  if (init.method === 'POST') {
    const body = JSON.parse(init.body);
    if (body.order_currency !== 'INR' || !body.customer_details || url.pathname !== '/pg/orders') return deny();
    body.customer_details = {customer_id:'nx_synthetic',customer_name:'Stage buyer',
      customer_email:users[1],customer_phone:'9999999999'};
    for (const callback of Object.values(body.order_meta || {})) if (new URL(callback).origin !== env.APP_URL) return deny();
    init = {...init,body:JSON.stringify(body)};
  }
  return nativeFetch(url, {...init,redirect:'error'});
};
axios.defaults.adapter = deny;
const request = https.request;
http.request = http.get = https.request = https.get = deny;
const { getCashfreeConfig } = await tsImport('../src/lib/cashfree.ts',import.meta.url);
const cfg = getCashfreeConfig();
ensure(cfg.baseUrl==='https://sandbox.cashfree.com/pg' && cfg.environment==='SANDBOX' &&
       cfg.isConfigured === !offline,'Unexpected provider configuration');
if (offline) {
  // Use an ephemeral key for the local signature checks only.
  env.CASHFREE_WEBHOOK_SECRET = crypto.randomBytes(32).toString('hex');
}
const { app } = await tsImport('../app.ts',import.meta.url);
const tls = {cert:fs.readFileSync('stage.crt'),key:fs.readFileSync('stage.key'),minVersion:'TLSv1.2'};
const assets = express.static('web',{index:false,redirect:false,dotfiles:'deny'});
const policy = "default-src 'self'; connect-src 'self' https://sandbox.cashfree.com https://payments-test.cashfree.com https://sdk.cashfree.com; script-src 'self' 'unsafe-inline' https://sdk.cashfree.com; frame-src https://sandbox.cashfree.com https://payments-test.cashfree.com https://sdk.cashfree.com; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; font-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'";
function router(publicOnly) {
  const gateway = express();
  gateway.disable('x-powered-by');
  gateway.use((req,res,next)=>{
    const path = req.path;
    const query = req.url.split('?')[0];
    if (query !== path || /[%\\]|\.\.|\/\//.test(path)) return res.sendStatus(400);
    if (req.headers.origin && ![local,env.APP_URL].includes(req.headers.origin)) return res.sendStatus(403);
    if (publicOnly) {
      const allowed = (req.method==='POST' && (path===webhook || /^\/api\/custom-orders\/[\w-]+\/verify-payment$/.test(path))) ||
        (req.method==='GET' && (/^\/custom-pay\/[\w-]+$/.test(path) ||
          /^\/api\/custom-orders\/[\w-]+\/(checkout-session|qr\.png)$/.test(path) ||
          /^\/assets\/[\w.-]+$/.test(path) || /^\/[\w.-]+\.(png|ico|svg|webp)$/.test(path)));
      if (!allowed) return res.sendStatus(404);
      delete req.headers.authorization;
      delete req.headers.cookie;
      delete req.headers['x-auth-token'];
    }
    if (offline && !check && path===webhook) return res.sendStatus(503);
    if (offline && req.method==='POST' && (path==='/api/admin/custom-orders' ||
        /\/(regenerate-qr|collection)$/.test(path))) return res.status(503).json({error:'Sandbox credentials required. Preview only.'});
    res.set({'Content-Security-Policy':policy,'Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'});
    if (path.startsWith('/api/')) return app(req,res);
    next();
  });
  gateway.use(assets);
  gateway.get('*',(_,res)=>res.sendFile('index.html',{root:'web'}));
  return gateway;
}
const listen = (server,port) => new Promise((resolve,reject) => {
  server.once('error',reject).listen(port,'127.0.0.1',()=>resolve(server));
});
const ui = await listen(https.createServer(tls,router(false)),9443);
const ingress = await listen(https.createServer(tls,router(true)),9444);
console.log('Local admin',local+'/login','| Sandbox gateway:',offline?'offline':'test only');
console.log('Restricted HTTPS ingress https://127.0.0.1:9444'+webhook);
if (!offline) console.log('Expected public webhook',env.APP_URL+webhook);
if (check) {
  const call = (port,path,body,headers={}) => new Promise((resolve,reject)=>{
    const req = request({hostname:'127.0.0.1',port,path,ca:tls.cert,method:body?'POST':'GET',
      headers:{'Content-Type':'application/json',...headers}},res=>{
      let data='';
      res.on('data',chunk=>data+=chunk);
      res.on('end',()=>resolve({code:res.statusCode,data}));
    });
    req.on('error',reject);
    req.end(body);
  });
  assert.equal((await call(9443,'/login')).code,200);
  assert.equal((await call(9444,'/api/admin/custom-orders')).code,404);
  assert.equal((await call(9444,'/api/custom-orders/SYN-001/checkout-session')).code,404);
  const body = JSON.stringify({type:'STAGING_PING',data:{order:{order_id:'cf_nxpay_nonpayment_probe'}}});
  assert.equal((await call(9444,webhook,body)).code,400);
  const t=String(Date.now());
  const sig=crypto.createHmac('sha256',env.CASHFREE_WEBHOOK_SECRET).update(t+body).digest('base64');
  assert.equal((await call(9444,webhook,body,{'x-webhook-timestamp':t,'x-webhook-signature':sig})).code,200);
  if (mode==='prepare') {
    const login = await call(9443,'/api/auth/login',JSON.stringify({email:users[0],password:adminPassword}));
    assert.equal(login.code,200);
    const headers={Authorization:'Bearer '+JSON.parse(login.data).token};
    const list=await call(9443,'/api/admin/custom-orders?page=1',null,headers);
    assert.equal(list.code,200);
    const json=JSON.parse(list.data);
    assert.equal(json.advanceEnabled,true);
    assert.equal(json.summary.totalCollected,2200);
    assert.equal(json.customOrders.length,20);
    assert.equal(json.pagination.total,24);
    const preview=await call(9443,'/api/admin/custom-orders/preview',JSON.stringify({
      customerName:'Stage buyer',phone:'9999999999',email:users[1],customOrderName:'Test housing',
      quantity:1,unitPrice:10000,gstMode:'INCLUSIVE',gstRate:18,deliveryType:'STORE_PICKUP',
      collection:{type:'PERCENT',value:'30'}}),headers);
    assert.equal(preview.code,200);
    assert.equal(JSON.parse(preview.data).preview.advancePaise,300000);
    console.log('PASS admin login, pagination, totals and signed advance preview');
  }
  console.log('PASS private HTTPS, restricted ingress and signed/unsigned nonpayment probes');
  ui.close(); ingress.close();
  process.exit(0);
}
