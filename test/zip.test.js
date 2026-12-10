import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { crc32, listFiles, writeZip } from '../scripts/lib/zip.mjs';

test('crc32 matches the standard check value', () => {
  assert.equal(crc32(Buffer.from('123456789')), 0xcbf43926);
});

test('the zip writer makes a valid zip that keeps permissions and unicode names', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'meowney-zip-'));
  const src = path.join(dir, 'src');
  mkdirSync(path.join(src, 'sub'), { recursive: true });
  writeFileSync(path.join(src, 'a.txt'), 'hello '.repeat(500));
  writeFileSync(path.join(src, 'sub', 'Start é.command'), '#!/bin/bash\necho hi\n');
  writeFileSync(path.join(src, 'tiny.txt'), 'x');
  const zip = path.join(dir, 'out.zip');
  const result = writeZip(zip, listFiles(src, 'pack'), (n) => (n.endsWith('.command') ? 0o755 : 0o644));
  assert.equal(result.files, 3);
  const py = `
import zipfile,sys
z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
m={i.filename:(i.external_attr>>16)&0o777 for i in z.infolist()}
assert m['pack/sub/Start é.command']==0o755 and m['pack/a.txt']==0o644, m
assert z.read('pack/a.txt')==b'hello '*500 and z.read('pack/tiny.txt')==b'x'
print('ok')`;
  try {
    assert.equal(execFileSync('python3', ['-c', py, zip]).toString().trim(), 'ok');
  } finally {
    rmSync(dir, { recursive: true });
  }
});
