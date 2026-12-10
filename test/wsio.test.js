import test from 'node:test';
import assert from 'node:assert/strict';
import { io as wsio, wsUrl } from '../client/src/lib/wsio.js';
import { createMiniIo } from '../worker/mini-io.js';

// A fake browser WebSocket wired to the server side of createMiniIo.
function makeNet(serverIo) {
  const sockets = [];
  class FakeWebSocket {
    constructor(url) {
      this.url = url;
      this.listeners = { message: [], close: [], error: [] };
      this.closed = false;
      sockets.push(this);
      const auth = JSON.parse(decodeURIComponent(new URL(url, 'http://x').searchParams.get('a')));
      // the server's end of the same pipe
      this.server = {
        send: (text) => queueMicrotask(() => this.deliver('message', { data: text })),
        close: () => this.end(),
        addEventListener: (type, fn) => (this.serverListeners[type] ??= []).push(fn),
      };
      this.serverListeners = {};
      queueMicrotask(() => serverIo.accept(this.server, auth));
    }
    addEventListener(type, fn) {
      this.listeners[type].push(fn);
    }
    deliver(type, event = {}) {
      for (const fn of this.listeners[type] ?? []) fn(event);
    }
    send(text) {
      if (this.closed) throw new Error('closed');
      queueMicrotask(() => (this.serverListeners.message ?? []).forEach((fn) => fn({ data: text })));
    }
    close() {
      this.end();
    }
    end() {
      if (this.closed) return;
      this.closed = true;
      queueMicrotask(() => {
        this.deliver('close');
        (this.serverListeners.close ?? []).forEach((fn) => fn());
      });
    }
  }
  return { FakeWebSocket, sockets };
}

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));
const options = (net) => ({ location: { protocol: 'http:', host: 'test.local' }, WebSocketImpl: net.FakeWebSocket, reconnectionDelay: 5, reconnectionDelayMax: 20, random: () => 0.5 });

test('wsUrl puts the auth JSON in the query and picks ws/wss', () => {
  const url = wsUrl({ role: 'play', code: 'AB12' }, { protocol: 'https:', host: 'x.example' });
  assert.match(url, /^wss:\/\/x\.example\/ws\?a=/);
  assert.deepEqual(JSON.parse(decodeURIComponent(url.split('a=')[1])), { role: 'play', code: 'AB12' });
  assert.match(wsUrl({}, { protocol: 'http:', host: 'localhost:5173' }), /^ws:\/\/localhost:5173\/ws/);
});

test('connects, sends auth, receives events and acks', async () => {
  const server = createMiniIo();
  const seen = [];
  server.on('connection', (s) => {
    seen.push(s.handshake.auth);
    s.on('ping', (data, ack) => ack?.({ ok: true, echo: data }));
    s.emit('state', { hello: 1 });
  });
  const net = makeNet(server);
  const client = wsio({ auth: { role: 'play', code: 'ZZ' }, ...options(net) });
  const events = [];
  client.on('connect', () => events.push('connect'));
  client.on('state', (d) => events.push(['state', d]));
  await tick();
  assert.equal(client.connected, true);
  assert.deepEqual(seen, [{ role: 'play', code: 'ZZ' }]);
  assert.deepEqual(events, ['connect', ['state', { hello: 1 }]]);
  const reply = await new Promise((resolve) => client.timeout(100).emit('ping', { n: 7 }, (err, r) => resolve([err, r])));
  assert.deepEqual(reply, [null, { ok: true, echo: { n: 7 } }]);
  client.disconnect();
});

test('timeout(): errors when the server never answers, and when offline', async () => {
  const server = createMiniIo();
  server.on('connection', (s) => s.on('silent', () => {}));
  const net = makeNet(server);
  const client = wsio({ auth: {}, ...options(net) });
  await tick();
  const slow = await new Promise((resolve) => client.timeout(20).emit('silent', {}, (err) => resolve(err)));
  assert.equal(slow.message, 'timeout');
  client.disconnect();
  const offline = await new Promise((resolve) => client.timeout(20).emit('silent', {}, (err) => resolve(err)));
  assert.ok(offline instanceof Error);
});

test('a refusal from a server middleware is reported once and never retried', async () => {
  const server = createMiniIo();
  server.use((socket, next) => next(new Error('room-not-found')));
  const net = makeNet(server);
  const client = wsio({ auth: { code: 'NOPE' }, ...options(net) });
  const errors = [];
  client.on('connect_error', (e) => errors.push(e.message));
  await tick(80);
  assert.deepEqual(errors, ['room-not-found']);
  assert.equal(net.sockets.length, 1);
  assert.equal(client.connected, false);
  client.disconnect();
});

test('reconnects after the server drops it, firing disconnect then connect again', async () => {
  const server = createMiniIo();
  let first;
  server.on('connection', (s) => (first ??= s));
  const net = makeNet(server);
  const client = wsio({ auth: {}, ...options(net) });
  const events = [];
  client.on('connect', () => events.push('connect'));
  client.on('disconnect', () => events.push('disconnect'));
  await tick();
  first.disconnect(); // server hangs up
  await tick(80);
  assert.deepEqual(events, ['connect', 'disconnect', 'connect']);
  assert.equal(client.connected, true);
  assert.equal(net.sockets.length, 2);
  client.disconnect();
});

test('disconnect() is final: no reconnect, and a manual disconnect event fires once', async () => {
  const server = createMiniIo();
  const net = makeNet(server);
  const client = wsio({ auth: {}, ...options(net) });
  const events = [];
  client.on('disconnect', () => events.push('disconnect'));
  await tick();
  client.disconnect();
  await tick(60);
  assert.deepEqual(events, ['disconnect']);
  assert.equal(net.sockets.length, 1);
  client.connect(); // the page wake-up path can bring it back
  await tick();
  assert.equal(client.connected, true);
  client.disconnect();
});

test('emit while offline is dropped, never queued', async () => {
  const server = createMiniIo();
  const got = [];
  server.on('connection', (s) => s.on('buzz', (d) => got.push(d)));
  const net = makeNet(server);
  const client = wsio({ auth: {}, ...options(net) });
  client.emit('buzz', { early: true }); // not connected yet
  await tick();
  client.emit('buzz', { ok: true });
  await tick();
  assert.deepEqual(got, [{ ok: true }]);
  client.disconnect();
});
