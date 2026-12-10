import { test } from 'node:test';
import assert from 'node:assert/strict';
import { revealPct } from '../client/src/lib/reveal.js';

const fade = { mode: 'fade', durationMs: 10_000, stepMs: 5_000, steps: [], elapsedMs: 0, frozen: false, pct: 0 };
const steps = { mode: 'steps', durationMs: 0, stepMs: 5_000, steps: [10, 40, 100], elapsedMs: 0, frozen: false, pct: 10 };

test('fade grows with time since the server message and caps at 100', () => {
  assert.equal(revealPct(fade, 1000, false, 1000), 0);
  assert.equal(revealPct(fade, 1000, false, 6000), 50);
  assert.equal(revealPct(fade, 1000, false, 99_000), 100);
});

test('fade continues from the elapsed time the server reported', () => {
  assert.equal(revealPct({ ...fade, elapsedMs: 4000 }, 0, false, 1000), 50);
});

test('steps jump to the next percentage every stepMs and stay on the last one', () => {
  assert.equal(revealPct(steps, 0, false, 0), 10);
  assert.equal(revealPct(steps, 0, false, 5000), 40);
  assert.equal(revealPct(steps, 0, false, 12_000), 100);
  assert.equal(revealPct(steps, 0, false, 500_000), 100);
});

test('a frozen reveal shows the fixed percentage however much time passes', () => {
  assert.equal(revealPct({ ...fade, frozen: true, pct: 37 }, 0, false, 500_000), 37);
});

test('revealed answers and tiles without a reveal always show 100', () => {
  assert.equal(revealPct({ ...fade, frozen: true, pct: 37 }, 0, true, 0), 100);
  assert.equal(revealPct(undefined, 0, false, 0), 100);
  assert.equal(revealPct({ mode: 'none' }, 0, false, 0), 100);
});

test('a negative elapsed time (tile still opening) waits out the head start, never goes negative', () => {
  const opening = { ...fade, elapsedMs: -900 };
  assert.equal(revealPct(opening, 0, false, 0), 0);
  assert.equal(revealPct(opening, 0, false, 899), 0);
  assert.equal(revealPct(opening, 0, false, 900), 0);
  assert.equal(revealPct(opening, 0, false, 5900), 50); // 5s after the server clock started
  // Steps must never index before the first preset.
  assert.equal(revealPct({ ...steps, elapsedMs: -900 }, 0, false, 100), 10);
});
