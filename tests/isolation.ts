import assert from 'node:assert/strict';
import net from 'node:net';

// Supertest opens an ephemeral HTTP listener in this worker. Deny even
// loopback connections unless this worker owns the listening port.
const listeners = new Set<net.Server>();
const listen = net.Server.prototype.listen;
net.Server.prototype.listen = function (...args: any[]) {
  listeners.add(this);
  this.once('close', () => listeners.delete(this));
  return Reflect.apply(listen, this, args);
} as typeof listen;
const connect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args: any[]) {
  const options = Array.isArray(args[0]) ? args[0][0] : args[0];
  if (options?.host === '127.0.0.1' && !options.path && !options.lookup &&
      [...listeners].some(server => {
        const address = server.address();
        return address && typeof address !== 'string' && address.port === Number(options.port);
      })) return Reflect.apply(connect, this, args);
  throw new Error('Outbound connection forbidden in tests');
} as typeof connect;

// Cashfree, WhatsApp and notification clients use fetch. Individual tests
// can supply fixture responses. The socket guard remains after restoreAllMocks.
globalThis.fetch = async () => { throw new Error('External fetch forbidden in tests'); };
assert.equal(process.env.NODE_ENV, 'test');
assert.ok(process.env.VITEST_WORKER_ID);
assert.ok(!Object.keys(process.env).some(k => /^(DATABASE_URL|DIRECT_URL|POSTGRES|SUPABASE|VITE_SUPABASE)/i.test(k)));
for (const host of ['127.0.0.1', '192.0.2.1']) {
  assert.throws(() => new net.Socket().connect({ host, port: 5432 }), /Outbound connection forbidden/);
}
