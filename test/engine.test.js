import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createEngine } from '../server/engine.js';
import { normalizeTemplate } from '../server/templates.js';
import { isHostMachine } from '../server/network.js';

const sample = normalizeTemplate(
  JSON.parse(readFileSync(new URL('../seed/games/sample-show.json', import.meta.url), 'utf8')),
);

function setup(names = ['Ada', 'Bo', 'Cy']) {
  let time = 1_000_000;
  const engine = createEngine({ now: () => time });
  engine.loadShow(sample);
  const ids = names.map(
    (name) => engine.join({ name, roomCode: engine.state.roomCode }).playerId,
  );
  const act = (type, payload) => {
    const result = engine.host(type, payload);
    assert.ok(result.ok, `${type}: ${result.error}`);
    return result;
  };
  const player = (id) => engine.state.players.find((p) => p.id === id);
  return { engine, ids, act, player, wait: (ms) => (time += ms) };
}

const board = sample.rounds[0];
const clue = (column, row) => board.categories[column].clues[row].id;

function assertLedgerMatches(engine) {
  for (const p of engine.state.players) {
    const sum = engine.state.ledger.filter((e) => e.playerId === p.id).reduce((s, e) => s + e.delta, 0);
    assert.equal(p.score, sum, `ledger for ${p.name}`);
  }
}

test('join checks room code, duplicate names and signature data', () => {
  const { engine } = setup(['Ada']);
  const roomCode = engine.state.roomCode;
  assert.equal(engine.join({ name: 'Bo', roomCode: '9999' === roomCode ? '1111' : '9999' }).ok, false);
  assert.equal(engine.join({ name: 'ada', roomCode }).ok, false);
  assert.equal(engine.join({ name: '   ', roomCode }).ok, false);
  assert.equal(engine.join({ name: 'Eve', roomCode, signature: 'data:text/html;base64,AAAA' }).ok, false);
  assert.equal(engine.join({ name: 'Eve', roomCode: roomCode.toLowerCase(), signature: 'data:image/png;base64,AAAA' }).ok, true);
});

test('first buzz wins, later presses are timed, question vanishes', () => {
  const { engine, ids: [a, b], act, wait } = setup();
  act('round.goto', { index: 0 });
  assert.equal(engine.buzz(a).result, 'closed');
  act('board.open', { clueId: clue(0, 0) });
  assert.ok(engine.screenView().round.question.text);
  assert.equal(engine.buzz(a).result, 'won');
  wait(42);
  assert.equal(engine.buzz(b).result, 'late');
  assert.equal(engine.buzz(b).changed, false, 'spamming does not rebroadcast');
  assert.deepEqual(engine.state.buzz.order.map((o) => o.ms), [0, 42]);
  for (const view of [engine.screenView(), engine.playBase()]) {
    assert.equal(view.round.question.text, undefined);
  }
  act('question.visibility', { hidden: false });
  assert.ok(engine.screenView().round.question.text);
});

test('answers, notes and tokens never reach contestants or the screen early', () => {
  const { engine, act } = setup();
  act('round.goto', { index: 0 });
  act('board.open', { clueId: clue(4, 4) });
  const answer = board.categories[4].clues[4].answer;
  for (const view of [engine.screenView(), engine.playBase()]) {
    const wire = JSON.stringify(view);
    assert.ok(!wire.includes(`"${answer}"`));
    assert.ok(!wire.includes('"notes"') && !wire.includes('"token"'));
    assert.ok(!wire.includes('Which planet'), 'unopened questions are not sent');
  }
  act('answer.reveal');
  assert.equal(engine.screenView().round.question.answer, answer);
});

test('wrong answer deducts, locks out, and re-show reopens for others', () => {
  const { engine, ids: [a, b], act, player } = setup();
  act('round.goto', { index: 0 });
  act('board.open', { clueId: clue(0, 1) });
  engine.buzz(a);
  act('judge', { verdict: 'wrong' });
  assert.equal(player(a).score, -200);
  assert.equal(engine.state.buzz.open, false);
  assert.equal(engine.state.hidden, true);
  act('buzz.reopen');
  assert.equal(engine.buzz(a).result, 'locked');
  assert.equal(engine.buzz(b).result, 'won');
  act('judge', { verdict: 'correct' });
  assert.equal(player(b).score, 200);
  assert.equal(engine.host('judge', { verdict: 'correct', playerId: b }).ok, false, 'no double award');
  assertLedgerMatches(engine);
});

test('judging a player who did not buzz leaves buzzers open', () => {
  const { engine, ids: [a, b], act } = setup();
  act('round.goto', { index: 0 });
  act('board.open', { clueId: clue(0, 0) });
  act('judge', { verdict: 'wrong', playerId: a });
  assert.equal(engine.buzz(b).result, 'won');
});

test('boosters and Shields are gone: nothing to grant, arm or hold, and views carry no booster data', () => {
  const { engine, ids: [a, b], act, player } = setup();
  for (const type of ['booster.grant', 'booster.arm', 'booster.disarm']) {
    assert.equal(engine.host(type, { playerId: a, type: 'double', delta: 1, targetId: b }).ok, false, `${type} no longer exists`);
  }
  assert.equal(typeof engine.playerBooster, 'undefined');
  assert.equal(player(a).boosters, undefined);
  for (const view of [engine.screenView(), engine.hostView(), engine.playView(engine.playBase(), a)]) {
    const wire = JSON.stringify(view);
    assert.ok(!/booster|armed|shield/i.test(wire.replace(/"CARD_NAMES"/g, '')), 'no booster or shield data');
  }
  assert.equal(engine.playView(engine.playBase(), a).me.canArm, undefined);
  act('round.goto', { index: 0 });
  act('board.open', { clueId: clue(0, 0) });
  engine.buzz(a);
  act('judge', { verdict: 'correct' });
  assert.equal(player(a).score, 100, 'a plain answer is worth exactly the tile');
  assertLedgerMatches(engine);
});

test('ledger entries can be halved, deducted, voided and restored', () => {
  const { engine, ids: [a], act, player } = setup();
  act('score.adjust', { playerId: a, delta: 200 });
  const entryId = engine.state.ledger[0].id;
  act('ledger.amend', { entryId, mode: 'half' });
  assert.equal(player(a).score, 100);
  act('ledger.amend', { entryId, mode: 'deduct', amount: 30 });
  assert.equal(player(a).score, 70);
  // Clicking an adjustment edits the entry it belongs to.
  act('ledger.amend', { entryId: engine.state.ledger.at(-1).id, mode: 'void' });
  assert.equal(player(a).score, 0);
  act('ledger.amend', { entryId, mode: 'restore' });
  assert.equal(player(a).score, 200);
  act('score.set', { playerId: a, score: 55 });
  assert.equal(player(a).score, 55);
  assert.equal(engine.host('score.adjust', { playerId: a, delta: 'abc' }).ok, false);
  assertLedgerMatches(engine);
});

test('silhouette freezes at the millisecond of the buzz and resumes from there', () => {
  const { engine, ids: [a, b], act, wait } = setup();
  act('round.goto', { index: 1 });
  assert.equal(engine.screenView().round.image, undefined);
  act('sil.start');
  assert.ok(engine.screenView().round.image);
  assert.equal(engine.playBase().round.image, undefined, 'phones never get the unrevealed file');
  wait(6543);
  engine.buzz(a);
  wait(10_000);
  assert.equal(engine.screenView().round.elapsedMs, 6543);
  assert.equal(engine.screenView().round.image, undefined);
  assert.equal(engine.host('sil.resume').ok, false, 'judge first');
  act('judge', { verdict: 'wrong' });
  act('sil.resume');
  wait(1000);
  assert.equal(engine.screenView().round.elapsedMs, 7543);
  assert.equal(engine.buzz(b).result, 'won');
  act('buzz.pass');
  act('answer.reveal');
  assert.ok(engine.playBase().round.image);
  assert.equal(engine.playBase().round.answer, 'A rocket');
});

test('clocks finish by themselves', () => {
  const { engine, act, wait } = setup();
  act('round.goto', { index: 1 });
  act('sil.start');
  act('timer.set', { seconds: 5 });
  act('timer.start');
  assert.equal(engine.nextDeadline(), 5000);
  wait(5000);
  assert.deepEqual(engine.tick().fx, ['timeup']);
  wait(15_000);
  assert.equal(engine.tick().changed, true);
  assert.equal(engine.screenView().round.status, 'revealed');
  assert.equal(engine.nextDeadline(), null);
});

test('fast money: custom answers, point edits and the grand reveal order', () => {
  const { engine, ids: [a, b], act } = setup();
  act('round.goto', { index: 2 });
  act('fast.finalist', { slot: 0, playerId: a });
  act('fast.finalist', { slot: 1, playerId: b });
  act('fast.mark', { answerIndex: 0 });
  act('fast.custom', { text: '  Banana  ' });
  assert.equal(engine.state.fast['round-fast'].entries[0][1].points, 0, 'custom answers default to 0 points');
  act('fast.setPoints', { slot: 0, promptIndex: 1, points: 12 });
  act('fast.active', { slot: 1 });
  act('fast.mark', { answerIndex: null, promptIndex: 0 });
  act('fast.custom', { text: 'Pear', points: 7, promptIndex: 1 });
  assert.equal(engine.host('fast.custom', { text: '   ' }).ok, false);
  const screen = () => engine.screenView().round;
  assert.deepEqual(screen().rows[0][0], { covered: true });
  act('fast.grand', { mode: 'start' });
  assert.ok(screen().rows.every((row) => row.every((c) => c === null)), 'nothing shown before the first step');
  act('fast.grand', { mode: 'next' }); // finalist 1, answer 1
  assert.ok(screen().rows[0][0] && screen().rows[0][1] === null && screen().rows[1][0] === null);
  act('fast.grand', { mode: 'next' }); // finalist 2, answer 1
  assert.deepEqual(screen().rows[0][1], { text: 'No match', points: 0, prompt: engine.state.show.rounds.find((r) => r.type === 'fastmoney').prompts[0].prompt });
  act('fast.grand', { mode: 'next' }); // finalist 1, answer 2
  const q = (i) => engine.state.show.rounds.find((r) => r.type === 'fastmoney').prompts[i].prompt;
  assert.deepEqual(screen().rows[1][0], { text: 'Banana', points: 12, prompt: q(1) });
  assert.equal(screen().rows[1][1], null);
  assert.equal(screen().totals[1], 0);
  act('fast.grand', { mode: 'all' });
  assert.deepEqual(screen().rows[1][1], { text: 'Pear', points: 7, prompt: q(1) });
  assert.equal(screen().totals[1], 7);
  assert.equal(engine.host('fast.grand', { mode: 'next' }).ok, false);
  act('fast.grand', { mode: 'back' });
  assert.equal(screen().revealStep, screen().stepCount - 1);
});

test('fast money: marking, duplicates, covering, goal and banking', () => {
  const { engine, ids: [a, b], act, player } = setup();
  act('round.goto', { index: 2 });
  act('fast.finalist', { slot: 0, playerId: a });
  act('fast.finalist', { slot: 1, playerId: b });
  assert.equal(engine.host('fast.finalist', { slot: 1, playerId: a }).ok, false);
  assert.equal(engine.screenView().round.prompt, null, 'prompt secret until the clock starts');
  act('fast.start');
  assert.ok(engine.screenView().round.prompt);
  assert.equal(engine.playView(engine.playBase(), b).round.prompt, null, 'waiting finalist');
  assert.ok(engine.playView(engine.playBase(), a).round.prompt);
  for (let p = 0; p < 5; p++) act('fast.mark', { answerIndex: 0 });
  assert.equal(engine.screenView().round.totals[0], null, 'answers are private by default');
  assert.deepEqual(engine.screenView().round.rows[0][0], { covered: true });
  act('fast.cover', { slot: 0, covered: false });
  assert.equal(engine.screenView().round.totals[0], 38 + 41 + 44 + 39 + 36);

  act('fast.active', { slot: 1 });
  assert.deepEqual(engine.screenView().round.rows[0][0], { covered: true });
  assert.ok(!JSON.stringify(engine.screenView()).includes('Check your phone'));
  const dup = act('fast.mark', { answerIndex: 0, promptIndex: 0 });
  assert.deepEqual(dup.fx, ['duplicate']);
  assert.equal(engine.state.fast['round-fast'].entries[1][0], undefined);
  act('fast.mark', { answerIndex: null, promptIndex: 0 });

  assert.equal(engine.state.fast['round-fast'].celebrated, false, '198 is short of 200');
  act('fast.active', { slot: 0 });
  act('fast.clear', { slot: 0, promptIndex: 4 });
  act('fast.bank');
  assert.equal(player(a).score, 0, 'finale points never go into the regular score');
  assert.equal(engine.state.finale[a], 162);
  assert.equal(engine.host('fast.bank').ok, false, 'no double banking');
  act('fast.reset');
  act('fast.mark', { answerIndex: 0, promptIndex: 0 });
  act('fast.bank');
  assert.equal(engine.state.finale[a], 200, 'a replay after reset adds on top of the finale tally');
  assert.equal(player(a).score, 0);
  assertLedgerMatches(engine);
});

test('a saved session restores with clocks paused', () => {
  const { engine, ids: [a], act } = setup();
  act('score.adjust', { playerId: a, delta: 300 });
  act('round.goto', { index: 1 });
  act('sil.start');
  const restored = createEngine({ state: JSON.parse(JSON.stringify(engine.state)) });
  assert.equal(restored.state.players[0].score, 300);
  assert.equal(restored.screenView().round.status, 'paused');
  assert.equal(restored.nextDeadline(), null);
});

test('removing a player leaves nothing pointing at them', () => {
  const { engine, ids: [a, b], act } = setup();
  act('buzz.reset');
  engine.buzz(b);
  act('player.remove', { playerId: b });
  assert.equal(engine.state.buzz.winnerId, null);
});

test('bad input is rejected without crashing', () => {
  const { engine, act } = setup();
  for (const type of ['nope', '__proto__', 'constructor']) assert.equal(engine.host(type).ok, false);
  act('round.goto', { index: 0 });
  assert.equal(engine.host('board.open', { clueId: 'x' }).ok, false);
  assert.equal(engine.host('sil.start').ok, false);
  assert.equal(engine.host('judge', { verdict: 'correct' }).ok, false);
});

test('templates are normalised', () => {
  const t = normalizeTemplate({
    name: ' x ',
    rounds: [
      { type: 'board', values: [100, 'a'], categories: [{ id: 'same', clues: [{ image: '/uploads/../x.png' }] }, { id: 'same' }] },
      { type: 'mystery' },
    ],
  });
  assert.equal(t.rounds.length, 1);
  assert.deepEqual(t.rounds[0].values, [100, 200]);
  assert.equal(t.rounds[0].categories[0].clues.length, 2);
  assert.equal(t.rounds[0].categories[0].clues[0].image, '');
  assert.notEqual(t.rounds[0].categories[0].id, t.rounds[0].categories[1].id);
});

test('only the host computer skips the PIN', () => {
  const local = { remoteAddress: '::ffff:127.0.0.1', headers: { host: 'localhost:3000' } };
  assert.equal(isHostMachine(local), true);
  assert.equal(isHostMachine({ ...local, remoteAddress: '192.0.2.50' }), false);
  assert.equal(isHostMachine({ ...local, headers: { host: 'evil.example:3000' } }), false);
  assert.equal(isHostMachine({ ...local, headers: { host: 'localhost:3000', origin: 'http://evil.example' } }), false);
  assert.equal(isHostMachine({ ...local, headers: { host: 'localhost:3000', 'x-real-ip': '192.0.2.50' } }), false);
});

// ---------- Meowney Money additions ----------
import { createRoomManager } from '../server/rooms.js';
import { revealPct } from '../client/src/lib/reveal.js';
import { OPEN_ANIM_MS } from '../server/engine.js';

test('room codes are 4 digits and never collide between active rooms', () => {
  const rooms = createRoomManager();
  const codes = new Set();
  for (let i = 0; i < 200; i++) {
    const room = rooms.create({ ownerId: 'o' });
    assert.match(room.code, /^\d{4}$/);
    assert.ok(!codes.has(room.code));
    codes.add(room.code);
  }
});

test('idle rooms expire after 1 hour and a closed code can be reused', () => {
  let t = 0;
  const rooms = createRoomManager({ now: () => t });
  const room = rooms.create();
  t = 59 * 60_000;
  assert.deepEqual(rooms.idle(), []);
  rooms.touch(room.code);
  t = 118 * 60_000;
  assert.deepEqual(rooms.idle(), []);
  t = 119 * 60_000 + 1;
  assert.deepEqual(rooms.idle(), [room.code]);
  rooms.close(room.code);
  assert.equal(rooms.get(room.code), null);
});

test('host and screen keys are checked per room', () => {
  const rooms = createRoomManager();
  const a = rooms.create();
  const b = rooms.create();
  assert.ok(rooms.isHost(a, a.hostKey));
  assert.ok(!rooms.isHost(a, b.hostKey));
  assert.ok(!rooms.isScreen(a, a.hostKey));
});

test('disappear on buzz: only before the post-animation timer ends', () => {
  const { engine, ids, act, wait } = setup();
  const id = clue(0, 0);
  act('round.goto', { index: 0 });
  // Buzz inside the grace window: hidden.
  act('board.open', { clueId: id });
  wait(OPEN_ANIM_MS + 2000);
  engine.buzz(ids[0]);
  assert.equal(engine.state.hidden, true);
  // Buzz after the 6 second timer: stays visible.
  act('board.close', {});
  act('board.open', { clueId: id });
  wait(OPEN_ANIM_MS + 6001);
  engine.buzz(ids[1]);
  assert.equal(engine.state.hidden, false);
});

test('the timer does not run while the open animation is still playing', () => {
  const { engine, ids, act, wait } = setup();
  act('round.goto', { index: 0 });
  act('board.open', { clueId: clue(0, 1) });
  wait(OPEN_ANIM_MS + 5900); // 5.9s after the animation ended
  engine.buzz(ids[0]);
  assert.equal(engine.state.hidden, true);
});

test('a tile with disappearOnBuzz off never hides', () => {
  const { engine, ids, act } = setup();
  act('round.goto', { index: 0 });
  const tile = engine.state.show.rounds[0].categories[0].clues[2];
  tile.disappearOnBuzz = false;
  act('board.open', { clueId: tile.id });
  engine.buzz(ids[0]);
  assert.equal(engine.state.hidden, false);
});

test('older boards without the new fields default to disappear on, 6 seconds', () => {
  const t = normalizeTemplate({ rounds: [{ type: 'board', values: [100], categories: [{ title: 'A', clues: [{ question: 'q' }] }] }] });
  assert.equal(t.rounds[0].categories[0].clues[0].disappearOnBuzz, true);
  assert.equal(t.rounds[0].disappearDelaySec, 6);
  assert.equal(t.shareable, true);
});

test('png reveal freezes on buzz and resumes after reopen', () => {
  const { engine, ids, act, wait } = setup();
  act('round.goto', { index: 0 });
  const tile = engine.state.show.rounds[0].categories[0].clues[3];
  tile.image = '/uploads/x.png';
  tile.imageReveal = { mode: 'fade', durationSec: 10, stepSec: 5, steps: [10, 100] };
  act('board.open', { clueId: tile.id });
  wait(OPEN_ANIM_MS + 4000);
  engine.buzz(ids[0]);
  const frozen = engine.hostView().question && engine.screenView().round.question.imageReveal;
  assert.equal(frozen.frozen, true);
  assert.equal(frozen.pct, 40);
  wait(5000);
  assert.equal(engine.screenView().round.question.imageReveal.pct, 40);
  act('buzz.reopen');
  wait(2000);
  assert.equal(engine.screenView().round.question.imageReveal.pct, 60);
  // Phones do not get the picture file while it is still being revealed.
  assert.equal(engine.playBase().round.question.image, undefined);
});

test('stepped reveal advances in preset percentages', () => {
  const { engine, act, wait } = setup();
  act('round.goto', { index: 0 });
  const tile = engine.state.show.rounds[0].categories[0].clues[3];
  tile.image = '/uploads/x.png';
  tile.imageReveal = { mode: 'steps', durationSec: 10, stepSec: 5, steps: [10, 20, 50] };
  act('board.open', { clueId: tile.id });
  wait(OPEN_ANIM_MS + 100);
  assert.equal(engine.screenView().round.question.imageReveal.pct, 10);
  wait(5000);
  assert.equal(engine.screenView().round.question.imageReveal.pct, 20);
  wait(60_000);
  assert.equal(engine.screenView().round.question.imageReveal.pct, 50);
});

test('the join QR code is off by default and the host can toggle it', () => {
  const { engine, act } = setup();
  assert.equal(engine.screenView().showQr, false);
  act('qr.show');
  assert.equal(engine.screenView().showQr, true);
  act('qr.hide');
  assert.equal(engine.screenView().showQr, false);
});

test('test card can be repeated and buzzers work on it', () => {
  const { engine, ids, act } = setup();
  act('testcard.show');
  assert.equal(engine.screenView().testCard, true);
  assert.equal(engine.buzz(ids[0]).result, 'won');
  act('testcard.reset');
  assert.equal(engine.buzz(ids[1]).result, 'won');
  assert.equal(act('testcard.sound', { cue: 'fanfare' }).fx[0], 'fanfare');
  assert.equal(engine.host('testcard.sound', { cue: 'nope' }).ok, false);
  act('testcard.hide');
  assert.equal(engine.screenView().testCard, false);
});

function wagerGame() {
  const g = setup(['Ada', 'Bo', 'Cy']);
  g.engine.loadShow(normalizeTemplate({
    name: 'W',
    rounds: [{ type: 'wager', title: 'Final', category: 'Cats', prompt: 'Draw a cat', answer: 'Cat' }],
  }));
  g.engine.state.players.forEach((p, i) => (p.score = [500, -400, 0][i]));
  g.act('round.goto', { index: 0 });
  return g;
}

test('wagers are private, limited, and revealed one by one or all at once', () => {
  const { engine, ids, act } = wagerGame();
  act('wager.open');
  assert.equal(engine.submitWager(ids[0], { amount: 501 }).ok, false);
  assert.equal(engine.submitWager(ids[0], { amount: -1 }).ok, false);
  assert.ok(engine.submitWager(ids[0], { amount: 500 }).ok);
  assert.ok(engine.submitWager(ids[1], { amount: 400 }).ok); // at -400 they may risk 400
  assert.equal(engine.submitWager(ids[1], { amount: 401 }).ok, false);
  assert.equal(engine.submitWager(ids[2], { amount: 1 }).ok, false); // 0 points, 0 limit
  // Hidden from the screen and from other phones.
  const screen = engine.screenView().round.players;
  assert.ok(screen.every((p) => p.wager === null));
  assert.equal(screen[0].submitted, true);
  assert.equal(engine.playView(engine.playBase(), ids[1]).me.wager.amount, 400);
  assert.equal(engine.playView(engine.playBase(), ids[1]).me.wager.max, 400);
  // Host sees all; the reveal controls work.
  assert.equal(engine.hostView().round.players[0].wager, 500);
  act('wager.revealNext');
  assert.equal(engine.screenView().round.players[0].wager, 500);
  assert.equal(engine.screenView().round.players[1].wager, null);
  act('wager.revealAll');
  assert.equal(engine.screenView().round.players[1].wager, 400);
});

test('wager judging adds or subtracts exactly the wager', () => {
  const { engine, ids, act, player } = wagerGame();
  act('wager.open');
  engine.submitWager(ids[0], { amount: 300 });
  engine.submitWager(ids[1], { amount: 400 });
  act('wager.draw');
  assert.ok(engine.submitDrawing(ids[0], { drawing: 'data:image/png;base64,AAAA' }).ok);
  assert.equal(engine.screenView().round.players[0].drawing, null);
  act('wager.judge', { playerId: ids[0], verdict: 'wrong' });
  act('wager.judge', { playerId: ids[1], verdict: 'correct' });
  assert.equal(player(ids[0]).score, 200);
  assert.equal(player(ids[1]).score, 0);
  // A verdict can be changed: the earlier effect is undone exactly once.
  act('wager.judge', { playerId: ids[0], verdict: 'correct' });
  assert.equal(player(ids[0]).score, 800);
  act('wager.judge', { playerId: ids[0], verdict: 'correct' });
  assert.equal(player(ids[0]).score, 800);
  act('wager.judge', { playerId: ids[0], verdict: 'wrong' });
  assert.equal(player(ids[0]).score, 200);
});

test('summary lists final scores, boards used and every point event', () => {
  const { engine, ids, act } = setup();
  act('round.goto', { index: 0 });
  act('board.open', { clueId: clue(0, 0) });
  engine.buzz(ids[0]);
  act('judge', { verdict: 'correct' });
  const summary = engine.summary();
  assert.equal(summary.players[0].name, 'Ada');
  assert.ok(summary.players[0].score > 0);
  assert.equal(summary.boards[0].name, sample.name);
  assert.equal(summary.ledger.length, 1);
});

test('the browser and server agree on the picture reveal from the first millisecond (no 900 ms head start)', () => {
  const { engine, act, wait } = setup();
  act('round.goto', { index: 0 });
  const tile = engine.state.show.rounds[0].categories[0].clues[3];
  tile.image = '/uploads/x.png';
  tile.imageReveal = { mode: 'steps', durationSec: 10, stepSec: 5, steps: [10, 20, 50] };
  act('board.open', { clueId: tile.id });
  // The screen receives the state the instant the tile opens (its own clock starts here).
  const received = engine.screenView().round.question.imageReveal;
  assert.equal(received.elapsedMs, -OPEN_ANIM_MS, 'told how long the open animation still has to run');
  assert.equal(received.pct, 10);
  let browserNow = 0;
  for (const ms of [200, 700, 899, 901, 4900, 5000, 5100, 11_000]) {
    wait(ms - browserNow);
    browserNow = ms;
    const server = engine.screenView().round.question.imageReveal;
    // What the server says the picture is at this instant, vs what the browser computes alone.
    const serverPct = revealPct(server, 0, false, 0);
    const browserPct = revealPct(received, 0, false, ms);
    assert.equal(browserPct, serverPct, `at ${ms} ms after opening`);
  }
  // The fade mode never runs ahead either: 0% until the animation ends, 10% one second later.
  const fadeTile = engine.state.show.rounds[0].categories[1].clues[3];
  fadeTile.image = '/uploads/y.png';
  fadeTile.imageReveal = { mode: 'fade', durationSec: 10, stepSec: 5, steps: [100] };
  act('board.close', {});
  act('board.open', { clueId: fadeTile.id });
  const fadeReceived = engine.screenView().round.question.imageReveal;
  assert.equal(revealPct(fadeReceived, 0, false, OPEN_ANIM_MS - 1), 0);
  assert.equal(Math.round(revealPct(fadeReceived, 0, false, OPEN_ANIM_MS + 1000)), 10);
  // A buzz just after the animation freezes at the same value the browser had reached.
  wait(OPEN_ANIM_MS + 1000);
  const { ids } = { ids: engine.state.players.map((p) => p.id) };
  engine.buzz(ids[0]);
  assert.equal(engine.screenView().round.question.imageReveal.pct, 10);
});

// ---------- Milestone 3: cards (2x, Steal, High Roller) ----------
function cardSetup() {
  const s = setup();
  s.act('round.goto', { index: 0 });
  const set = (col, row, card) => {
    const q = s.engine.state.show.rounds[0].categories[col].clues[row];
    q.card = card;
    q.doubleScore = card === 'double';
    return q.id;
  };
  return { ...s, set };
}

test('legacy doubleScore still means the 2x card; card field wins when present', () => {
  const { engine, act, set } = cardSetup();
  const id = set(0, 0, 'none');
  engine.state.show.rounds[0].categories[0].clues[0].doubleScore = true;
  act('board.open', { clueId: id });
  assert.equal(engine.screenView().round.question.card, 'double');
  assert.equal(engine.screenView().round.question.value, 200);
});

test('Steal card: winner takes the tile points from the leader by default, or from the chosen rival', () => {
  const { engine, ids: [a, b, c], act, player, set } = cardSetup();
  act('score.set', { playerId: b, score: 500 });
  const id = set(0, 0, 'steal');
  act('board.open', { clueId: id });
  const q = engine.screenView().round.question;
  assert.equal(q.card, 'steal');
  assert.ok(q.introMs > 0, 'banner first');
  engine.buzz(a);
  act('judge', { verdict: 'correct' });
  assert.equal(player(a).score, 200, '+100 for the answer, +100 taken');
  assert.equal(player(b).score, 400, 'leader loses the tile value');
  assert.equal(player(c).score, 0);
  assertLedgerMatches(engine);

  const id2 = set(0, 1, 'steal');
  act('board.open', { clueId: id2 });
  act('board.stealFrom', { playerId: c });
  assert.equal(engine.screenView().round.question.stealFrom, 'Cy');
  engine.buzz(a);
  act('judge', { verdict: 'correct' });
  assert.equal(player(c).score, -200);
  assert.equal(player(a).score, 600, '+200 for the tile, +200 stolen, on top of 200');
  assertLedgerMatches(engine);
});

test('Steal card: a wrong answer steals nothing', () => {
  const { engine, ids: [a, b], act, player, set } = cardSetup();
  act('score.set', { playerId: b, score: 500 });
  act('board.open', { clueId: set(0, 0, 'steal') });
  engine.buzz(a);
  act('judge', { verdict: 'wrong' });
  assert.equal(player(b).score, 500);
  assert.equal(player(a).score, -100);
  act('board.open', { clueId: set(0, 1, 'steal') });
  engine.buzz(a);
  act('judge', { verdict: 'correct' });
  assert.equal(player(b).score, 300, 'the next Steal tile works normally');
  assert.equal(player(a).score, 300, '-100 for the wrong answer, then +200 and +200 stolen');
});

test('Shield tiles no longer exist: an old show with one plays (and loads) as a plain tile', () => {
  const { engine, ids: [a], act, player, set } = cardSetup();
  const id = set(0, 0, 'shield');
  act('board.open', { clueId: id });
  assert.ok(!engine.screenView().round.question.card || engine.screenView().round.question.card === 'none');
  engine.buzz(a);
  act('judge', { verdict: 'correct' });
  assert.equal(player(a).score, 100);
  assertLedgerMatches(engine);
});

test('High Roller: pick player, lock the others out, wager, then buzz and judge on the wager', () => {
  const { engine, ids: [a, b, c], act, player, set } = cardSetup();
  act('score.set', { playerId: a, score: 1000 });
  act('board.open', { clueId: set(0, 0, 'risk') });
  let q = engine.screenView().round.question;
  assert.equal(q.card, 'risk');
  assert.equal(q.risk.phase, 'pick');
  assert.equal(q.text, undefined, 'question hidden until the wager is locked');
  assert.equal(engine.state.buzz.open, false);
  assert.equal(engine.host('buzz.open').ok, false, 'cannot open buzzers yet');
  assert.equal(engine.host('judge', { verdict: 'correct', playerId: a }).ok, false);

  act('risk.choose', { playerId: a });
  assert.deepEqual([...engine.state.buzz.lockedOut].sort(), [b, c].sort());
  assert.equal(engine.playerRisk(b, { amount: 10 }).ok, false, 'not your wager');
  assert.equal(engine.host('risk.lock').ok, false, 'needs an amount');
  assert.equal(engine.host('risk.set', { amount: 5000 }).ok, false, 'above the max');
  assert.ok(engine.playerRisk(a, { amount: 700 }).ok);
  assert.equal(engine.playView(engine.playBase(), a).me.risk.draft, 700);
  assert.equal(engine.screenView().round.question.risk.wager, null, 'wager hidden until locked');
  assert.ok(engine.playerRisk(a, { amount: 700, lock: true }).ok);
  // The player's Lock in tells the host, but never reveals the question: only the host does that.
  assert.equal(engine.hostView().question.risk.playerLocked, true);
  assert.equal(engine.hostView().question.risk.draft, 700);
  assert.equal(engine.playView(engine.playBase(), a).me.risk.locked, true);
  q = engine.screenView().round.question;
  assert.equal(q.risk.phase, 'wager');
  assert.equal(q.text, undefined, 'question still hidden after the player locks');
  assert.equal(engine.playerRisk(a, { amount: 5 }).ok, false, 'a locked wager cannot be edited');
  assert.ok(engine.playerRisk(a, { unlock: true }).ok, 'but the player may take it back');
  assert.equal(engine.hostView().question.risk.playerLocked, false);
  assert.ok(engine.playerRisk(a, { amount: 700, lock: true }).ok);
  assert.ok(engine.host('risk.lock').ok, 'the host presses Next to reveal');

  q = engine.screenView().round.question;
  assert.equal(q.risk.wager, 700);
  assert.equal(q.value, 700);
  assert.ok(q.text, 'question shows after the lock');
  assert.equal(engine.buzz(b).result, 'locked');
  assert.equal(engine.buzz(a).result, 'won');
  assert.equal(engine.host('judge', { verdict: 'correct', playerId: b }).ok, false, 'only the High Roller');
  act('judge', { verdict: 'correct' });
  assert.equal(player(a).score, 1700);
  assertLedgerMatches(engine);
});

test('High Roller: a wrong answer always loses the wager, even with deduct-on-wrong off', () => {
  const { engine, ids: [a], act, player, set } = cardSetup();
  engine.state.show.settings.deductOnWrong = false;
  act('score.set', { playerId: a, score: 300 });
  act('board.open', { clueId: set(0, 0, 'risk') });
  act('risk.choose', { playerId: a });
  act('risk.lock', { amount: 250 });
  engine.buzz(a);
  act('judge', { verdict: 'wrong' });
  assert.equal(player(a).score, 50);
  // A fresh start can pick again before locking.
  act('board.open', { clueId: set(0, 1, 'risk') });
  act('risk.choose', { playerId: a });
  act('risk.reset');
  assert.equal(engine.screenView().round.question.risk.phase, 'pick');
  assertLedgerMatches(engine);
});

test('normalizeTemplate: card field, with doubleScore kept in step and legacy shows still working', () => {
  const t = normalizeTemplate(JSON.parse(readFileSync(new URL('../seed/games/sample-show.json', import.meta.url), 'utf8')));
  const c = t.rounds[0].categories[0].clues;
  assert.ok(c.every((q) => q.card === (q.doubleScore ? 'double' : 'none')));
  const raw = { ...t, rounds: [{ ...t.rounds[0], categories: [{ ...t.rounds[0].categories[0], clues: [{ ...c[0], card: 'risk' }, { ...c[1], card: 'bogus', doubleScore: true }, ...c.slice(2)] }] }] };
  const n = normalizeTemplate(raw).rounds[0].categories[0].clues;
  assert.equal(n[0].card, 'risk');
  assert.equal(n[0].doubleScore, false);
  assert.equal(n[1].card, 'double');
});
