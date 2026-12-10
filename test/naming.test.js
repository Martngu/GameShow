import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname;
const SKIP = new Set(['node_modules', 'dist', '.git', 'package-lock.json', 'HANDOVER.md']);
// storage.js keeps the old browser-storage prefix on purpose, to move existing browsers' settings over.
const ALLOWED = new Set(['client/src/lib/storage.js', 'test/naming.test.js', 'test/share.test.js', 'test/lobbyMusic.test.js']);

test('the game is called Meowney Money everywhere: no old name in code, config, docs or file names', () => {
  const hits = [];
  const walk = (dir) => {
    for (const name of readdirSync(dir)) {
      if (SKIP.has(name)) continue;
      const file = join(dir, name);
      const rel = relative(root, file);
      if (/mogul/i.test(name)) hits.push(`file name: ${rel}`);
      if (statSync(file).isDirectory()) { walk(file); continue; }
      if (ALLOWED.has(rel) || !/\.(js|jsx|mjs|json|jsonc|md|css|html|service|conf|txt)$/.test(name)) continue;
      if (/mogul/i.test(readFileSync(file, 'utf8'))) hits.push(rel);
    }
  };
  walk(root);
  assert.deepEqual(hits, []);
});

test('browser settings saved under the old prefix are moved to the new one, so nobody is logged out', async () => {
  const data = new Map([['mogul.session', 'tok'], ['mogul.ownerId', 'abc']]);
  globalThis.localStorage = {
    getItem: (k) => (data.has(k) ? data.get(k) : null),
    setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k),
  };
  const { storage, ownerId } = await import('../client/src/lib/storage.js');
  assert.equal(storage.get('session'), 'tok');
  assert.equal(ownerId(), 'abc');
  assert.equal(data.get('meowney.session'), 'tok');
  assert.equal(data.has('mogul.session'), false);
  storage.set('session', 'new');
  assert.equal(data.get('meowney.session'), 'new');
  storage.set('session', '');
  assert.equal(storage.get('session'), '');
  delete globalThis.localStorage;
});
