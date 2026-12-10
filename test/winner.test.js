// The end-of-game flow: finish -> winners -> save scores -> share link -> public summary.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createEngine } from '../server/engine.js';
import { createHistoryStore } from '../server/history.js';
import { normalizeTemplate } from '../server/templates.js';
import { inviteText, resultsText, summaryLink } from '../client/src/lib/share.js';

const sample = normalizeTemplate(JSON.parse(readFileSync(new URL('../seed/games/sample-show.json', import.meta.url), 'utf8')));

function game(scores = { Ada: 0, Bo: 0, Cy: 0 }) {
  let time = 5_000_000;
  const engine = createEngine({ now: () => time });
  engine.loadShow(sample);
  const ids = {};
  for (const name of Object.keys(scores)) {
    ids[name] = engine.join({ name, roomCode: engine.state.roomCode }).playerId;
  }
  const act = (type, payload) => {
    const result = engine.host(type, payload);
    assert.ok(result.ok, `${type}: ${result.error}`);
    return result;
  };
  for (const [name, score] of Object.entries(scores)) if (score) act('score.adjust', { playerId: ids[name], delta: score });
  return { engine, ids, act, wait: (ms) => (time += ms) };
}
const views = (engine, playerId) => ({
  screen: engine.screenView(),
  host: engine.hostView(),
  play: engine.playView(engine.playBase(), playerId),
});

test('before the host finishes, nobody is a winner and the views say so', () => {
  const { engine, ids } = game({ Ada: 300, Bo: 100 });
  for (const v of Object.values(views(engine, ids.Ada))) {
    assert.equal(v.finished, null);
    assert.deepEqual(v.winners, []);
    assert.deepEqual(v.standings, []);
  }
});

test('finishing shows the top scorer to the screen, the host and every phone', () => {
  const { engine, ids, act } = game({ Ada: 300, Bo: 900, Cy: 100 });
  const result = act('game.finish');
  assert.deepEqual(result.fx, ['fanfare'], 'the fanfare plays');
  for (const v of Object.values(views(engine, ids.Cy))) {
    assert.ok(v.finished?.at > 0);
    assert.deepEqual(v.winners, [ids.Bo]);
    assert.deepEqual(v.standings.map((r) => [r.name, r.score, r.rank]), [['Bo', 900, 1], ['Ada', 300, 2], ['Cy', 100, 3]]);
  }
  // Only what the winner screen needs: nothing that identifies or authenticates a player.
  const row = engine.screenView().standings[0];
  assert.deepEqual(Object.keys(row).sort(), ['finale', 'id', 'name', 'rank', 'score']);
  assert.ok(!JSON.stringify(engine.screenView()).includes(engine.state.players[0].token));
});

test('ties share the win and share a rank (1, 1, 3)', () => {
  const { engine, ids, act } = game({ Ada: 500, Bo: 500, Cy: 100 });
  act('game.finish');
  const v = engine.screenView();
  assert.deepEqual(new Set(v.winners), new Set([ids.Ada, ids.Bo]));
  assert.deepEqual(v.standings.map((r) => r.rank), [1, 1, 3]);
});

test('a game where nobody scored has no winner, but still finishes', () => {
  for (const scores of [{ Ada: 0, Bo: 0 }, { Ada: -200, Bo: 0 }, { Ada: -50, Bo: -50 }]) {
    const { engine, act } = game(scores);
    act('game.finish');
    assert.ok(engine.screenView().finished);
    assert.deepEqual(engine.screenView().winners, [], JSON.stringify(scores));
  }
});

test('finishing an empty room is refused with a clear message', () => {
  const { engine } = game({});
  const result = engine.host('game.finish');
  assert.equal(result.ok, false);
  assert.match(result.error, /nobody has joined/i);
  assert.equal(engine.state.finished, null);
});

test('finishing stops the clock and closes the buzzers but keeps the round, question and scores', () => {
  const { engine, ids, act, wait } = game({ Ada: 100, Bo: 0 });
  act('round.goto', { index: 0 });
  const clue = engine.state.show.rounds[0].categories[0].clues[0].id;
  act('board.open', { clueId: clue });
  act('timer.start');
  act('buzz.open');
  wait(4000);
  const ledger = engine.state.ledger.length;
  act('game.finish');
  assert.equal(engine.state.timer.running, false);
  assert.equal(engine.state.timer.remainingMs, 30_000 - 4000, 'paused, not reset');
  assert.equal(engine.state.buzz.open, false);
  assert.equal(engine.buzz(ids.Bo).result, 'closed', 'no late buzzes on the winner screen');
  assert.equal(engine.state.roundIndex, 0);
  assert.equal(engine.state.question.clueId, clue);
  assert.equal(engine.state.ledger.length, ledger);
  act('game.resume');
  assert.equal(engine.screenView().finished, null);
  assert.equal(engine.state.question.clueId, clue, 'back to the game exactly where it was');
});

test('winners follow score corrections made after finishing, and leaving the screen clears them', () => {
  const { engine, ids, act } = game({ Ada: 400, Bo: 300 });
  act('game.finish');
  assert.deepEqual(engine.screenView().winners, [ids.Ada]);
  act('score.adjust', { playerId: ids.Bo, delta: 200 });
  assert.deepEqual(engine.screenView().winners, [ids.Bo], 'a fix on the winner screen is reflected at once');
  act('round.goto', { index: 0 });
  assert.equal(engine.screenView().finished, null, 'picking a round leaves the winner screen');
  act('game.finish');
  act('game.reset');
  assert.equal(engine.screenView().finished, null, 'a new game does too');
  assert.deepEqual(engine.screenView().standings, []);
});

test('a saved game records who won, once finished, and a mid-game save names nobody', () => {
  const { engine, ids, act } = game({ Ada: 200, Bo: 700 });
  const midGame = engine.summary();
  assert.deepEqual(midGame.winners, []);
  assert.equal(midGame.finishedAt, null);
  act('game.finish');
  const final = engine.summary();
  assert.deepEqual(final.winners, [{ name: 'Bo', score: 700 }]);
  assert.ok(final.finishedAt > 0);
  assert.deepEqual(final.players.map((p) => p.name), ['Bo', 'Ada']);
  assert.ok(ids.Ada);
});

const freshHistory = () => {
  const dir = path.join(mkdtempSync(path.join(tmpdir(), 'meowney-history-')), 'history');
  return { dir, history: createHistoryStore(dir) };
};

test('save scores -> share link: the public summary needs only the token and hides the owner', async () => {
  const { dir, history } = freshHistory();
  const { engine, act } = game({ Ada: 250, Bo: 900 });
  act('game.finish');
  const record = await history.save(engine.summary(), { ownerId: 'owner-host-0001' });
  assert.match(record.shareToken, /^[a-f0-9]{18}$/);
  assert.equal(readdirSync(dir).filter((f) => f.endsWith('.json')).length, 1);

  const shared = await history.byShareToken(record.shareToken);
  assert.deepEqual(shared.winners, [{ name: 'Bo', score: 900 }]);
  assert.equal(shared.players[0].name, 'Bo');
  assert.equal(shared.ownerId, undefined, 'the public view never says who saved it');
  assert.ok(Array.isArray(shared.ledger));

  assert.equal(await history.byShareToken('0'.repeat(18)), null, 'wrong token');
  for (const bad of ['', 'short', '../../etc/passwd', 'ZZZZZZZZZZZZZZZZZZ', undefined]) assert.equal(await history.byShareToken(bad), null, String(bad));

  // Only the host (or the admin) can list or open it by id.
  assert.equal((await history.list({ ownerId: 'owner-host-0001' })).length, 1);
  assert.equal((await history.list({ ownerId: 'someone-else-01' })).length, 0);
  assert.equal(await history.get(record.id, { ownerId: 'someone-else-01' }), null);
  assert.equal((await history.get(record.id, { admin: true })).id, record.id);
});

test('saving again adds a new record and never overwrites the earlier one', async () => {
  const { dir, history } = freshHistory();
  const { engine, ids, act } = game({ Ada: 250, Bo: 900 });
  act('game.finish');
  const first = await history.save(engine.summary(), { ownerId: 'owner-host-0001' });
  const firstBytes = readFileSync(path.join(dir, `${first.id}.json`), 'utf8');
  act('score.adjust', { playerId: ids.Ada, delta: 1000 }); // host corrects a score and saves again
  const second = await history.save(engine.summary(), { ownerId: 'owner-host-0001' });
  assert.notEqual(second.id, first.id);
  assert.notEqual(second.shareToken, first.shareToken);
  assert.equal(readFileSync(path.join(dir, `${first.id}.json`), 'utf8'), firstBytes, 'the first save is byte-for-byte unchanged');
  assert.deepEqual((await history.byShareToken(first.shareToken)).winners, [{ name: 'Bo', score: 900 }]);
  assert.deepEqual((await history.byShareToken(second.shareToken)).winners, [{ name: 'Ada', score: 1250 }]);
  assert.deepEqual(readdirSync(dir).filter((f) => f.endsWith('.tmp')), [], 'no half-written files');
  await history.remove(second.id, { ownerId: 'owner-host-0001' });
  assert.ok(await history.byShareToken(first.shareToken), 'deleting one game leaves the other');
});

test('old saved games without winners still open, and the invite and results messages come out right', async () => {
  const { history } = freshHistory();
  const old = await history.save({ roomCode: '1111', showName: 'Old show', boards: [], players: [{ rank: 1, name: 'Ada', score: 5 }], ledger: [] }, { ownerId: 'o-0000001' });
  const shared = await history.byShareToken(old.shareToken);
  assert.equal(shared.winners, undefined, 'older records are left as they were');
  assert.equal(shared.players[0].name, 'Ada');

  const { engine, act } = game({ Ada: 250, Bo: 900 });
  act('game.finish');
  const rec = await history.save(engine.summary(), { ownerId: 'o-0000001' });
  const text = resultsText({ showName: engine.summary().showName, standings: engine.screenView().standings, link: summaryLink(rec.shareToken, 'https://meowney.maevede.cc') });
  assert.match(text, /^Bo won Meowney Money: .* with 900 points!/);
  assert.ok(text.endsWith(`https://meowney.maevede.cc/summary/${rec.shareToken}`));
  assert.match(inviteText({ code: engine.state.roomCode }), new RegExp(`meowney\\.maevede\\.cc/play.*${engine.state.roomCode}`));
});
