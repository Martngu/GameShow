import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { runFlow } from './helpers/flow.mjs';

test('the ported server plays a whole game (login, room, sockets, buzz, judge, uploads, history) on a real folder', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'meowney-app-'));
  try {
    assert.equal(await runFlow({ baseDir: dir }), 'flow ok');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('the same game runs with node:fs swapped for the Worker file system (as wrangler does)', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const out = execFileSync(process.execPath, ['--import', path.join(here, 'helpers/alias-fs.mjs'), path.join(here, 'helpers/flow-on-vfs.mjs')], { encoding: 'utf8', timeout: 60_000 });
  assert.match(out, /flow ok/);
  assert.match(out, /files kept: [1-9]/, 'accounts, shows and history were written into the vfs');
});

test('the Hub boots on fake Durable Object storage, seeds the sample shows, keeps data across a restart, and the entry falls back to static files', () => {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const out = execFileSync(process.execPath, ['--import', path.join(here, 'helpers/alias-fs.mjs'), path.join(here, 'helpers/hub-flow.mjs')], { encoding: 'utf8', timeout: 60_000 });
  assert.match(out, /hub ok/);
});
