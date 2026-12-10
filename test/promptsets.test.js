import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createPromptSetStore, normalizePromptSet } from '../server/promptsets.js';

const packFile = new URL('../public/data/gameshowguy-6-answers.json', import.meta.url);
const pack = JSON.parse(readFileSync(packFile, 'utf8'));
const fresh = () => {
  const dir = path.join(mkdtempSync(path.join(tmpdir(), 'meowney-sets-')), 'prompt-sets');
  return { dir, store: createPromptSetStore(dir) };
};
const ada = { ownerId: 'owner-ada-0001' };
const bo = { ownerId: 'owner-bo-00002' };

test('a pack prompt copied into a custom set is stored unchanged, and the pack file is never touched', async () => {
  const before = readFileSync(packFile, 'utf8');
  const { store, dir } = fresh();
  const chosen = pack.prompts.slice(0, 3).map(({ prompt, answers }) => ({ prompt, answers }));
  const made = await store.create({ name: 'My cat night', origin: pack.pack.id, prompts: chosen }, ada.ownerId);
  assert.match(made.id, /^my-cat-night-[a-f0-9]{6}$/);
  assert.equal(made.origin, 'gameshowguy-6-answers');
  assert.deepEqual(made.prompts.map(({ prompt, answers }) => ({ prompt, answers })), chosen);
  assert.ok(existsSync(path.join(dir, `${made.id}.json`)));
  assert.equal(readFileSync(packFile, 'utf8'), before, 'base pack is byte-for-byte the same');
});

test('editing a custom set changes only that set; the original duplicate stays as it was', async () => {
  const { store } = fresh();
  const a = await store.create({ name: 'Original', prompts: [{ prompt: 'Q', answers: [{ text: 'A', points: 5 }] }] }, ada.ownerId);
  const copy = await store.duplicate(a.id, ada.ownerId);
  assert.notEqual(copy.id, a.id);
  assert.equal(copy.name, 'Original (copy)');
  const edited = await store.save(copy.id, { ...copy, prompts: [{ ...copy.prompts[0], prompt: 'Changed' }, { prompt: 'From scratch', answers: [{ text: 'x', points: 1 }] }] });
  assert.equal(edited.prompts.length, 2);
  assert.equal((await store.get(a.id)).prompts[0].prompt, 'Q');
  assert.equal((await store.get(a.id)).prompts.length, 1);
});

test('people only see their own sets; the admin sees all; ownership cannot be changed by a save', async () => {
  const { store } = fresh();
  const mine = await store.create({ name: 'Mine' }, ada.ownerId);
  await store.create({ name: 'Theirs' }, bo.ownerId);
  assert.deepEqual((await store.list(ada)).map((s) => s.name), ['Mine']);
  assert.deepEqual((await store.list(bo)).map((s) => s.name), ['Theirs']);
  assert.equal((await store.list({ ownerId: '' })).length, 0, 'no owner id, nothing shown');
  assert.equal((await store.list({ admin: true })).length, 2);
  const saved = await store.save(mine.id, { name: 'Mine renamed', ownerId: bo.ownerId });
  assert.equal(saved.ownerId, ada.ownerId);
});

test('limits match Fast Money rounds: 12 answers, 80/300/600 characters, points 0 to 100', () => {
  const set = normalizePromptSet({
    name: 'x'.repeat(200),
    prompts: [{ id: 'dup', prompt: 'p'.repeat(400), notes: 'n'.repeat(900), answers: Array.from({ length: 20 }, () => ({ text: 'a'.repeat(120), points: 9999 })) }, { id: 'dup', prompt: 'second', answers: [{ text: 'z', points: -5 }] }],
  });
  assert.equal(set.name.length, 80);
  assert.equal(set.prompts[0].prompt.length, 300);
  assert.equal(set.prompts[0].notes.length, 600);
  assert.equal(set.prompts[0].answers.length, 12);
  assert.equal(set.prompts[0].answers[0].text.length, 80);
  assert.equal(set.prompts[0].answers[0].points, 100);
  assert.equal(set.prompts[1].answers[0].points, 0);
  assert.notEqual(set.prompts[0].id, set.prompts[1].id, 'prompt ids stay unique');
  assert.equal(normalizePromptSet({}).name, 'Untitled set');
});

test('loading and listing never rewrite files; a damaged file is reported but left alone', async () => {
  const { store, dir } = fresh();
  const made = await store.create({ name: 'Keep me', prompts: [{ prompt: 'Q', answers: [{ text: 'A', points: 1 }] }] }, ada.ownerId);
  const good = path.join(dir, `${made.id}.json`);
  const bad = path.join(dir, 'broken.json');
  writeFileSync(bad, '{ this is not json');
  const sizes = [statSync(good).mtimeMs, readFileSync(bad, 'utf8')];
  await store.get(made.id);
  const listed = await store.list({ admin: true });
  assert.equal(listed.find((s) => s.id === 'broken').error.includes('could not be read'), true);
  assert.equal((await store.list(ada)).length, 1, 'owners do not see damaged files');
  assert.equal(statSync(good).mtimeMs, sizes[0]);
  assert.equal(readFileSync(bad, 'utf8'), sizes[1]);
  await assert.rejects(store.get('broken'), /could not be read/);
});

test('hand-made files with a byte-order mark load, saves leave no temp files, bad ids are refused', async () => {
  const { store, dir } = fresh();
  const made = await store.create({ name: 'Temp check' }, ada.ownerId);
  writeFileSync(path.join(dir, 'handmade.json'), `\uFEFF${JSON.stringify({ name: 'Hand made', ownerId: ada.ownerId, prompts: [{ prompt: 'Hi', answers: ['not an object'] }] })}`);
  const loaded = await store.get('handmade');
  assert.equal(loaded.name, 'Hand made');
  assert.equal(loaded.prompts[0].answers[0].text, '', 'odd data is cleaned, not crashed on');
  await store.save(made.id, { ...made, name: 'Renamed' });
  assert.deepEqual(readdirSync(dir).filter((f) => f.endsWith('.tmp')), []);
  for (const id of ['../escape', 'a/b', '', 'UPPER', '.hidden']) {
    assert.equal(await store.get(id), null, id);
    assert.equal(await store.remove(id), false, id);
  }
  assert.equal(await store.save('does-not-exist', { name: 'x' }), null);
  assert.equal(await store.get('does-not-exist'), null);
});

test('removing a set deletes only that file', async () => {
  const { store } = fresh();
  const a = await store.create({ name: 'A' }, ada.ownerId);
  const b = await store.create({ name: 'B' }, ada.ownerId);
  assert.equal(await store.remove(a.id), true);
  assert.equal(await store.remove(a.id), false);
  assert.equal((await store.get(b.id)).name, 'B');
});

import { readFileSync as readPreset } from 'node:fs';
import { pickRandomPrompts } from '../client/src/lib/presetPool.js';

test('the 7-answer preset list is complete, valid, and random picks are fresh copies', () => {
  const file = JSON.parse(readPreset(new URL('../public/data/gameshowguy-7-answers.json', import.meta.url), 'utf8'));
  assert.equal(file.prompts.length, 739);
  assert.ok(file.prompts.every((p) => p.answers.length === 7 && p.prompt.length <= 300));
  const normalized = normalizePromptSet({ prompts: file.prompts.slice(0, 300) });
  assert.deepEqual(normalized.prompts[0].answers, file.prompts[0].answers); // nothing is trimmed away
  const picked = pickRandomPrompts(file.prompts, 5, [file.prompts[0].prompt]);
  assert.equal(picked.length, 5);
  assert.equal(new Set(picked.map((p) => p.id)).size, 5);
  assert.ok(picked.every((p) => p.prompt !== file.prompts[0].prompt && p.notes === '' && p.answers.length === 7));
  picked[0].answers[0].text = 'changed';
  assert.notEqual(file.prompts.find((p) => p.prompt === picked[0].prompt)?.answers[0].text, 'changed');
});
