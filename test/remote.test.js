import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createEngine, DOUBLE_INTRO_MS } from '../server/engine.js';
import { normalizeTemplate } from '../server/templates.js';
import { remoteDecision } from '../client/src/lib/remoteLogic.js';

const base = { hasQuestion: true, winnerId: null, hasItem: true, resolved: false, revealed: false, isBoard: true };

test('Right with a buzz = correct; Left = wrong then reopen', () => {
  const ctx = { ...base, winnerId: 'p1' };
  assert.deepEqual(remoteDecision('next', ctx).steps, [['judge', { verdict: 'correct', playerId: 'p1' }]]);
  const left = remoteDecision('back', ctx);
  assert.deepEqual(left.steps.map((s) => s[0]), ['judge', 'buzz.reopen']);
  assert.equal(left.steps[0][1].verdict, 'wrong');
});

test('Right with no buzz holds to reveal, then goes back to the board', () => {
  assert.equal(remoteDecision('next', base).kind, 'hold');
  assert.deepEqual(remoteDecision('next', { ...base, revealed: true }).steps, [['board.close', { markUsed: true }]]);
  assert.deepEqual(remoteDecision('next', { ...base, resolved: true }).steps, [['board.close', { markUsed: true }]]);
});

test('Left with no buzz re-shows and reopens; no question means nothing happens on Right', () => {
  assert.deepEqual(remoteDecision('back', base).steps, [['buzz.reopen']]);
  assert.equal(remoteDecision('next', { ...base, hasQuestion: false, hasItem: false }).kind, 'say');
});

test('double-score tile: hype cue, banner time, tile clock starts after the banner', () => {
  let time = 1_000_000;
  const show = normalizeTemplate(JSON.parse(readFileSync(new URL('../seed/games/sample-show.json', import.meta.url), 'utf8')));
  show.rounds[0].categories[0].clues[0].doubleScore = true;
  const engine = createEngine({ now: () => time });
  engine.loadShow(show);
  engine.host('round.goto', { index: 0 });
  const clueId = show.rounds[0].categories[0].clues[0].id;
  assert.ok(engine.host('board.open', { clueId }).ok);
  assert.equal(engine.screenView().round.question.introMs, DOUBLE_INTRO_MS);
  assert.equal(engine.state.question.openedAt, time + DOUBLE_INTRO_MS);
  time += DOUBLE_INTRO_MS + 100;
  assert.equal(engine.screenView().round.question.introMs, 0);
});

test('normal tiles have no banner delay', () => {
  let time = 1_000_000;
  const show = normalizeTemplate(JSON.parse(readFileSync(new URL('../seed/games/sample-show.json', import.meta.url), 'utf8')));
  const engine = createEngine({ now: () => time });
  engine.loadShow(show);
  engine.host('round.goto', { index: 0 });
  engine.host('board.open', { clueId: show.rounds[0].categories[0].clues[0].id });
  assert.equal(engine.screenView().round.question.introMs, undefined);
});

test('wager round: lock only locks, host sees drawings privately, spotlight and hide all work', () => {
  let time = 1_000_000;
  const engine = createEngine({ now: () => time });
  engine.loadShow(normalizeTemplate({ name: 'W', rounds: [{ type: 'wager', title: 'Final', category: 'Cats', prompt: 'Draw a cat', answer: 'Cat' }] }));
  const a = engine.join({ name: 'Ada', roomCode: engine.state.roomCode }).playerId;
  const b = engine.join({ name: 'Bo', roomCode: engine.state.roomCode }).playerId;
  const act = (t, p) => { const r = engine.host(t, p); assert.ok(r.ok, `${t}: ${r.error}`); };
  const png = 'data:image/png;base64,iVBORw0KGgo=';
  act('round.goto', { index: 0 });
  act('wager.open');
  act('wager.draw');
  assert.equal(engine.screenView().round.prompt, 'Draw a cat');
  assert.ok(engine.submitDrawing(a, { drawing: png }).ok);
  assert.ok(engine.submitDrawing(b, { drawing: png }).ok);
  act('wager.lock');
  assert.equal(engine.screenView().round.phase, 'judging');
  assert.equal(engine.screenView().round.prompt, 'Draw a cat');
  assert.equal(engine.submitDrawing(a, { drawing: png }).ok, false); // locked
  // Host sees both privately, screen sees none yet.
  assert.ok(engine.hostView().round.players.every((p) => p.drawing && !p.shown));
  assert.ok(engine.screenView().round.players.every((p) => p.drawing === null));
  act('wager.spotlight', { playerId: b });
  const s = engine.screenView().round;
  assert.equal(s.focus, b);
  assert.ok(s.players.find((p) => p.id === b).drawing);
  assert.equal(s.players.find((p) => p.id === a).drawing, null);
  act('wager.showDrawing', { show: true });
  assert.ok(engine.screenView().round.players.every((p) => p.drawing));
  assert.equal(engine.screenView().round.focus, null);
  act('wager.showDrawing', { show: false });
  assert.ok(engine.screenView().round.players.every((p) => p.drawing === null));
  assert.equal(engine.host('wager.spotlight', { playerId: 'nope' }).ok, false);
});

test('wager round: typed-but-unlocked amounts lock in when the host moves on, with totals shown', () => {
  const engine = createEngine({ now: () => 1_000_000 });
  engine.loadShow(normalizeTemplate({ name: 'W', rounds: [{ type: 'wager', title: 'Final', category: 'Cats', prompt: 'Q', answer: 'A' }] }));
  const a = engine.join({ name: 'Ada', roomCode: engine.state.roomCode }).playerId;
  const b = engine.join({ name: 'Bo', roomCode: engine.state.roomCode }).playerId;
  engine.state.players[0].score = 800;
  engine.state.players[1].score = 300;
  const act = (t, p) => { const r = engine.host(t, p); assert.ok(r.ok, `${t}: ${r.error}`); };
  act('round.goto', { index: 0 });
  assert.equal(engine.hostView().round.phase, 'wagering'); // entering the round opens wagers by itself
  act('wager.open'); // the old button still works and is harmless
  assert.ok(engine.draftWager(a, { amount: 307 }).ok);
  assert.ok(engine.draftWager(b, { amount: 99999 }).ok); // clamped to what they have
  assert.equal(engine.hostView().round.players[0].draft, 307);
  assert.equal(engine.screenView().round.players[0].wager, null);
  act('wager.draw');
  const s = engine.screenView().round.players;
  assert.equal(s[0].wager, 307);
  assert.equal(s[0].total, 800);
  assert.equal(s[1].wager, 300);
  assert.equal(s[1].total, 300);
  engine.draftWager(a, { amount: 1 }); // too late, ignored
  assert.equal(engine.screenView().round.players[0].wager, 307);
});

function stepGame() {
  const engine = createEngine({ now: () => 1_000_000 });
  engine.loadShow(normalizeTemplate({ name: 'W', rounds: [{ type: 'wager', title: 'Final', category: 'Cats', prompt: 'Draw a cat', answer: 'Cat' }] }));
  const ids = ['Ada', 'Bo', 'Cy'].map((name) => engine.join({ name, roomCode: engine.state.roomCode }).playerId);
  engine.state.players.forEach((p) => { p.score = 500; });
  const act = (t, p) => { const r = engine.host(t, p); assert.ok(r.ok, `${t}: ${r.error}`); return r; };
  return { engine, ids, act };
}
const PNG = 'data:image/png;base64,iVBORw0KGgo=';

test('wager round: entering the round opens wagering and keeps a started round untouched', () => {
  const { engine, ids, act } = stepGame();
  assert.equal(engine.hostView().round, null);
  act('round.goto', { index: 0 });
  assert.equal(engine.hostView().round.phase, 'wagering');
  assert.ok(engine.draftWager(ids[0], { amount: 120 }).ok);
  act('wager.next'); // question + drawing
  act('round.goto', { index: -1 });
  act('round.goto', { index: 0 }); // coming back must not reopen or reset
  assert.equal(engine.hostView().round.phase, 'drawing');
  act('wager.reset'); // a reset starts again at "wagers open"
  assert.equal(engine.hostView().round.phase, 'wagering');
});

test('wager round: Right steps question, lock, each drawing one by one, then the answer; extra presses are harmless', () => {
  const { engine, ids, act } = stepGame();
  act('round.goto', { index: 0 });
  assert.equal(engine.hostView().round.nextLabel, 'Show question and start drawing');
  act('wager.next');
  assert.equal(engine.screenView().round.phase, 'drawing');
  assert.equal(engine.screenView().round.prompt, 'Draw a cat');
  ids.forEach((id) => assert.ok(engine.submitDrawing(id, { drawing: PNG }).ok));
  assert.equal(engine.hostView().round.nextLabel, 'Lock drawings');
  act('wager.next');
  assert.equal(engine.screenView().round.phase, 'judging');
  assert.ok(engine.screenView().round.players.every((p) => p.drawing === null));
  // Drawing A, B, C: exactly one at a time on the big screen.
  ids.forEach((id, i) => {
    act('wager.next');
    const s = engine.screenView().round;
    assert.equal(s.focus, id);
    assert.equal(s.answer, undefined);
    assert.ok(s.players.find((p) => p.id === id).drawing);
    assert.equal(s.players.filter((p) => p.drawing).length, i + 1); // earlier ones stay in the strip data
  });
  assert.equal(engine.hostView().round.nextLabel, 'Reveal answer');
  act('wager.next');
  let s = engine.screenView().round;
  assert.equal(s.answer, 'Cat');
  assert.equal(s.focus, null);
  assert.equal(engine.hostView().round.nextLabel, null);
  // Award by hand, then hammer Right: nothing changes.
  act('wager.judge', { playerId: ids[0], verdict: 'correct' });
  const scoreBefore = engine.state.players.map((p) => p.score);
  const ledgerBefore = engine.state.ledger.length;
  for (let i = 0; i < 4; i++) {
    const r = act('wager.next');
    assert.ok(r.notice);
  }
  s = engine.screenView().round;
  assert.equal(s.answer, 'Cat');
  assert.equal(s.players.find((p) => p.id === ids[0]).verdict, 'correct');
  assert.deepEqual(engine.state.players.map((p) => p.score), scoreBefore);
  assert.equal(engine.state.ledger.length, ledgerBefore);
});

test('wager round: Back steps the reveal back and skips people without a drawing', () => {
  const { engine, ids, act } = stepGame();
  act('round.goto', { index: 0 });
  act('wager.next');
  assert.ok(engine.submitDrawing(ids[0], { drawing: PNG }).ok);
  assert.ok(engine.submitDrawing(ids[2], { drawing: PNG }).ok); // Bo never drew
  act('wager.next'); // lock
  act('wager.next');
  assert.equal(engine.screenView().round.focus, ids[0]);
  act('wager.next');
  assert.equal(engine.screenView().round.focus, ids[2]); // Bo skipped
  act('wager.next'); // answer
  assert.equal(engine.screenView().round.answer, 'Cat');
  act('wager.back');
  assert.equal(engine.screenView().round.answer, undefined);
  assert.equal(engine.screenView().round.focus, ids[2]);
  act('wager.back');
  assert.equal(engine.screenView().round.focus, ids[0]);
  assert.equal(engine.screenView().round.players.find((p) => p.id === ids[2]).drawing, null);
  act('wager.back');
  assert.equal(engine.screenView().round.focus, null);
  assert.equal(engine.screenView().round.phase, 'judging');
  act('wager.back'); // drawings locked -> drawing open again
  assert.equal(engine.screenView().round.phase, 'drawing');
  assert.ok(engine.submitDrawing(ids[1], { drawing: PNG }).ok, 'drawing works again');
});

test('wager round: Back from drawing reopens wagers, keeps typed amounts, and a new wager counts', () => {
  const { engine, ids, act } = stepGame();
  act('round.goto', { index: 0 });
  assert.ok(engine.submitWager(ids[0], { amount: 100 }).ok);
  assert.ok(engine.draftWager(ids[1], { amount: 250 }).ok);
  assert.ok(act('wager.back').notice, 'already at the first step');
  act('wager.next'); // drawing; wagers are locked and revealed
  assert.equal(engine.screenView().round.players[0].wager, 100);
  act('wager.back');
  let v = engine.hostView().round;
  assert.equal(v.phase, 'wagering');
  assert.equal(engine.screenView().round.players[0].wager, null, 'wagers hidden again');
  assert.ok(engine.submitWager(ids[0], { amount: 400 }).ok, 'the wager can be placed again');
  assert.equal(engine.hostView().round.players[1].draft, 250, 'typed amount kept');
  act('wager.next');
  assert.equal(engine.screenView().round.players[0].wager, 400);
  assert.equal(engine.screenView().round.players[1].wager, 250);
});

test('wager round: going back to wagers takes back awarded points with ledger lines', () => {
  const { engine, ids, act } = stepGame();
  act('round.goto', { index: 0 });
  engine.submitWager(ids[0], { amount: 200 });
  act('wager.next');
  act('wager.judge', { playerId: ids[0], verdict: 'correct' });
  assert.equal(engine.state.players[0].score, 700);
  act('wager.back');
  assert.equal(engine.state.players[0].score, 500, 'points returned');
  assert.equal(engine.hostView().round.players[0].verdict, null);
  assert.equal(engine.state.ledger.length, 2, 'both the award and the undo are on record');
});

test('wager round: contestants lock in their drawing; the host decides what the screen shows', () => {
  const { engine, ids, act } = stepGame();
  act('round.goto', { index: 0 });
  assert.equal(engine.lockDrawing(ids[0]).ok, false, 'not open yet');
  act('wager.next');
  assert.ok(engine.submitDrawing(ids[0], { drawing: PNG }).ok);
  assert.ok(engine.lockDrawing(ids[0]).ok);
  assert.equal(engine.playView(engine.playBase(), ids[0]).me.wager.locked, true);
  assert.equal(engine.submitDrawing(ids[0], { drawing: PNG }).ok, false, 'locked drawings do not change');
  assert.equal(engine.hostView().round.players[0].locked, true);
  assert.equal(engine.hostView().round.players[0].shown, false, 'still private to the host');
  assert.equal(engine.screenView().round.players[0].drawing, null);
  assert.ok(engine.lockDrawing(ids[0], { locked: false }).ok);
  assert.ok(engine.submitDrawing(ids[0], { drawing: PNG }).ok);
  engine.lockDrawing(ids[0]);
  act('wager.unlockDrawing', { playerId: ids[0] });
  assert.equal(engine.hostView().round.players[0].locked, false);
});

test('wager round: the host can keep the question off the big screen; phones still get it', () => {
  const { engine, ids, act } = stepGame();
  act('round.goto', { index: 0 });
  act('wager.next');
  assert.equal(engine.screenView().round.prompt, 'Draw a cat');
  act('wager.question', { show: false });
  assert.equal(engine.screenView().round.prompt, undefined);
  assert.equal(engine.playView(engine.playBase(), ids[0]).round.prompt, 'Draw a cat');
  assert.equal(engine.hostView().round.questionShown, false);
  act('wager.question', { show: true });
  assert.equal(engine.screenView().round.prompt, 'Draw a cat');
});

test('remote: in a wager round Right is next step and Left is back, never a hold or buzzer action', async () => {
  const { remoteDecision } = await import('../client/src/lib/remoteLogic.js');
  assert.deepEqual(remoteDecision('next', { isWager: true }).steps, [['wager.next']]);
  assert.deepEqual(remoteDecision('back', { isWager: true }).steps, [['wager.back']]);
  assert.equal(remoteDecision('next', { isWager: true, hasQuestion: true, isBoard: true }).kind, 'act');
});

test('remote does nothing while a High Roller wager is still being set', () => {
  const ctx = { hasQuestion: true, winnerId: null, hasItem: true, resolved: false, revealed: false, isBoard: true, riskPending: true };
  assert.equal(remoteDecision('next', ctx).kind, 'say');
  assert.equal(remoteDecision('back', ctx).kind, 'say', 'Left must not reopen the buzzers');
  assert.equal(remoteDecision('next', { ...ctx, riskPending: false }).kind, 'hold');
});
