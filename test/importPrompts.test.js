import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  parsePromptText, parseDelimited, detectDelimiter, defaultPoints, toEditorPrompts, promptsToCsv, EXAMPLE_CSV, LIMITS,
} from '../client/src/lib/importPrompts.js';
import { normalizeTemplate } from '../server/templates.js';

const packFile = new URL('../public/data/gameshowguy-6-answers.json', import.meta.url);
const pack = JSON.parse(readFileSync(packFile, 'utf8'));

test('the bundled starter pack is labeled, read-only data with six answers per prompt', () => {
  assert.equal(pack.pack.id, 'gameshowguy-6-answers');
  assert.match(pack.pack.label, /starter pack/i);
  assert.equal(pack.pack.readOnly, true);
  assert.match(pack.pack.notice, /starter pack/i);
  assert.ok(pack.prompts.length >= 20);
  const ids = new Set();
  for (const p of pack.prompts) {
    assert.ok(p.prompt.length > 5 && p.prompt.length <= LIMITS.prompt);
    assert.equal(p.answers.length, 6, p.prompt);
    assert.ok(!ids.has(p.id), `duplicate id ${p.id}`);
    ids.add(p.id);
    let sum = 0;
    for (const a of p.answers) {
      assert.ok(a.text && a.text.length <= LIMITS.answerText);
      assert.ok(Number.isInteger(a.points) && a.points >= 0 && a.points <= LIMITS.points);
      sum += a.points;
    }
    assert.ok(sum <= 100, `${p.prompt} adds up to ${sum}`);
  }
});

test('the starter pack file imports as-is (it is the { prompts } shape) without being changed', () => {
  const before = readFileSync(packFile, 'utf8');
  const result = parsePromptText(before);
  assert.equal(result.format, 'json');
  assert.equal(result.prompts.length, pack.prompts.length);
  assert.deepEqual(result.warnings, []);
  assert.equal(result.prompts[0].answers[0].points, pack.prompts[0].answers[0].points);
  assert.equal(readFileSync(packFile, 'utf8'), before, 'parsing never touches the pack');
});

test('wide CSV with a header, quoted commas and blank trailing answers', () => {
  const r = parsePromptText(EXAMPLE_CSV);
  assert.equal(r.format, 'comma');
  assert.equal(r.layout, 'wide');
  assert.equal(r.prompts.length, 2);
  assert.deepEqual(r.prompts[0].answers, [
    { text: 'Apple', points: 45 }, { text: 'Strawberry', points: 30 }, { text: 'Cherry', points: 25 },
  ]);
  assert.equal(r.prompts[1].answers.length, 2, 'blank answer cells are dropped');
  const q = parsePromptText('Question,Answer 1,Points 1\n"Name a thing, any thing",""Quoted"",5'.replace('""Quoted""', '"Say ""hi"""'));
  assert.equal(q.prompts[0].prompt, 'Name a thing, any thing');
  assert.equal(q.prompts[0].answers[0].text, 'Say "hi"');
});

test('a spreadsheet paste (tab) and Excel with semicolons work without a header', () => {
  const tsv = 'Name a color\tRed\t50\tBlue\t30\tGreen\t20\nName a day\tMonday\t60\tFriday\t40';
  const t = parsePromptText(tsv);
  assert.equal(t.format, 'tab');
  assert.equal(t.prompts.length, 2);
  assert.deepEqual(t.prompts[1].answers.map((a) => a.points), [60, 40]);
  const s = parsePromptText('Question;Answer 1;Points 1;Answer 2;Points 2\nName a tool;Hammer;70;Saw;30');
  assert.equal(s.format, 'semicolon');
  assert.deepEqual(s.prompts[0].answers, [{ text: 'Hammer', points: 70 }, { text: 'Saw', points: 30 }]);
  assert.equal(detectDelimiter('a,"b;c;d",e'), ',', 'delimiters inside quotes are ignored');
});

test('answers-only rows get survey-style points; one-answer-per-row files are grouped', () => {
  const a = parsePromptText('Name a fruit,Apple,Pear,Plum');
  assert.equal(a.layout, 'answers');
  assert.deepEqual(a.prompts[0].answers.map((x) => x.points), defaultPoints(3));
  assert.deepEqual(defaultPoints(6), [40, 25, 15, 10, 6, 4]);
  const long = parsePromptText('Question,Answer,Points\nName a fruit,Apple,60\n,Pear,40\nName a color,Red,100');
  assert.equal(long.layout, 'long');
  assert.deepEqual(long.prompts.map((p) => [p.prompt, p.answers.length]), [['Name a fruit', 2], ['Name a color', 1]]);
  const headerless = parsePromptText('Name a fruit,Apple,60\n,Pear,40\nName a color,Red,100');
  assert.equal(headerless.layout, 'long');
  assert.equal(headerless.prompts.length, 2);
});

test('JSON: lists, { prompts }, whole shows, string answers, pairs and maps', () => {
  const list = parsePromptText('[{"question":"Q1","answers":["A","B"]},{"prompt":"Q2","answers":[["X",70],["Y",30]]},{"prompt":"Q3","answers":{"M":55,"N":45}}]');
  assert.equal(list.prompts.length, 3);
  assert.deepEqual(list.prompts[0].answers.map((a) => a.points), defaultPoints(2));
  assert.deepEqual(list.prompts[1].answers, [{ text: 'X', points: 70 }, { text: 'Y', points: 30 }]);
  assert.deepEqual(list.prompts[2].answers, [{ text: 'M', points: 55 }, { text: 'N', points: 45 }]);
  const show = parsePromptText(JSON.stringify({ rounds: [{ type: 'board' }, { type: 'fastmoney', prompts: [{ prompt: 'F', answers: [{ text: 'a', points: 9 }] }] }] }));
  assert.deepEqual(show.prompts.map((p) => p.prompt), ['F']);
});

test('limits are enforced with warnings, and bad input never throws', () => {
  const many = parsePromptText(JSON.stringify([{ prompt: 'Big', answers: Array.from({ length: 14 }, (_, i) => ({ text: `a${i}`, points: 500 })) }]));
  assert.equal(many.prompts[0].answers.length, LIMITS.answers);
  assert.ok(many.prompts[0].answers.every((a) => a.points === LIMITS.points));
  assert.ok(many.warnings.length >= 2);
  const long = parsePromptText(JSON.stringify([{ prompt: 'x'.repeat(500), answers: ['y'.repeat(200)] }]));
  assert.equal(long.prompts[0].prompt.length, LIMITS.prompt);
  assert.equal(long.prompts[0].answers[0].text.length, LIMITS.answerText);
  for (const bad of ['', '   ', '{not json', '[1,2,3]', '\n\n', 'just words', 'Question,Answer 1\n']) {
    const r = parsePromptText(bad);
    assert.deepEqual(r.prompts, [], JSON.stringify(bad));
    if (bad.trim()) assert.ok(r.warnings.length, `explains why: ${JSON.stringify(bad)}`);
  }
});

test('a byte-order mark, Windows line breaks and line breaks inside quotes are handled', () => {
  const r = parsePromptText('\uFEFFQuestion,Answer 1,Points 1\r\n"Line one\nline two",Yes,10\r\n');
  assert.equal(r.prompts.length, 1);
  assert.equal(r.prompts[0].prompt, 'Line one line two');
  assert.equal(parseDelimited('a,b\r\nc,d\r\n', ',').length, 2);
});

test('imported prompts pass the server normaliser unchanged and export back to CSV', () => {
  const { prompts } = parsePromptText(EXAMPLE_CSV);
  const editor = toEditorPrompts(prompts, (() => { let n = 0; return () => `f_${++n}`; })());
  const server = normalizeTemplate({ rounds: [{ type: 'fastmoney', prompts: editor }] });
  assert.deepEqual(
    server.rounds[0].prompts.map(({ prompt, answers }) => ({ prompt, answers })),
    prompts.map(({ prompt, answers }) => ({ prompt, answers })),
    'client limits match the server limits',
  );
  const again = parsePromptText(promptsToCsv(prompts));
  assert.deepEqual(again.prompts, prompts.map((p) => ({ ...p, notes: '' })));
});
