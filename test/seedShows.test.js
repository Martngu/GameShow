import test from 'node:test';
import assert from 'node:assert/strict';
import { seedShows } from '../worker/seed.js';

function memFs(initial = {}) {
  const files = new Map(Object.entries(initial));
  return {
    files,
    readdirSync: (d) => { const l = [...files.keys()].filter((k) => k.startsWith(`${d}/`)).map((k) => k.slice(d.length + 1)); if (!l.length) throw new Error('ENOENT'); return l; },
    mkdirSync: () => undefined,
    writeFileSync: (p, v) => files.set(p, v),
    readFileSync: (p) => { if (!files.has(p)) throw new Error('ENOENT'); return files.get(p); },
  };
}

test('first start adds every bundled show', () => {
  const fs = memFs();
  assert.equal(seedShows(fs, '/games', { a: { id: 'a' }, b: { id: 'b' } }), true);
  assert.deepEqual(fs.readdirSync('/games').sort(), ['a.json', 'b.json']);
});

test('a new bundled show is added later; an existing site keeps its own shows; a deleted show stays deleted', () => {
  const fs = memFs({ '/games/a.json': '{}', '/games/mine.json': '{}' }); // a site from before the seed list existed
  assert.equal(seedShows(fs, '/games', { a: { id: 'a' }, b: { id: 'b' } }), true);
  assert.ok(fs.files.has('/games/b.json'));
  assert.ok(fs.files.has('/games/mine.json'));
  fs.files.delete('/games/b.json'); // the host deletes it on the site
  assert.equal(seedShows(fs, '/games', { a: { id: 'a' }, b: { id: 'b' } }), false);
  assert.ok(!fs.files.has('/games/b.json'));
});
