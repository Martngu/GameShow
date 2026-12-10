import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buildPack, productionModules, guideText } from '../scripts/lib/build-pack.mjs';

function fakeApp() {
  const root = mkdtempSync(path.join(tmpdir(), 'mm-pack-'));
  const put = (rel, text) => {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), text);
  };
  put('package.json', JSON.stringify({ name: 'x', version: '9.9.9', dependencies: { express: '1', other: '1' }, devDependencies: { vite: '1' } }));
  put('dist/index.html', '<html></html>');
  put('server/index.js', 'console.log(1)');
  put('public/audio/a.wav', 'wav');
  put('public/uploads/cat.png', 'png');
  put('node_modules/express/package.json', JSON.stringify({ name: 'express', dependencies: { accepts: '1' } }));
  put('node_modules/accepts/package.json', JSON.stringify({ name: 'accepts', optionalDependencies: { nothere: '1' } }));
  put('node_modules/other/package.json', JSON.stringify({ name: 'other', dependencies: { inner: '1' } }));
  put('node_modules/other/node_modules/inner/package.json', JSON.stringify({ name: 'inner' }));
  put('node_modules/vite/package.json', JSON.stringify({ name: 'vite' }));
  return root;
}

test('only run-time packages are collected (no dev tools), nested ones stay with their parent', () => {
  const root = fakeApp();
  try {
    assert.deepEqual(productionModules(root), ['accepts', 'express', 'other']);
    rmSync(path.join(root, 'node_modules', 'accepts'), { recursive: true });
    assert.equal(productionModules(root), null, 'a missing required package means "install instead"');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('an export is one zip: app, the one show, its pictures, start files and instructions', async () => {
  const root = fakeApp();
  const out = mkdtempSync(path.join(tmpdir(), 'mm-out-'));
  try {
    const show = { name: 'Cat Night', rounds: [{ img: '/uploads/cat.png' }, { img: '/uploads/gone.png' }] };
    const lines = [];
    const result = await buildPack({ root, show, code: '1234', platforms: [], outDir: out, cacheDir: path.join(out, 'cache'), log: (l) => lines.push(l) });
    assert.equal(path.basename(result.zipPath), 'meowney-money-cat-night.zip');
    assert.deepEqual(readdirSync(out).filter((f) => f.startsWith('.stage')), [], 'the staging folder is cleaned up');
    const py = `
import zipfile,sys,json
z=zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None
n=set(z.namelist()); p='meowney-money-cat-night/'
for f in ['pack.json','READ ME FIRST.txt','Start Meowney Money.bat','Start Meowney Money.command','dist/index.html','server/index.js','public/uploads/cat.png','node_modules/express/package.json','node_modules/accepts/package.json','node_modules/other/node_modules/inner/package.json']:
    assert p+f in n, f
assert p+'node_modules/vite/package.json' not in n
pack=json.loads(z.read(p+'pack.json')); assert pack['accessCode']=='1234' and pack['show']['name']=='Cat Night'
guide=z.read(p+'READ ME FIRST.txt').decode()
assert 'WINDOWS' in guide and 'MAC' in guide and '\\r\\n' in guide and 'access code' in guide
assert (z.getinfo(p+'Start Meowney Money.command').external_attr>>16)&0o777==0o755
print('ok')`;
    assert.equal(execFileSync('python3', ['-c', py, result.zipPath]).toString().trim(), 'ok');
    assert.ok(lines.some((l) => /1 picture\(s\) included, 1 missing/.test(l)));
  } finally {
    rmSync(root, { recursive: true, force: true });
    rmSync(out, { recursive: true, force: true });
  }
});

test('the guide only mentions an access code when there is one', () => {
  assert.doesNotMatch(guideText('X', false), /access code/);
  assert.match(guideText('X', true), /access code/);
});

test('exporting without a build or with an unknown platform is refused clearly', async () => {
  const root = mkdtempSync(path.join(tmpdir(), 'mm-empty-'));
  try {
    await assert.rejects(buildPack({ root, show: { name: 'A' }, outDir: root }), /no build yet/);
    mkdirSync(path.join(root, 'dist'));
    writeFileSync(path.join(root, 'dist', 'index.html'), '');
    await assert.rejects(buildPack({ root, show: { name: 'A' }, platforms: ['linux'], outDir: root }), /Unknown platform/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
