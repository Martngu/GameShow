import test from 'node:test';
import assert from 'node:assert/strict';
import { makeQr } from '../client/src/lib/qr.js';
import { createEngine } from '../server/engine.js';

test('qr: sizes grow with the text and the finder squares are in place', () => {
  const small = makeQr('hi');
  assert.equal(small.length, 21);
  const link = makeQr('https://meowney.maevede.cc/play?room=4821');
  assert.equal(link.length, 29);
  for (const [x, y] of [[0, 0], [22, 0], [0, 22]]) {
    assert.equal(link[y][x], true, 'finder corner');
    assert.equal(link[y + 3][x + 3], true, 'finder centre');
    assert.equal(link[y + 1][x + 1], false, 'finder gap');
  }
  assert.equal(link[28 - 7][8], true, 'dark module');
});

test('qr: text that is too long gives null instead of a broken code', () => {
  assert.equal(makeQr('x'.repeat(400)), null);
});
