import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createEngine } from '../server/engine.js';
import { normalizeTemplate } from '../server/templates.js';
import { swapClues } from '../client/src/lib/templates.js';

const sample = normalizeTemplate(JSON.parse(readFileSync(new URL('../seed/games/sample-show.json', import.meta.url), 'utf8')));

function game() {
  const engine = createEngine({ now: () => 1_000_000 });
  engine.loadShow(sample);
  const join = (name) => engine.join({ name, roomCode: engine.state.roomCode });
  return { engine, join, get: (id) => engine.state.players.find((p) => p.id === id) };
}

test('player.mergeInto: the new phone plays as the existing player and the new account goes away', () => {
  const { engine, join, get } = game();
  const ada = join('Ada');
  const fresh = join('Ada2');
  engine.host('score.adjust', { playerId: ada.playerId, delta: 400 });
  const r = engine.host('player.mergeInto', { fromId: fresh.playerId, intoId: ada.playerId });
  assert.ok(r.ok, r.error);
  assert.equal(engine.state.players.length, 1);
  assert.equal(get(ada.playerId).score, 400, 'score kept');
  assert.equal(engine.findByToken(fresh.token).id, ada.playerId, 'new phone token resolves to the target');
  assert.equal(engine.findByToken(ada.token).id, ada.playerId, 'old token still works');
  assert.equal(get(fresh.playerId), undefined);
});

test('player.mergeInto keeps the finale tally and rejects bad requests', () => {
  const { engine, join } = game();
  const a = join('Ada');
  const b = join('Bo');
  engine.state.finale[a.playerId] = 120;
  assert.equal(engine.host('player.mergeInto', { fromId: a.playerId, intoId: a.playerId }).ok, false);
  assert.equal(engine.host('player.mergeInto', { fromId: 'nope', intoId: a.playerId }).ok, false);
  assert.ok(engine.host('player.mergeInto', { fromId: b.playerId, intoId: a.playerId }).ok);
  assert.equal(engine.state.finale[a.playerId], 120);
  assert.equal(engine.findByToken(''), undefined);
});

test('swapClues swaps whole tiles across rows and columns and refuses bad cells', () => {
  const round = {
    categories: [
      { clues: [{ id: 'a', question: 'qa', answer: '1' }, { id: 'b', question: 'qb', answer: '2' }] },
      { clues: [{ id: 'c', question: 'qc', answer: '3' }, { id: 'd', question: 'qd', answer: '4' }] },
    ],
  };
  assert.ok(swapClues(round, { c: 0, row: 0 }, { c: 1, row: 1 }));
  assert.equal(round.categories[0].clues[0].id, 'd');
  assert.equal(round.categories[1].clues[1].question, 'qa');
  assert.ok(swapClues(round, { c: 0, row: 0 }, { c: 0, row: 1 }));
  assert.equal(round.categories[0].clues[1].id, 'd');
  assert.equal(swapClues(round, { c: 0, row: 0 }, { c: 0, row: 0 }), false);
  assert.equal(swapClues(round, { c: 0, row: 0 }, { c: 5, row: 0 }), false);
});

test('merge keeps an inactive host-only record and it can be cleared', () => {
  const { engine, join } = game();
  const ada = join('Ada');
  const fresh = join('Ada2');
  assert.ok(engine.host('player.mergeInto', { fromId: fresh.playerId, intoId: ada.playerId }).ok);
  assert.equal(engine.state.players.length, 1, 'gone from the scoreboard');
  assert.equal(engine.screenView().players.length, 1, 'gone from the big screen');
  const rec = engine.hostView().merged;
  assert.equal(rec.length, 1);
  assert.equal(rec[0].name, 'Ada2');
  assert.equal(rec[0].intoName, 'Ada');
  assert.ok(!JSON.stringify(engine.screenView()).includes('Ada2'), 'never sent to the screen');
  assert.ok(engine.host('player.forgetMerged', { id: fresh.playerId }).ok);
  assert.equal(engine.hostView().merged.length, 0);
});
