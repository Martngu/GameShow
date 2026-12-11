// Boots the real Hub class on fake Durable Object storage, with node:fs aliased to the Worker shim.
// Started as a child process by test/app.test.js.
import assert from 'node:assert/strict';

const { Hub } = await import('../../worker/hub.js');
const worker = (await import('../../worker/index.js')).default;
const store = new Map();
const storage = {
  list: async ({ prefix }) => new Map([...store].filter(([k]) => k.startsWith(prefix))),
  put: async (k, v) => (typeof k === 'string' ? store.set(k, v) : Object.entries(k).forEach(([a, b]) => store.set(a, b))),
  get: async (k) => store.get(k),
  delete: async (k) => (Array.isArray(k) ? k.forEach((x) => store.delete(x)) : store.delete(k)),
};
const boot = (env) => new Hub({ storage, blockConcurrencyWhile: (fn) => fn() }, env);
const post = (hub, p, body, token) =>
  hub.fetch(new Request(`http://x.test${p}`, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { 'x-session': token } : {}) }, body: JSON.stringify(body) }));

const first = boot({ MARTIN_PASSWORD: 'hub-pw' });
const login = await (await post(first, '/api/auth/login', { username: 'martin', password: 'hub-pw' })).json();
assert.ok(login.token);
const list = await (await first.fetch(new Request('http://x.test/api/templates', { headers: { 'x-session': login.token } }))).json();
assert.deepEqual(list.map((t) => t.id).sort(), ['meowney-time', 'new-show-1afb66', 'sample-show']);
first.game.stop();
await new Promise((r) => setTimeout(r, 20)); // let the write-through saves finish

const same = boot({ MARTIN_PASSWORD: 'hub-pw' }); // a restart with the same setting: the password and the shows survive
assert.equal((await post(same, '/api/auth/login', { username: 'martin', password: 'hub-pw' })).status, 200);
assert.equal((await same.fetch(new Request('http://x.test/api/templates', { headers: { 'x-session': login.token } }))).status, 200);
same.game.stop();
await new Promise((r) => setTimeout(r, 20));
const second = boot({ MARTIN_PASSWORD: 'something-else' }); // the setting was CHANGED: martin's password is reset to it
assert.equal((await post(second, '/api/auth/login', { username: 'martin', password: 'hub-pw' })).status, 401);
assert.equal((await post(second, '/api/auth/login', { username: 'martin', password: 'something-else' })).status, 200);
second.game.stop();

const env = { HUB: { idFromName: () => 'main', get: () => second }, ASSETS: { fetch: async () => new Response('from assets', { status: 200 }) } };
assert.equal(await (await worker.fetch(new Request('http://x.test/uploads/sample-cactus.png'), env)).text(), 'from assets');
assert.equal((await worker.fetch(new Request('http://x.test/api/info'), env)).status, 200);

console.log('hub ok');
process.exit(0);
