import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, writeFileSync, readFileSync as read } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createEngine, finaleLast } from '../server/engine.js';
import { normalizeTemplate, createTemplateStore } from '../server/templates.js';
import { createHistoryStore } from '../server/history.js';
import { resultsText } from '../client/src/lib/share.js';

const sample = normalizeTemplate(JSON.parse(readFileSync(new URL('../seed/games/sample-show.json', import.meta.url), 'utf8')));

function game(scores = { Ada: 500, Bo: 300, Cy: 100 }) {
  let time = 1_000_000;
  const engine = createEngine({ now: () => time });
  engine.loadShow(sample);
  const ids = {};
  for (const [name, score] of Object.entries(scores)) {
    ids[name] = engine.join({ name, roomCode: engine.state.roomCode }).playerId;
    if (score) engine.host('score.adjust', { playerId: ids[name], delta: score });
  }
  const act = (type, payload) => {
    const r = engine.host(type, payload);
    assert.ok(r.ok, `${type}: ${r.error}`);
    return r;
  };
  return { engine, ids, act, score: (id) => engine.state.players.find((p) => p.id === id).score };
}

test('finaleLast keeps the order of everything else and puts the finale(s) last', () => {
  const rounds = [{ id: 'a', type: 'fastmoney' }, { id: 'b', type: 'board' }, { id: 'c', type: 'wager' }, { id: 'd', type: 'silhouette' }];
  assert.deepEqual(finaleLast(rounds).map((r) => r.id), ['b', 'c', 'd', 'a']);
  assert.deepEqual(finaleLast(undefined), []);
  assert.deepEqual(rounds.map((r) => r.id), ['a', 'b', 'c', 'd'], 'the input is not changed');
});

test('normalizeTemplate moves the finale last in memory, and a file on disk is not rewritten by loading', async () => {
  const raw = JSON.parse(readFileSync(new URL('../seed/games/sample-show.json', import.meta.url), 'utf8'));
  const [board, sil, fast] = raw.rounds;
  raw.rounds = [fast, board, sil];
  const dir = mkdtempSync(path.join(tmpdir(), 'meowney-games-'));
  const file = path.join(dir, 'old.json');
  const text = `${JSON.stringify(raw, null, 2)}\n`;
  writeFileSync(file, text);
  const store = createTemplateStore(dir);
  const loaded = await store.get('old');
  assert.deepEqual(loaded.rounds.map((r) => r.type), ['board', 'silhouette', 'fastmoney']);
  await store.list();
  assert.equal(read(file, 'utf8'), text, 'loading and listing never rewrite the saved file');
  // Saving on purpose writes the new order.
  await store.save('old', loaded);
  assert.deepEqual(JSON.parse(read(file, 'utf8')).rounds.map((r) => r.type), ['board', 'silhouette', 'fastmoney']);
});

test('a show loaded into a game has the finale last even if handed in the wrong order', () => {
  const engine = createEngine();
  const [board, sil, fast] = sample.rounds;
  engine.loadShow({ ...sample, rounds: [fast, board, sil] });
  assert.deepEqual(engine.state.show.rounds.map((r) => r.type), ['board', 'silhouette', 'fastmoney']);
  assert.deepEqual(engine.state.showsUsed.at(-1).rounds, engine.state.show.rounds.map((r) => r.title));
});

test('finalists are pre-filled with 1st and 2nd place by the regular score, and the host can override', () => {
  const { engine, ids, act } = game({ Ada: 100, Bo: 500, Cy: 300 });
  act('round.goto', { index: 2 });
  assert.deepEqual(engine.screenView().round.finalists, [ids.Bo, ids.Cy]);
  // Before the round is under way the pre-fill follows the scores.
  act('score.adjust', { playerId: ids.Ada, delta: 900 });
  assert.deepEqual(engine.screenView().round.finalists, [ids.Ada, ids.Bo]);
  // A manual pick sticks.
  act('fast.finalist', { slot: 1, playerId: ids.Cy });
  act('score.adjust', { playerId: ids.Bo, delta: 5000 });
  assert.deepEqual(engine.screenView().round.finalists, [ids.Ada, ids.Cy]);
  // And "use 1st and 2nd place" restores the pre-fill.
  act('fast.prefill');
  assert.deepEqual(engine.screenView().round.finalists, [ids.Bo, ids.Ada]);
});

test('the pre-fill freezes once an answer is entered, and handles fewer than two players', () => {
  const { engine, ids, act } = game({ Ada: 100, Bo: 50 });
  act('round.goto', { index: 2 });
  act('fast.mark', { answerIndex: 0 });
  act('score.adjust', { playerId: ids.Bo, delta: 1000 });
  assert.deepEqual(engine.screenView().round.finalists, [ids.Ada, ids.Bo], 'frozen after the first answer');
  const solo = game({ Ada: 10 });
  solo.act('round.goto', { index: 2 });
  assert.deepEqual(solo.engine.screenView().round.finalists, [solo.ids.Ada, null]);
});

test('finale points are a separate tally: the regular score, ledger and ranking never change', () => {
  const { engine, ids, act, score } = game({ Ada: 500, Bo: 300, Cy: 100 });
  const ledgerBefore = engine.state.ledger.length;
  act('round.goto', { index: 2 });
  act('fast.mark', { answerIndex: 0 });
  act('fast.bank');
  assert.equal(score(ids.Ada), 500);
  assert.equal(engine.state.ledger.length, ledgerBefore, 'nothing added to the regular point history');
  assert.equal(engine.state.finale[ids.Ada], 38);
  assert.equal(engine.state.finaleLedger.length, 1);
  assert.equal(engine.state.finaleLedger[0].label.endsWith('tally'), true);
  // Host correction.
  act('finale.set', { playerId: ids.Cy, points: 75 });
  assert.equal(engine.state.finale[ids.Cy], 75);
  act('finale.set', { playerId: ids.Cy, points: 0 });
  assert.equal(engine.state.finale[ids.Cy], 0);
  assert.equal(engine.host('finale.set', { playerId: ids.Cy, points: 'x' }).ok, false);
  // Ranking and winners are by the regular score only.
  act('game.finish');
  const v = engine.screenView();
  assert.deepEqual(v.winners, [ids.Ada]);
  assert.deepEqual(v.standings.map((r) => [r.name, r.score, r.finale]), [['Ada', 500, 38], ['Bo', 300, 0], ['Cy', 100, 0]]);
  assert.ok(engine.host('game.resume').ok);
});

test('removing a player drops their finale tally; a new game clears it', () => {
  const { engine, ids, act } = game({ Ada: 500, Bo: 300 });
  act('round.goto', { index: 2 });
  act('fast.mark', { answerIndex: 0 });
  act('fast.bank');
  act('player.remove', { playerId: ids.Ada });
  assert.equal(engine.state.finale[ids.Ada], undefined);
  act('finale.set', { playerId: ids.Bo, points: 20 });
  act('game.reset');
  assert.deepEqual(engine.state.finale, {});
  assert.deepEqual(engine.state.finaleLedger, []);
});

test('the saved game keeps the final score and the finale as separate things, and old records still read', async () => {
  const { engine, ids, act } = game({ Ada: 500, Bo: 300 });
  act('round.goto', { index: 2 });
  act('fast.mark', { answerIndex: 0 });
  act('fast.bank');
  act('game.finish');
  const summary = engine.summary();
  assert.deepEqual(summary.players.map((p) => [p.name, p.score, p.finale]), [['Ada', 500, 38], ['Bo', 300, 0]]);
  assert.deepEqual(summary.finale, [{ name: 'Ada', points: 38 }]);
  assert.equal(summary.finaleLedger.length, 1);
  assert.deepEqual(summary.winners, [{ name: 'Ada', score: 500 }]);
  assert.ok(ids.Bo);

  const dir = path.join(mkdtempSync(path.join(tmpdir(), 'meowney-history-')), 'history');
  const history = createHistoryStore(dir);
  const record = await history.save(summary, { ownerId: 'o-0000001' });
  const shared = await history.byShareToken(record.shareToken);
  assert.deepEqual(shared.finale, [{ name: 'Ada', points: 38 }]);
  // A record saved before v2.0.8 has no finale fields and is returned as stored.
  const old = await history.save({ roomCode: '1', showName: 'Old', boards: [], players: [{ rank: 1, name: 'Zed', score: 10 }], ledger: [] }, { ownerId: 'o-0000001' });
  const again = await history.get(old.id, { ownerId: 'o-0000001' });
  assert.equal(again.finale, undefined);
});

test('a session saved before the finale tally existed restores with an empty one', () => {
  const { engine } = game({ Ada: 10 });
  const legacy = JSON.parse(JSON.stringify(engine.state));
  delete legacy.finale;
  delete legacy.finaleLedger;
  const restored = createEngine({ state: legacy });
  assert.deepEqual(restored.state.finale, {});
  assert.deepEqual(restored.state.finaleLedger, []);
  assert.equal(restored.screenView().standings.length, 0);
});

test('the results message lists the finale on its own line and is unchanged without one', () => {
  const plain = resultsText({ showName: 'X', standings: [{ name: 'Ada', score: 500, rank: 1 }, { name: 'Bo', score: 300, rank: 2 }] });
  assert.ok(!/finale/i.test(plain));
  const withFinale = resultsText({ showName: 'X', standings: [{ name: 'Ada', score: 500, rank: 1, finale: 38 }, { name: 'Bo', score: 300, rank: 2, finale: 20 }] });
  assert.match(withFinale, /Final scores:\n1\. Ada 500\n2\. Bo 300/);
  assert.match(withFinale, /Fast Meowney Finale \(separate\):\nAda 38\nBo 20/);
});

test('a correct answer reveals the answer and brings the question back from hold (board and silhouette)', () => {
  const { engine, ids, act } = game({ Ada: 0 });
  const board = sample.rounds[0];
  act('round.goto', { index: 0 });
  act('board.open', { clueId: board.categories[0].clues[0].id });
  act('buzz.open');
  assert.equal(engine.buzz(ids.Ada).result, 'won');
  engine.state.hidden = true; // question on hold after the buzz
  act('judge', { verdict: 'correct', playerId: ids.Ada });
  const q = engine.screenView().round.question;
  assert.equal(q.answerRevealed, true);
  assert.equal(engine.screenView().hidden, false);
  assert.ok(q.text, 'the question is visible again');

  act('round.goto', { index: 1 });
  act('sil.start');
  act('buzz.open');
  assert.equal(engine.buzz(ids.Ada).result, 'won');
  act('judge', { verdict: 'correct', playerId: ids.Ada });
  assert.equal(engine.screenView().round.status, 'revealed');
  assert.equal(engine.screenView().round.answerRevealed ?? true, true);
});

test('a wrong answer does not reveal the answer', () => {
  const { engine, ids, act } = game({ Ada: 0 });
  act('round.goto', { index: 0 });
  act('board.open', { clueId: sample.rounds[0].categories[0].clues[0].id });
  act('buzz.open');
  engine.buzz(ids.Ada);
  act('judge', { verdict: 'wrong', playerId: ids.Ada });
  assert.equal(engine.screenView().round.question.answerRevealed, false);
});

test('editor helpers: new rounds land before the finale, and nothing can pass the finale', async () => {
  const { addRound, canMove, finaleLast: clientFinaleLast } = await import('../client/src/lib/templates.js');
  const rounds = [{ id: 'b', type: 'board' }, { id: 'f', type: 'fastmoney' }];
  assert.equal(addRound(rounds, { id: 'w', type: 'wager' }), 1);
  assert.deepEqual(rounds.map((r) => r.id), ['b', 'w', 'f']);
  assert.equal(addRound(rounds, { id: 'f2', type: 'fastmoney' }), 3);
  assert.equal(canMove(rounds, 1, 1), false, 'a normal round cannot move after the finale');
  assert.equal(canMove(rounds, 2, -1), false, 'the finale cannot move before another round');
  assert.equal(canMove(rounds, 0, 1), true);
  assert.equal(canMove(rounds, 0, -1), false, 'out of range');
  assert.deepEqual(clientFinaleLast([{ id: 'f', type: 'fastmoney' }, { id: 'b', type: 'board' }]).map((r) => r.id), ['b', 'f']);
});

import { createEngine as _ce } from '../server/engine.js';
import { readFileSync as _rf } from 'node:fs';
import { normalizeTemplate as _nt } from '../server/templates.js';

test('fast money: a no-match sounds the same as a hit, no goal fanfare, final score hidden until shown', () => {
  const show = _nt(JSON.parse(_rf(new URL('../seed/games/sample-show.json', import.meta.url), 'utf8')));
  const engine = _ce({ now: () => 1_000_000 });
  engine.loadShow(show);
  const a = engine.join({ name: 'A', roomCode: engine.state.roomCode });
  const b = engine.join({ name: 'B', roomCode: engine.state.roomCode });
  const idx = show.rounds.findIndex((r) => r.type === 'fastmoney');
  const act = (t, p) => { const r = engine.host(t, p); assert.ok(r.ok, r.error); return r; };
  act('round.goto', { index: idx });
  act('fast.finalist', { slot: 0, playerId: a.playerId });
  act('fast.finalist', { slot: 1, playerId: b.playerId });
  assert.deepEqual(act('fast.mark', { answerIndex: null, promptIndex: 0 }).fx, ['survey'], 'miss is silent about being a miss');
  assert.deepEqual(act('fast.mark', { answerIndex: 0, promptIndex: 1 }).fx, ['survey']);
  act('fast.grand', { mode: 'start' });
  assert.equal(engine.screenView().round.finalTotals, null, 'final score not sent yet');
  assert.deepEqual(act('fast.finalScore', { show: true }).fx, ['fanfare']);
  assert.equal(engine.screenView().round.finalTotals.length, 2);
  act('fast.finalScore', { show: false });
  assert.equal(engine.screenView().round.finalTotals, null);
});

function fastGame() {
  const g = game();
  const idx = g.engine.state.show.rounds.findIndex((r) => r.type === 'fastmoney');
  g.act('round.goto', { index: idx });
  g.act('fast.finalist', { slot: 0, playerId: g.ids.Ada });
  g.act('fast.finalist', { slot: 1, playerId: g.ids.Bo });
  return g;
}

test('fast money: clock defaults to the round setting and the host can change it', () => {
  const { engine, act } = fastGame();
  const def = engine.state.show.rounds.find((r) => r.type === 'fastmoney').timerSec;
  assert.equal(def, 25);
  assert.equal(engine.hostView().round.timerSec, 25);
  act('fast.setDuration', { seconds: 40 });
  assert.equal(engine.state.timer.durationMs, 40_000);
  assert.equal(engine.hostView().round.timerSec, 40);
  act('fast.resetTimer');
  assert.equal(engine.state.timer.durationMs, 40_000, 'reset keeps the host length');
  assert.equal(engine.host('fast.setDuration', { seconds: 2 }).ok, false);
  assert.equal(engine.host('fast.setDuration', { seconds: 999 }).ok, false);
  act('fast.reset');
  assert.equal(engine.state.timer.durationMs, 25_000, 'new run starts from the default again');
});

test('fast money: fast.next steps to the next prompt and stops at the last', () => {
  const { engine, act } = fastGame();
  const count = engine.state.show.rounds.find((r) => r.type === 'fastmoney').prompts.length;
  for (let i = 0; i < count + 2; i++) act('fast.next');
  assert.equal(engine.hostView().round.promptIndex, count - 1);
});

test('fast money: grand reveal follows the prompt and the screen gets the question with each answer', () => {
  const { engine, act } = fastGame();
  act('fast.mark', { answerIndex: 0, promptIndex: 0 });
  act('fast.active', { slot: 1 });
  act('fast.mark', { answerIndex: 1, promptIndex: 0 });
  act('fast.grand', { mode: 'start' });
  assert.equal(engine.screenView().round.revealPrompt, null);
  act('fast.grand', { mode: 'next' });
  const q = engine.state.show.rounds.find((r) => r.type === 'fastmoney').prompts[0].prompt;
  assert.equal(engine.screenView().round.revealPrompt, q);
  assert.equal(engine.screenView().round.rows[0][0].prompt, q);
  act('fast.grand', { mode: 'next' });
  assert.equal(engine.hostView().round.promptIndex, 0);
  act('fast.grand', { mode: 'next' });
  assert.equal(engine.hostView().round.promptIndex, 1, 'moves to the next prompt for finalist 1');
});

test('timer.set with start begins the clock at once', () => {
  const { engine, act } = game();
  act('timer.set', { seconds: 10, start: true });
  assert.equal(engine.state.timer.running, true);
  assert.equal(engine.state.timer.durationMs, 10_000);
  act('timer.set', { seconds: 20 });
  assert.equal(engine.state.timer.running, false);
});
