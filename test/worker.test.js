import test from 'node:test';
import assert from 'node:assert/strict';
import { createVfs } from '../worker/vfs.js';
import { createUploadStore } from '../worker/upload-store.js';
import { createMiniIo } from '../worker/mini-io.js';
import { createApp, json, raw } from '../worker/mini-router.js';

// ---------- vfs ----------
test('vfs behaves like the fs calls the stores use, and reports every change', async () => {
  const log = [];
  const vfs = createVfs({ persist: (op, p) => log.push(`${op}:${p}`) });
  await vfs.promises.mkdir('/data/x', { recursive: true });
  await vfs.promises.writeFile('/data/x/a.json.tmp', '{"a":1}');
  await vfs.promises.rename('/data/x/a.json.tmp', '/data/x/a.json');
  await vfs.promises.writeFile('/data/x/b.json', '{"b":2}');
  assert.deepEqual((await vfs.promises.readdir('/data/x')).sort(), ['a.json', 'b.json']);
  assert.equal(await vfs.promises.readFile('/data/x/a.json', 'utf8'), '{"a":1}');
  await vfs.promises.access('/data/x');
  await vfs.promises.unlink('/data/x/b.json');
  await assert.rejects(vfs.promises.readFile('/data/x/b.json', 'utf8'), { code: 'ENOENT' });
  await assert.rejects(vfs.promises.access('/nope/marker'), { code: 'ENOENT' });
  assert.deepEqual(log, ['set:/data/x/a.json.tmp', 'delete:/data/x/a.json.tmp', 'set:/data/x/a.json', 'set:/data/x/b.json', 'delete:/data/x/b.json']);
  vfs.sync.writeFileSync('/data/accounts/accounts.json', '[]');
  assert.ok(vfs.sync.existsSync('/data/accounts/accounts.json'));
  assert.ok(vfs.sync.existsSync('/data/accounts'));
  assert.equal(vfs.sync.readFileSync('/data/accounts/accounts.json', 'utf8'), '[]');
});

// ---------- upload store ----------
test('upload store round-trips big files in chunks and deletes them', async () => {
  const map = new Map();
  const storage = {
    put: async (entries) => Object.entries(entries).forEach(([k, v]) => map.set(k, v)),
    get: async (k) => map.get(k),
    delete: async (keys) => keys.forEach((k) => map.delete(k)),
  };
  const store = createUploadStore(storage);
  const data = Uint8Array.from({ length: 2_500_000 }, (_, i) => i % 251);
  await store.put('a.png', data);
  assert.equal(map.size, 4); // meta + 3 chunks
  assert.deepEqual(await store.get('a.png'), data);
  assert.equal(await store.get('missing'), null);
  await store.remove('a.png');
  assert.equal(map.size, 0);
});

// ---------- mini io ----------
const fakeWs = () => {
  const listeners = {};
  return {
    sent: [],
    closed: false,
    send(t) {
      this.sent.push(JSON.parse(t));
    },
    close() {
      this.closed = true;
      (listeners.close ?? []).forEach((f) => f({}));
    },
    addEventListener(type, fn) {
      (listeners[type] ??= []).push(fn);
    },
    say(msg) {
      (listeners.message ?? []).forEach((f) => f({ data: JSON.stringify(msg) }));
    },
  };
};

test('mini io: auth middleware, rooms, acks, broadcast and disconnect', () => {
  const io = createMiniIo();
  io.use((socket, next) => (socket.handshake.auth.code === '1234' ? next() : next(new Error('room-not-found'))));
  const gone = [];
  io.on('connection', (socket) => {
    socket.join('1234');
    socket.join(`1234:${socket.handshake.auth.role}`);
    socket.on('echo', (data, ack) => ack?.({ ok: true, got: data }));
    socket.on('disconnect', () => gone.push(socket.id));
  });
  const bad = fakeWs();
  io.accept(bad, { code: '9999' });
  assert.deepEqual(bad.sent, [{ x: 'connect_error', d: 'room-not-found' }]);
  assert.ok(bad.closed);

  const host = fakeWs();
  const phone = fakeWs();
  io.accept(host, { code: '1234', role: 'host' });
  io.accept(phone, { code: '1234', role: 'play' });
  assert.deepEqual(host.sent[0], { x: 'connected' });
  phone.say({ e: 'echo', d: { n: 1 }, i: 7 });
  assert.deepEqual(phone.sent.at(-1), { a: 7, d: { ok: true, got: { n: 1 } } });
  phone.say({ e: 'echo' }); // no ack requested: handler gets undefined and must not crash the server
  io.to('1234:host').to('1234:play').emit('state', { v: 1 });
  assert.deepEqual(host.sent.at(-1), { e: 'state', d: { v: 1 } });
  assert.deepEqual(phone.sent.at(-1), { e: 'state', d: { v: 1 } });
  assert.equal(io.socketsIn('1234:play').length, 1);
  io.in('1234').disconnectSockets();
  assert.equal(io.size, 0);
  assert.equal(gone.length, 2);
  assert.equal(io.socketsIn('1234').length, 0);
});

// ---------- mini router ----------
const call = (app, method, path, { body, headers = {} } = {}) =>
  app.handle(new Request(`https://x.test${path}`, { method, headers, body: body === undefined ? undefined : typeof body === 'string' || body instanceof Uint8Array ? body : JSON.stringify(body) }), { ip: '1.2.3.4' });

test('mini router: routes, params, use-prefix middleware, json, raw, errors', async () => {
  const app = createApp();
  const order = [];
  app.get('/api/info', (req, res) => res.json({ ok: true, ip: req.ip }));
  app.use(['/api/templates'], (req, res, next) => {
    order.push('guard');
    if (req.get('x-session') !== 'good') return res.status(401).json({ error: 'Log in to continue.' });
    return next();
  }, json({ limit: '1kb' }));
  app.post('/api/templates', (req, res) => res.status(201).json({ got: req.body }));
  app.get('/api/templates/:id', async (req, res) => res.json({ id: req.params.id, q: req.query.x }));
  app.post('/api/uploads', raw({ limit: '10b' }), (req, res) => res.json({ n: req.body.length, head: req.body.subarray(0, 2).toString() }));
  app.get('/boom', async () => {
    throw new Error('kaboom');
  });
  app.get('/avatar.png', (req, res) => res.set({ 'Content-Type': 'image/png' }).send(Buffer.from([1, 2, 3])));
  app.use((error, req, res, _next) => res.status(500).json({ error: `handled ${error.message}` }));

  let r = await call(app, 'GET', '/api/info');
  assert.deepEqual(await r.json(), { ok: true, ip: '1.2.3.4' });
  r = await call(app, 'GET', '/api/templates/abc?x=5');
  assert.equal(r.status, 401);
  r = await call(app, 'GET', '/api/templates/abc%20d?x=5', { headers: { 'x-session': 'good' } });
  assert.deepEqual(await r.json(), { id: 'abc d', q: '5' });
  r = await call(app, 'POST', '/api/templates', { body: { a: 1 }, headers: { 'x-session': 'good', 'content-type': 'application/json' } });
  assert.equal(r.status, 201);
  assert.deepEqual(await r.json(), { got: { a: 1 } });
  r = await call(app, 'POST', '/api/templates', { body: { big: 'x'.repeat(2000) }, headers: { 'x-session': 'good', 'content-type': 'application/json' } });
  assert.equal(r.status, 413);
  r = await call(app, 'POST', '/api/uploads', { body: Uint8Array.from([80, 78, 71]) });
  assert.deepEqual(await r.json(), { n: 3, head: 'PN' });
  r = await call(app, 'POST', '/api/uploads', { body: new Uint8Array(20) });
  assert.equal(r.status, 413);
  r = await call(app, 'GET', '/boom');
  assert.deepEqual(await r.json(), { error: 'handled kaboom' });
  r = await call(app, 'GET', '/avatar.png');
  assert.equal(r.headers.get('content-type'), 'image/png');
  assert.deepEqual([...new Uint8Array(await r.arrayBuffer())], [1, 2, 3]);
  r = await call(app, 'GET', '/nothing');
  assert.equal(r.status, 404);
});
