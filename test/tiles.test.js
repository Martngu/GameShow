import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createEngine, OPEN_ANIM_MS } from '../server/engine.js';
import { normalizeTemplate } from '../server/templates.js';
import { revealPct } from '../client/src/lib/reveal.js';
import { ADDABLE_ROUNDS, blankClue } from '../client/src/lib/templates.js';

const raw = JSON.parse(readFileSync(new URL('../seed/games/sample-show.json', import.meta.url), 'utf8'));

function setup(mutate) {
  let time = 1_000_000;
  const show = normalizeTemplate(raw);
  mutate?.(show.rounds[0]);
  const engine = createEngine({ now: () => time });
  engine.loadShow(show);
  const id = engine.join({ name: 'Ada', roomCode: engine.state.roomCode }).playerId;
  const act = (type, payload) => {
    const r = engine.host(type, payload);
    assert.ok(r.ok, `${type}: ${r.error}`);
    return r;
  };
  act('round.goto', { index: 0 });
  return { engine, id, act, show, wait: (ms) => (time += ms), score: () => engine.state.players[0].score };
}

test('older shows have no doubleScore field: it normalises to false and the saved file is not touched', () => {
  const before = JSON.stringify(raw);
  const show = normalizeTemplate(raw);
  assert.ok(show.rounds[0].categories.every((c) => c.clues.every((q) => q.doubleScore === false)));
  assert.equal(JSON.stringify(raw), before);
  assert.equal(blankClue().doubleScore, false);
});

test('a double-score tile pays twice the row value and costs twice on a wrong answer; the tile is only marked on opening', () => {
  const { engine, id, act, show, score } = setup((board) => (board.categories[0].clues[1].doubleScore = true));
  const board = show.rounds[0];
  const tile = board.categories[0].clues[1];
  const base = board.values[1];
  // The grid sent to the screen and phones does not give the surprise away.
  assert.equal(JSON.stringify(engine.screenView().round).includes('doubleScore'), false);
  act('board.open', { clueId: tile.id });
  const q = engine.screenView().round.question;
  assert.equal(q.value, base * 2);
  assert.equal(q.doubleScore, true);
  engine.buzz(id);
  act('judge', { verdict: 'correct' });
  assert.equal(score(), base * 2);
});

test('a normal tile is unchanged and reports no doubleScore', () => {
  const { engine, id, act, show, score } = setup();
  const tile = show.rounds[0].categories[0].clues[0];
  act('board.open', { clueId: tile.id });
  assert.equal(engine.screenView().round.question.doubleScore, undefined);
  engine.buzz(id);
  act('judge', { verdict: 'correct' });
  assert.equal(score(), show.rounds[0].values[0]);
});

test('reveal settings default safely: style opacity, start 0, and clamp odd values', () => {
  const s = normalizeTemplate({ rounds: [{ type: 'board', values: [100], categories: [{ clues: [{ image: '/uploads/a.jpg', imageReveal: { mode: 'fade', style: 'weird', startPct: 500 } }] }] }] });
  const r = s.rounds[0].categories[0].clues[0].imageReveal;
  assert.equal(r.style, 'opacity');
  assert.equal(r.startPct, 95);
  const older = normalizeTemplate({ rounds: [{ type: 'board', values: [100], categories: [{ clues: [{ image: '/uploads/a.png', imageReveal: { mode: 'fade', durationSec: 10 } }] }] }] });
  assert.equal(older.rounds[0].categories[0].clues[0].imageReveal.startPct, 0);
});

function withReveal(image, reveal) {
  return setup((board) => {
    const c = board.categories[0].clues[0];
    c.image = image;
    c.imageReveal = { durationSec: 10, stepSec: 5, steps: [10, 100], ...reveal };
  });
}

test('a faint-to-solid reveal works with a JPG and starts at the chosen opacity', () => {
  const { engine, act, show, wait } = withReveal('/uploads/photo.jpg', { mode: 'fade', style: 'opacity', startPct: 20 });
  act('board.open', { clueId: show.rounds[0].categories[0].clues[0].id });
  wait(OPEN_ANIM_MS);
  let r = engine.screenView().round.question.imageReveal;
  assert.equal(r.style, 'opacity');
  assert.equal(r.pct, 20);
  assert.equal(r.startPct, 20);
  wait(5000);
  assert.equal(engine.screenView().round.question.imageReveal.pct, 60);
  wait(60_000);
  assert.equal(engine.screenView().round.question.imageReveal.pct, 100);
});

test('the silhouette look needs a PNG: a JPG is simply shown whole', () => {
  const jpg = withReveal('/uploads/photo.jpg', { mode: 'fade', style: 'silhouette' });
  jpg.act('board.open', { clueId: jpg.show.rounds[0].categories[0].clues[0].id });
  assert.equal(jpg.engine.screenView().round.question.imageReveal, undefined);
  assert.ok(jpg.engine.screenView().round.question.image);
  const png = withReveal('/uploads/shape.png', { mode: 'fade', style: 'silhouette' });
  png.act('board.open', { clueId: png.show.rounds[0].categories[0].clues[0].id });
  assert.equal(png.engine.screenView().round.question.imageReveal.style, 'silhouette');
});

test('the browser counts a fade up from startPct as well', () => {
  const fade = { mode: 'fade', durationMs: 10_000, stepMs: 5_000, steps: [], elapsedMs: 0, frozen: false, pct: 0, startPct: 20 };
  assert.equal(revealPct(fade, 0, false, 0), 20);
  assert.equal(revealPct(fade, 0, false, 5000), 60);
  assert.equal(revealPct(fade, 0, false, 50_000), 100);
});

test('"Who\'s That?" is no longer offered when adding a round (existing ones keep working)', () => {
  assert.deepEqual(ADDABLE_ROUNDS, ['board', 'fastmoney', 'wager']);
  const s = normalizeTemplate({ rounds: [{ type: 'silhouette', items: [{ image: '/uploads/a.png' }] }] });
  assert.equal(s.rounds[0].type, 'silhouette');
});
