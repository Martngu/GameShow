// End-to-end check against a RUNNING Worker (npx wrangler dev --local, or a deployed URL):
//   MARTIN_PASSWORD=... BASE=http://localhost:8787 node scripts/e2e-local.mjs
// Uses the real browser socket client (client/src/lib/wsio.js) and Node's built-in WebSocket.
import assert from 'node:assert/strict';
import { io } from '../client/src/lib/wsio.js';

const BASE = process.env.BASE ?? 'http://localhost:8787';
const PASSWORD = process.env.MARTIN_PASSWORD;
assert.ok(PASSWORD, 'set MARTIN_PASSWORD to the value the Worker was started with');
const location = new URL(BASE);

const call = async (method, path, { body, token, hostKey } = {}) => {
  const headers = {};
  if (token) headers['x-session'] = token;
  if (hostKey) headers['x-host-key'] = hostKey;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const res = await fetch(BASE + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let data = text;
  try { data = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, data };
};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const connect = (auth) => {
  const socket = io({ auth, location, reconnectionDelay: 100 });
  socket.last = null;
  socket.errors = [];
  socket.on('state', (s) => (socket.last = s));
  socket.on('connect_error', (e) => socket.errors.push(e.message));
  return socket;
};
const ask = (socket, event, data) => new Promise((resolve) => socket.timeout(4000).emit(event, data, (err, reply) => resolve(err ? { ok: false, error: err.message } : reply)));
const until = async (fn, what) => { for (let i = 0; i < 50; i++) { if (fn()) return; await wait(100); } assert.fail(`timed out: ${what}`); };

const login = await call('POST', '/api/auth/login', { body: { username: 'martin', password: PASSWORD } });
assert.equal(login.status, 200, JSON.stringify(login.data));
const token = login.data.token;
const shows = await call('GET', '/api/templates', { token });
assert.ok(shows.data.length >= 2, 'sample shows were seeded');
const { code, hostKey, screenKey } = (await call('POST', '/api/rooms', { token })).data;
assert.ok(code && hostKey && screenKey);
console.log('room', code);

const bad = connect({ role: 'host', code, hostKey: 'wrong' });
await until(() => bad.errors.length, 'refusal');
assert.equal(bad.errors[0], 'host-key');
bad.disconnect();

const host = connect({ role: 'host', code, hostKey });
const screen = connect({ role: 'screen', code, screenKey });
const phone = connect({ role: 'play', code });
await until(() => host.last && screen.last && phone.last, 'first states');
assert.deepEqual((await call('POST', `/api/rooms/${code}/load`, { token, hostKey, body: { id: 'sample-show' } })).data, { ok: true });
const joined = await ask(phone, 'player:join', { name: 'Ada' });
assert.equal(joined.ok, true, joined.error);
await until(() => host.last?.players?.length === 1, 'host sees player');

const show = (await call('GET', '/api/templates/sample-show', { token })).data;
const clueId = show.rounds[0].categories[0].clues[0].id;
assert.equal((await ask(host, 'host:action', { type: 'round.goto', payload: { index: 0 } })).ok, true);
assert.equal((await ask(host, 'host:action', { type: 'board.open', payload: { clueId } })).ok, true);
const buzz = await ask(phone, 'player:buzz', {});
assert.equal(buzz.result, 'won', JSON.stringify(buzz));
assert.equal((await ask(host, 'host:action', { type: 'judge', payload: { verdict: 'correct' } })).ok, true);
await until(() => host.last.players[0].score > 0, 'score');
console.log('score', host.last.players[0].score);

// phone drops, reconnects by itself, resumes with its token
const playerToken = host.last.players[0].token ?? phone.last?.token;
const events = [];
phone.on('connect', () => events.push('connect'));
phone.on('disconnect', () => events.push('disconnect'));
phone.disconnect();
phone.connect();
await until(() => phone.connected, 'phone back');
if (playerToken) assert.equal((await ask(phone, 'player:resume', { token: playerToken })).ok, true);

// a picture upload survives a round trip
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
const up = await fetch(BASE + '/api/uploads', { method: 'POST', headers: { 'x-session': token, 'content-type': 'application/octet-stream' }, body: png });
assert.ok(up.status === 200 || up.status === 201, await up.clone().text());
const { url } = await up.json();
const back = await fetch(BASE + url);
assert.equal(back.status, 200);
assert.equal(Buffer.from(await back.arrayBuffer()).length, png.length);

let closedReason = '';
screen.on('room:closed', ({ reason }) => (closedReason = reason));
assert.equal((await ask(host, 'host:close', {})).ok, true);
await until(() => closedReason, 'room closed');
assert.equal((await call('GET', `/api/rooms/${code}/exists`)).data.exists, false);
for (const s of [host, screen, phone]) s.disconnect();
console.log('E2E OK');
process.exit(0);
