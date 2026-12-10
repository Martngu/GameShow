import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createEngine, OPEN_ANIM_MS } from '../server/engine.js';
import { normalizeTemplate } from '../server/templates.js';
import { remoteDecision } from '../client/src/lib/remoteLogic.js';
import { audioPositionMs } from '../client/src/lib/audioPosition.js';
import { blankClue } from '../client/src/lib/templates.js';

const raw = JSON.parse(readFileSync(new URL('../seed/games/sample-show.json', import.meta.url), 'utf8'));

function setup({ auto = true } = {}) {
  let time = 1_000_000;
  const show = normalizeTemplate(raw);
  show.settings.autoOpenBuzzers = auto;
  show.rounds[0].categories[0].clues[0].audio = '/uploads/clip-1.mp3';
  const engine = createEngine({ now: () => time });
  engine.loadShow(show);
  const id = engine.join({ name: 'Ada', roomCode: engine.state.roomCode }).playerId;
  const act = (type, payload) => {
    const r = engine.host(type, payload);
    assert.ok(r.ok, `${type}: ${r.error}`);
    return r;
  };
  act('round.goto', { index: 0 });
  const clue = show.rounds[0].categories[0].clues[0];
  return { engine, id, act, clue, wait: (ms) => (time += ms), score: () => engine.state.players[0].score };
}
const screenQ = (engine) => engine.screenView().round.question;

test('audio field: blank by default, kept when valid, dropped when it is not an upload path', () => {
  assert.equal(blankClue().audio, '');
  const show = normalizeTemplate(raw);
  assert.equal(show.rounds[0].categories[0].clues[0].audio, '');
  const c = structuredClone(raw);
  c.rounds[0].categories[0].clues[0].audio = '/uploads/abc-123.mp3';
  c.rounds[0].categories[0].clues[1].audio = 'https://evil.example/x.mp3';
  c.rounds[0].categories[0].clues[2].audio = '/uploads/../secret.mp3';
  const n = normalizeTemplate(c).rounds[0].categories[0].clues;
  assert.equal(n[0].audio, '/uploads/abc-123.mp3');
  assert.equal(n[1].audio, '');
  assert.equal(n[2].audio, '');
});

test('an audio tile opens silent with the buzzers closed, even when buzzers normally open automatically', () => {
  const { engine, act, clue } = setup();
  act('board.open', { clueId: clue.id });
  assert.equal(engine.state.question.audio.status, 'ready');
  assert.equal(engine.state.buzz.open, false);
  assert.equal(screenQ(engine).audio.status, 'ready');
  assert.equal(screenQ(engine).audio.src, '/uploads/clip-1.mp3');
  // phones are told about the clip but never get the file
  const phone = engine.playBase().round.question;
  assert.equal(phone.audio.status, 'ready');
  assert.equal(phone.audio.src, undefined);
});

test('play opens the buzzers; the position advances; a buzz pauses the clip; right (correct) awards the points', () => {
  const { engine, id, act, clue, wait, score } = setup();
  act('board.open', { clueId: clue.id });
  wait(OPEN_ANIM_MS + 1000);
  assert.equal(engine.buzz(id).result, 'closed'); // nobody can buzz before it plays
  act('audio.play');
  assert.equal(engine.state.buzz.open, true);
  wait(2500);
  assert.equal(screenQ(engine).audio.status, 'playing');
  assert.equal(screenQ(engine).audio.positionMs, 2500);
  assert.equal(engine.buzz(id).result, 'won');
  const q = screenQ(engine);
  assert.equal(q.audio.status, 'paused');
  assert.equal(q.audio.positionMs, 2500);
  wait(10_000);
  assert.equal(screenQ(engine).audio.positionMs, 2500, 'frozen while paused');
  assert.equal(engine.state.buzz.open, false, 'no more buzzing once someone is in');
  act('audio.stop'); // harmless while paused
  const d = remoteDecision('next', { hasQuestion: true, winnerId: id, hasItem: true, resolved: false, revealed: false, isBoard: true, audioStatus: 'paused' });
  assert.deepEqual(d.steps[0], ['judge', { verdict: 'correct', playerId: id }]);
  act('judge', d.steps[0][1]);
  assert.ok(score() > 0);
  assert.equal(engine.state.question.audio.status, 'stopped');
  assert.equal(engine.state.question.answerRevealed, true);
});

test('a wrong answer reopens the buzzers and the clip carries on from where the buzz paused it', () => {
  const { engine, id, act, clue, wait } = setup();
  act('board.open', { clueId: clue.id });
  wait(OPEN_ANIM_MS + 500);
  act('audio.play');
  wait(4000);
  engine.buzz(id);
  act('judge', { verdict: 'wrong', playerId: id });
  act('buzz.reopen');
  const q = screenQ(engine);
  assert.equal(q.audio.status, 'playing');
  assert.equal(q.audio.positionMs, 4000);
  wait(1000);
  assert.equal(screenQ(engine).audio.positionMs, 5000);
});

test('play is refused while somebody holds the buzz; replay restarts at 0:00; revealing the answer stops the clip', () => {
  const { engine, id, act, clue, wait } = setup();
  act('board.open', { clueId: clue.id });
  wait(OPEN_ANIM_MS + 500);
  act('audio.play');
  wait(3000);
  engine.buzz(id);
  assert.equal(engine.host('audio.play').ok, false);
  act('buzz.reopen');
  act('audio.replay');
  assert.equal(screenQ(engine).audio.positionMs, 0);
  wait(1200);
  assert.equal(screenQ(engine).audio.positionMs, 1200);
  act('answer.reveal');
  assert.equal(screenQ(engine).audio.status, 'stopped');
  assert.equal(engine.state.buzz.open, false);
});

test('audio actions need an audio tile; a normal tile is unchanged', () => {
  const { engine, act } = setup();
  const plain = engine.state.show.rounds[0].categories[0].clues[1];
  assert.equal(engine.host('audio.play').ok, false);
  act('board.open', { clueId: plain.id });
  assert.equal(engine.state.question.audio, undefined);
  assert.equal(engine.state.buzz.open, true);
  assert.equal(engine.host('audio.play').ok, false);
});

test('with automatic buzzers off, playing the clip leaves the buzzers to the host', () => {
  const { engine, act, clue, wait } = setup({ auto: false });
  act('board.open', { clueId: clue.id });
  wait(OPEN_ANIM_MS + 100);
  act('audio.play');
  assert.equal(engine.state.buzz.open, false);
});

test('remote: Right plays a ready clip, then holds to reveal once it is playing; Left replays', () => {
  const ctx = { hasQuestion: true, winnerId: null, hasItem: true, resolved: false, revealed: false, isBoard: true, audioStatus: 'ready' };
  assert.deepEqual(remoteDecision('next', ctx).steps, [['audio.play']]);
  assert.equal(remoteDecision('next', { ...ctx, audioStatus: 'playing' }).kind, 'hold');
  assert.deepEqual(remoteDecision('next', { ...ctx, audioStatus: 'stopped' }).steps, [['audio.play']]);
  assert.equal(remoteDecision('back', ctx).kind, 'say');
  assert.deepEqual(remoteDecision('back', { ...ctx, audioStatus: 'playing' }).steps, [['audio.replay']]);
  // answer shown: Right goes back to the board as before
  assert.deepEqual(remoteDecision('next', { ...ctx, audioStatus: 'stopped', revealed: true }).steps, [['board.close', { markUsed: true }]]);
  // a normal tile is unchanged
  assert.equal(remoteDecision('next', { ...ctx, audioStatus: null }).kind, 'hold');
});

test('browser position: counts on from receipt while playing, stands still otherwise', () => {
  assert.equal(audioPositionMs({ status: 'playing', positionMs: 2000 }, 100, 1100), 3000);
  assert.equal(audioPositionMs({ status: 'paused', positionMs: 2000 }, 100, 9100), 2000);
  assert.equal(audioPositionMs(undefined, 0, 5), 0);
});
