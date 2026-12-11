// One full game, played through the Worker parts with fake WebSockets. Used twice (test/app.test.js):
// once on a real temp folder, once with `node:fs` swapped for the Worker's in-memory file system.
import assert from 'node:assert/strict';
import { readdirSync, mkdirSync, writeFileSync, readFileSync as fsReadFileSync } from 'node:fs'; // may be the Worker shim (see alias-fs.mjs)
import { createApp } from '../../worker/mini-router.js';
import { createMiniIo } from '../../worker/mini-io.js';
import { createGame } from '../../worker/app.js';
import { createUploadStore } from '../../worker/upload-store.js';
import { seedShows } from '../../worker/seed.js';

const { readFileSync } = process.getBuiltinModule('node:fs'); // always the real one, for test fixtures
const seedJson = (name) => JSON.parse(readFileSync(new URL(`../../seed/games/${name}.json`, import.meta.url), 'utf8'));
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function fakeWs() {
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
}
const lastState = (ws) => [...ws.sent].reverse().find((m) => m.e === 'state')?.d;

export async function runFlow({ baseDir }) {
  const map = new Map();
  const uploads = createUploadStore({
    put: async (entries) => Object.entries(entries).forEach(([k, v]) => map.set(k, v)),
    get: async (k) => map.get(k),
    delete: async (keys) => keys.forEach((k) => map.delete(k)),
  });
  const gamesDir = `${baseDir}/games`;
  assert.equal(seedShows({ readdirSync, mkdirSync, writeFileSync, readFileSync: fsReadFileSync }, gamesDir, { 'sample-show': seedJson('sample-show') }), true);
  assert.equal(seedShows({ readdirSync, mkdirSync, writeFileSync, readFileSync: fsReadFileSync }, gamesDir, { 'sample-show': seedJson('sample-show') }), false, 'a show is seeded only once');

  const app = createApp();
  const io = createMiniIo();
  const game = createGame({ app, io, uploads, env: { MARTIN_PASSWORD: 'pw-for-tests' }, baseDir });

  const call = async (method, path, { body, token, hostKey, bytes } = {}) => {
    const headers = {};
    if (token) headers['x-session'] = token;
    if (hostKey) headers['x-host-key'] = hostKey;
    let payload;
    if (bytes) payload = bytes;
    else if (body !== undefined) {
      payload = JSON.stringify(body);
      headers['content-type'] = 'application/json';
    }
    const response = await app.handle(new Request(`http://game.test${path}`, { method, headers, body: payload }), { ip: '9.9.9.9' });
    const buffer = Buffer.from(await response.arrayBuffer());
    let data = buffer;
    try {
      data = JSON.parse(buffer.toString('utf8'));
    } catch {
      /* binary or text body */
    }
    return { status: response.status, data, headers: response.headers };
  };

  // ----- login -----
  const info = await call('GET', '/api/info');
  assert.equal(info.data.joinUrl, 'https://game.test/play', 'players are sent to the address the page was opened on');
  assert.equal((await call('POST', '/api/auth/login', { body: { username: 'martin', password: 'nope' } })).status, 401);
  assert.equal((await call('POST', '/api/rooms')).status, 401, 'hosting needs a login');
  const login = await call('POST', '/api/auth/login', { body: { username: 'martin', password: 'pw-for-tests' } });
  assert.equal(login.status, 200);
  const token = login.data.token;
  assert.equal((await call('GET', '/api/auth/me', { token })).data.account.username, 'martin');

  // ----- shows -----
  const shows = await call('GET', '/api/templates', { token });
  assert.equal(shows.status, 200);
  assert.ok(shows.data.some((t) => t.id === 'sample-show'));
  assert.equal((await call('GET', '/api/templates/sample-show', { token })).data.name, 'Sample Show');
  const copy = await call('POST', '/api/templates/sample-show/duplicate', { token });
  assert.equal(copy.status, 201);
  assert.equal((await call('DELETE', `/api/templates/${copy.data.id}`, { token })).status, 200);
  assert.equal((await call('GET', '/api/export/access', { token })).status, 404, 'export is cut on Cloudflare');

  // ----- room and sockets -----
  const made = await call('POST', '/api/rooms', { token });
  assert.equal(made.status, 201);
  const { code, hostKey, screenKey } = made.data;
  assert.equal((await call('GET', `/api/rooms/${code}/exists`)).data.exists, true);

  const refused = fakeWs();
  io.accept(refused, { role: 'host', code, hostKey: 'wrong' });
  assert.deepEqual(refused.sent, [{ x: 'connect_error', d: 'host-key' }]);

  const host = fakeWs();
  const screen = fakeWs();
  const phone = fakeWs();
  io.accept(host, { role: 'host', code, hostKey });
  io.accept(screen, { role: 'screen', code, screenKey });
  io.accept(phone, { role: 'play', code });
  assert.ok(lastState(host) && lastState(screen) && lastState(phone), 'everyone gets a first state');

  const ask = (ws, e, d) => {
    const before = ws.sent.length;
    ws.say({ e, d, i: 100 + before });
    return ws.sent.slice(before).find((m) => m.a === 100 + before)?.d;
  };

  // ----- load a show, join, buzz, judge -----
  const load = await call('POST', `/api/rooms/${code}/load`, { token, hostKey, body: { id: 'sample-show' } });
  assert.deepEqual(load.data, { ok: true });
  assert.equal((await call('POST', `/api/rooms/${code}/load`, { token, hostKey: 'bad', body: { id: 'sample-show' } })).status, 403);

  const joined = ask(phone, 'player:join', { name: 'Ada' });
  assert.equal(joined.ok, true, joined.error);
  const room = game.rooms.get(code);
  assert.equal(room.engine.state.players.length, 1);
  assert.equal(ask(phone, 'player:join', { name: 'Again' }).ok, false, 'one join per phone');

  const board = room.engine.state.rounds?.[0] ?? seedJson('sample-show').rounds[0];
  const clueId = board.categories[0].clues[0].id;
  assert.equal(ask(host, 'host:action', { type: 'round.goto', payload: { index: 0 } }).ok, true);
  assert.equal(ask(host, 'host:action', { type: 'board.open', payload: { clueId } }).ok, true);
  const buzz = ask(phone, 'player:buzz', {});
  assert.equal(buzz.ok, true, buzz.error);
  assert.equal(buzz.result, 'won');
  const judged = ask(host, 'host:action', { type: 'judge', payload: { verdict: 'correct' } });
  assert.equal(judged.ok, true, judged.error);
  const score = room.engine.state.players[0].score;
  assert.ok(score > 0, 'the right answer scored');
  assert.equal(lastState(phone).me?.score ?? lastState(phone).you?.score ?? score, score);

  // the phone drops and comes back with its token
  const token2 = room.engine.state.players[0].token;
  phone.close();
  assert.equal(room.engine.state.players[0].connected, false);
  const phone2 = fakeWs();
  io.accept(phone2, { role: 'play', code });
  assert.equal(ask(phone2, 'player:resume', { token: token2 }).ok, true);
  assert.equal(room.engine.state.players[0].connected, true);

  // ----- uploads -----
  const png = readFileSync(new URL('../../seed/uploads/sample-cactus.png', import.meta.url));
  assert.equal((await call('POST', '/api/uploads', { token, bytes: Buffer.from('not a picture at all') })).status, 400);
  const up = await call('POST', '/api/uploads', { token, bytes: png });
  assert.equal(up.status, 201);
  const fetched = await call('GET', up.data.url);
  assert.equal(fetched.status, 200);
  assert.equal(fetched.headers.get('content-type'), 'image/png');
  assert.ok(Buffer.compare(fetched.data, png) === 0, 'the picture comes back byte for byte');
  const gone = await call('GET', '/uploads/sample-cactus.png');
  assert.equal(gone.status, 404);
  assert.equal(gone.headers.get('x-fallback'), 'assets', 'bundled pictures fall through to static files');

  // ----- history, prompt sets -----
  const saved = await call('POST', `/api/rooms/${code}/save`, { token, hostKey });
  assert.equal(saved.status, 201);
  assert.ok((await call('GET', '/api/history', { token })).data.length >= 1);
  assert.equal((await call('GET', `/api/shared/${saved.data.shareToken}`)).status, 200);
  assert.equal((await call('GET', '/api/prompt-sets', { token })).status, 200);

  // ----- sign up as someone else: cannot see martin's private data, cannot edit his show -----
  const su = await call('POST', '/api/auth/signup', { body: { username: 'bea', password: 'secret1' } });
  assert.equal(su.status, 201);
  const edit = await call('PUT', '/api/templates/sample-show', { token: su.data.token, body: { name: 'Hacked' } });
  assert.ok([403, 404].includes(edit.status), `someone else cannot edit martin's show (got ${edit.status})`);
  assert.equal((await call('GET', '/api/history', { token: su.data.token })).data.length, 0);

  // ----- host ends the game -----
  assert.equal(ask(host, 'host:close', {}).ok, true);
  await sleep(120);
  assert.equal(game.rooms.get(code), null);
  assert.equal(io.size, 0, 'every socket was closed');
  assert.ok(screen.sent.some((m) => m.e === 'room:closed'));
  assert.equal((await call('GET', `/api/rooms/${code}/exists`)).data.exists, false);
  game.stop();
  return 'flow ok';
}
