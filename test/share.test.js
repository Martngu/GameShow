import { test } from 'node:test';
import assert from 'node:assert/strict';
import { JOIN_HOST, inviteText, joinLink, joinNames, resultsText, summaryLink } from '../client/src/lib/share.js';

test('the invite points to meowney.maevede.cc and includes the 4-digit room code', () => {
  assert.equal(JOIN_HOST, 'meowney.maevede.cc');
  const text = inviteText({ code: '0427' });
  assert.match(text, /meowney\.maevede\.cc\/play/);
  assert.match(text, /\b0427\b/);
  assert.match(text, /Meowney Money/);
  assert.doesNotMatch(text, /mogul|meowtin|wi-?fi|hotspot|192\.168|localhost/i);
  assert.equal(joinLink('0427'), 'https://meowney.maevede.cc/play?room=0427');
});

test('a different domain (PUBLIC_URL / JOIN_HOST) is honoured, with or without https://', () => {
  assert.match(inviteText({ code: '1234', host: 'https://games.example.org/' }), /games\.example\.org\/play and enter the room code 1234/);
  assert.equal(joinLink('1234', 'games.example.org'), 'https://games.example.org/play?room=1234');
});

test('a code that is not exactly four digits is never printed as if it were one', () => {
  for (const bad of ['', '12', '12345', 'abcd', undefined, null]) {
    const text = inviteText({ code: bad });
    assert.match(text, /room code from the big screen/);
    assert.doesNotMatch(joinLink(bad), /room=/);
  }
  assert.match(inviteText({ code: ' 12-34 ' }), /1234/, 'stray characters are dropped');
});

test('names are joined naturally', () => {
  assert.equal(joinNames(['Ada']), 'Ada');
  assert.equal(joinNames(['Ada', 'Bo']), 'Ada and Bo');
  assert.equal(joinNames(['Ada', 'Bo', 'Cy']), 'Ada, Bo and Cy');
  assert.equal(joinNames([]), '');
});

test('results text names the winner, a tie, or no winner, and adds the share link', () => {
  const win = resultsText({ showName: 'Cat Night', link: 'https://x.test/summary/abc', standings: [
    { name: 'Ada', score: 1200, rank: 1 }, { name: 'Bo', score: 800, rank: 2 }, { name: 'Cy', score: 800, rank: 2 },
  ] });
  assert.match(win, /^Ada won Meowney Money: Cat Night with 1,200 points!/);
  assert.match(win, /1\. Ada 1,200\n2\. Bo 800\n2\. Cy 800/);
  assert.match(win, /See every point: https:\/\/x\.test\/summary\/abc$/);
  const tie = resultsText({ standings: [{ name: 'Ada', score: 500, rank: 1 }, { name: 'Bo', score: 500, rank: 1 }] });
  assert.match(tie, /^It's a tie in Meowney Money! Ada and Bo each finished with 500 points\./);
  assert.doesNotMatch(tie, /See every point/, 'no link, no link line');
  assert.match(resultsText({ standings: [{ name: 'Ada', score: 0, rank: 1 }] }), /no winner this time/);
  assert.match(resultsText({ standings: [] }), /no winner this time/);
});

test('summary links join the origin and token cleanly', () => {
  assert.equal(summaryLink('abc123', 'https://meowney.maevede.cc/'), 'https://meowney.maevede.cc/summary/abc123');
});
