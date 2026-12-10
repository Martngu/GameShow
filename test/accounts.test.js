import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createAccountStore, AccountError } from '../server/accounts.js';

const PW = 'test-martin-pw';
const fresh = () => mkdtempSync(path.join(tmpdir(), 'meowney-acc-'));

test('martin exists from the start with the first password, as administrator', () => {
  const dir = fresh();
  const store = createAccountStore(dir, { defaultPassword: PW });
  const martin = store.verify('martin', PW);
  assert.ok(martin);
  assert.equal(martin.admin, true);
  assert.equal(store.verify('Martin', PW)?.username, 'martin', 'username is not case sensitive');
  assert.equal(store.verify('martin', 'wrong'), null);
  assert.equal(store.verify('nobody', PW), null);
  rmSync(dir, { recursive: true });
});

test('passwords and tokens are never stored in plain text', () => {
  const dir = fresh();
  const store = createAccountStore(dir, { defaultPassword: PW });
  const token = store.startSession(store.verify('martin', PW));
  const disk = readFileSync(path.join(dir, 'accounts.json'), 'utf8') + readFileSync(path.join(dir, 'sessions.json'), 'utf8');
  assert.ok(!disk.includes(PW));
  assert.ok(!disk.includes(token));
  rmSync(dir, { recursive: true });
});

test('sign up: rules, duplicates, and a new account is not an administrator', () => {
  const dir = fresh();
  const store = createAccountStore(dir, { defaultPassword: PW });
  const ada = store.signup('Ada_1', 'secret1');
  assert.equal(ada.username, 'ada_1');
  assert.equal(ada.admin, false);
  assert.throws(() => store.signup('ada_1', 'another1'), AccountError);
  assert.throws(() => store.signup('MARTIN', 'another1'), AccountError, 'cannot take the built-in name');
  assert.throws(() => store.signup('x', 'secret1'), AccountError);
  assert.throws(() => store.signup('bad name!', 'secret1'), AccountError);
  assert.throws(() => store.signup('bo_bo', '123'), AccountError);
  assert.ok(store.verify('ada_1', 'secret1'));
  rmSync(dir, { recursive: true });
});

test('sessions survive a restart, expire, and end on logout; an existing martin is never reset', () => {
  const dir = fresh();
  let time = 1_000;
  const store = createAccountStore(dir, { defaultPassword: PW, now: () => time });
  const ada = store.signup('ada', 'secret1');
  const token = store.startSession(store.verify('ada', 'secret1'));
  assert.equal(store.byToken(token).id, ada.id);
  const again = createAccountStore(dir, { defaultPassword: 'different', now: () => time });
  assert.equal(again.byToken(token).username, 'ada', 'still logged in after a restart');
  assert.ok(again.verify('martin', PW), 'martin keeps his password');
  assert.equal(again.verify('martin', 'different'), null);
  time += 91 * 24 * 3_600_000;
  assert.equal(again.byToken(token), null, 'expired');
  const t2 = again.startSession(again.verify('ada', 'secret1'));
  again.endSession(t2);
  assert.equal(again.byToken(t2), null, 'logged out');
  assert.equal(again.byToken(''), null);
  rmSync(dir, { recursive: true });
});

test('setPassword replaces the password and ends that account\'s sessions', async () => {
  const { mkdtempSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { createAccountStore } = await import('../server/accounts.js');
  const store = createAccountStore(mkdtempSync(join(tmpdir(), 'acc-')), { defaultPassword: 'first-pass-1' });
  const token = store.startSession(store.verify('martin', 'first-pass-1'));
  assert.ok(store.byToken(token));
  assert.equal(store.setPassword('martin', 'second-pass-2'), true);
  assert.equal(store.verify('martin', 'first-pass-1'), null);
  assert.ok(store.verify('martin', 'second-pass-2'));
  assert.equal(store.byToken(token), null);
  assert.equal(store.setPassword('nobody', 'whatever1'), false);
});
