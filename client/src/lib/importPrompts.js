// Turns pasted or uploaded text into Fast Money prompts. Pure functions, no React or DOM,
// so the rules can be unit tested. Nothing here talks to the server or touches saved files.
//
// Accepted input
//   JSON   a list of prompts, { "prompts": [...] } (the starter pack and show round shape),
//          or a whole show (every Fast Money round is read). Answers may be strings,
//          [text, points] pairs, or { text, points } objects.
//   CSV / TSV / semicolon (Excel in many European regions saves with ";"), in any of these layouts:
//     wide     Question, Answer 1, Points 1, Answer 2, Points 2, ...      (header optional)
//     answers  Question, Answer 1, Answer 2, ...                          (points are filled in)
//     long     Question, Answer, Points   one row per answer; blank question = same prompt

export const LIMITS = { prompt: 300, notes: 600, answerText: 80, answers: 12, points: 100 };

export const EXAMPLE_CSV = `Question,Answer 1,Points 1,Answer 2,Points 2,Answer 3,Points 3
Name a fruit that is red.,Apple,45,Strawberry,30,Cherry,25
Name a pet that purrs.,Cat,80,Kitten,20,,`;

/** Survey-style points for answers that arrive without any: 40, 25, 15, 10, 6, 4 ... */
export function defaultPoints(count) {
  return Array.from({ length: count }, (_, i) => Math.max(1, Math.round(40 * 0.62 ** i)));
}

const isNumeric = (value) => /^\s*[-+]?\d+(?:[.,]\d+)?\s*%?\s*$/.test(String(value ?? ''));
const toPoints = (value) => Math.round(Number(String(value).replace('%', '').replace(',', '.')));
const clean = (value, max) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

/** Splits CSV-style text into rows. Handles quotes, doubled quotes and line breaks inside quotes. */
export function parseDelimited(text, delimiter) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const input = String(text ?? '').replace(/^\uFEFF/, '');
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (quoted) {
      if (ch === '"' && input[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell === '') quoted = true;
    else if (ch === delimiter) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && input[i + 1] === '\n') i++;
      row.push(cell);
      cell = '';
      rows.push(row);
      row = [];
    } else cell += ch;
  }
  row.push(cell);
  rows.push(row);
  return rows.filter((r) => r.some((c) => c.trim() !== ''));
}

/** Picks tab, semicolon or comma by counting them (outside quotes) on the first line. */
export function detectDelimiter(text) {
  const line = String(text ?? '').replace(/^\uFEFF/, '').split(/\r?\n/).find((l) => l.trim()) ?? '';
  const counts = { '\t': 0, ';': 0, ',': 0 };
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && ch in counts) counts[ch]++;
  }
  // Tab wins ties (a pasted spreadsheet), then semicolon, then comma.
  return ['\t', ';', ','].reduce((best, d) => (counts[d] > counts[best] ? d : best), '\t');
}

/** Normalises one prompt. Returns null if there is nothing usable. */
function finish(raw, warn, label) {
  const prompt = clean(raw.prompt, LIMITS.prompt);
  if (!prompt) {
    warn(`${label}: skipped, no question text.`);
    return null;
  }
  let answers = (raw.answers ?? []).map((a) => ({ text: clean(a.text, LIMITS.answerText), points: a.points }));
  answers = answers.filter((a) => a.text);
  if (!answers.length) {
    warn(`"${prompt.slice(0, 40)}": skipped, no answers.`);
    return null;
  }
  if (answers.length > LIMITS.answers) {
    warn(`"${prompt.slice(0, 40)}": only the first ${LIMITS.answers} answers were kept.`);
    answers = answers.slice(0, LIMITS.answers);
  }
  const fill = defaultPoints(answers.length);
  let clamped = false;
  answers = answers.map((a, i) => {
    if (!Number.isFinite(a.points)) return { text: a.text, points: fill[i] };
    const points = Math.min(LIMITS.points, Math.max(0, Math.round(a.points)));
    if (points !== a.points) clamped = true;
    return { text: a.text, points };
  });
  if (clamped) warn(`"${prompt.slice(0, 40)}": points were kept between 0 and ${LIMITS.points}.`);
  return { prompt, notes: clean(raw.notes, LIMITS.notes), answers };
}

// ---------- JSON ----------
function answerFromJson(entry) {
  if (typeof entry === 'string' || typeof entry === 'number') return { text: String(entry), points: NaN };
  if (Array.isArray(entry)) return { text: entry[0], points: isNumeric(entry[1]) ? toPoints(entry[1]) : NaN };
  if (entry && typeof entry === 'object') {
    const text = entry.text ?? entry.answer ?? entry.name ?? entry.label ?? '';
    const points = entry.points ?? entry.score ?? entry.count ?? entry.value ?? entry.pts;
    return { text, points: isNumeric(points) ? toPoints(points) : NaN };
  }
  return { text: '', points: NaN };
}

function promptFromJson(item) {
  if (Array.isArray(item)) return fromRow(item);
  if (!item || typeof item !== 'object') return { prompt: '', answers: [] };
  let list = item.answers ?? item.survey ?? item.options ?? [];
  // { "Apple": 45, "Cherry": 25 }
  if (list && !Array.isArray(list) && typeof list === 'object') list = Object.entries(list).map(([text, points]) => ({ text, points }));
  return {
    prompt: item.prompt ?? item.question ?? item.text ?? item.title ?? '',
    notes: item.notes ?? item.note ?? '',
    answers: (Array.isArray(list) ? list : []).map(answerFromJson),
  };
}

function listFromJson(data) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== 'object') return [];
  if (Array.isArray(data.prompts)) return data.prompts;
  if (Array.isArray(data.questions)) return data.questions;
  // A whole show or a single round: take every Fast Money round.
  const rounds = Array.isArray(data.rounds) ? data.rounds : [data];
  return rounds.filter((r) => r?.type === 'fastmoney').flatMap((r) => r.prompts ?? []);
}

// ---------- rows (CSV / TSV) ----------
/** [question, answer, points, answer, points ...] or [question, answer, answer ...] */
function fromRow(cells) {
  const q = String(cells[0] ?? '');
  const rest = cells.slice(1).map((c) => String(c ?? '').trim());
  const pairs = rest.length >= 2 && !isNumeric(rest[0]) && rest.filter((_, i) => i % 2 === 1).every((c) => c === '' || isNumeric(c));
  if (pairs) {
    const answers = [];
    for (let i = 0; i < rest.length; i += 2) answers.push({ text: rest[i], points: rest[i + 1] === undefined || rest[i + 1] === '' ? NaN : toPoints(rest[i + 1]) });
    return { prompt: q, answers };
  }
  return { prompt: q, answers: rest.map((text) => ({ text, points: NaN })) };
}

const QUESTION_HEADER = /^(question|prompt|survey|clue)s?$/i;
const NOTES_HEADER = /^notes?$/i;
const ANSWER_HEADER = /^(?:answer|ans|response)s?\s*#?\s*(\d+)?$/i;
const POINTS_HEADER = /^(?:points?|pts|score|count|votes?|%)\s*#?\s*(\d+)?$/i;

function fromHeaderRows(rows, warn) {
  const head = rows[0].map((c) => c.trim());
  const q = head.findIndex((c) => QUESTION_HEADER.test(c));
  const notes = head.findIndex((c) => NOTES_HEADER.test(c));
  const answerCols = [];
  const pointCols = [];
  head.forEach((c, i) => {
    const a = c.match(ANSWER_HEADER);
    if (a) answerCols.push({ i, n: a[1] ? Number(a[1]) : null });
    const p = c.match(POINTS_HEADER);
    if (p) pointCols.push({ i, n: p[1] ? Number(p[1]) : null });
  });
  if (q < 0 || !answerCols.length) return null;

  const body = rows.slice(1);
  // One answer column: one row per answer, grouped by question.
  if (answerCols.length === 1) {
    const out = [];
    for (const r of body) {
      const question = String(r[q] ?? '').trim();
      const answer = { text: r[answerCols[0].i] ?? '', points: pointCols[0] && isNumeric(r[pointCols[0].i]) ? toPoints(r[pointCols[0].i]) : NaN };
      if (question && (!out.length || out.at(-1).prompt !== question)) out.push({ prompt: question, notes: notes >= 0 ? r[notes] : '', answers: [answer] });
      else if (out.length) out.at(-1).answers.push(answer);
      else warn('A row with an answer but no question was skipped.');
    }
    return { layout: 'long', list: out };
  }
  // Several answer columns: pair each with the points column that has the same number, else by order.
  const list = body.map((r) => ({
    prompt: r[q],
    notes: notes >= 0 ? r[notes] : '',
    answers: answerCols.map((a, k) => {
      const match = pointCols.find((p) => p.n !== null && p.n === a.n) ?? pointCols[k];
      const raw = match ? r[match.i] : undefined;
      return { text: r[a.i] ?? '', points: isNumeric(raw) ? toPoints(raw) : NaN };
    }),
  }));
  return { layout: 'wide', list };
}

function fromPlainRows(rows) {
  const longShape = rows.every((r) => r.length <= 3 && (r.length < 3 || r[2].trim() === '' || isNumeric(r[2])) && r.length >= 2);
  const questions = rows.map((r) => r[0].trim());
  const repeats = questions.some((x, i) => x === '' || (x && questions.indexOf(x) !== i));
  if (longShape && repeats && !isNumeric(rows[0][1])) {
    const out = [];
    for (const r of rows) {
      const question = r[0].trim();
      const answer = { text: r[1], points: r[2] !== undefined && isNumeric(r[2]) ? toPoints(r[2]) : NaN };
      if (question && out.at(-1)?.prompt !== question) out.push({ prompt: question, answers: [answer] });
      else if (out.length) out.at(-1).answers.push(answer);
    }
    return { layout: 'long', list: out };
  }
  const list = rows.map(fromRow);
  const layout = list.some((p) => p.answers.some((a) => Number.isFinite(a.points))) ? 'wide' : 'answers';
  return { layout, list };
}

/**
 * Reads pasted or uploaded text.
 * Returns { format, layout, prompts: [{ prompt, notes, answers: [{ text, points }] }], warnings }.
 * It never throws: problems come back as warnings and an empty list.
 */
export function parsePromptText(text) {
  const warnings = [];
  const warn = (message) => warnings.push(message);
  const input = String(text ?? '').replace(/^\uFEFF/, '').trim();
  if (!input) return { format: 'empty', layout: 'none', prompts: [], warnings };

  let format;
  let layout;
  let list = [];
  if (/^[[{]/.test(input)) {
    format = 'json';
    layout = 'json';
    try {
      list = listFromJson(JSON.parse(input)).map(promptFromJson);
    } catch (error) {
      warn(`That looks like JSON but could not be read: ${error.message}`);
    }
  } else {
    const delimiter = detectDelimiter(input);
    format = { '\t': 'tab', ';': 'semicolon', ',': 'comma' }[delimiter];
    const rows = parseDelimited(input, delimiter);
    const headed = QUESTION_HEADER.test(String(rows[0]?.[0] ?? '').trim()) ? fromHeaderRows(rows, warn) : null;
    if (QUESTION_HEADER.test(String(rows[0]?.[0] ?? '').trim()) && !headed) warn('The first row looks like a header but has no answer columns, so it was read as data.');
    const parsed = headed ?? fromPlainRows(rows);
    layout = parsed.layout;
    list = parsed.list;
  }

  const prompts = [];
  list.forEach((raw, i) => {
    const done = finish(raw, warn, `Row ${i + 1}`);
    if (done) prompts.push(done);
  });
  if (!prompts.length && !warnings.length) warn('No prompts were found. Check that each row starts with the question.');
  return { format, layout, prompts, warnings };
}

/** Gives parsed prompts the shape the show editor stores (new ids, empty notes filled). */
export function toEditorPrompts(prompts, makeId) {
  return prompts.map((p) => ({
    id: makeId(),
    prompt: p.prompt,
    notes: p.notes ?? '',
    answers: p.answers.map((a) => ({ text: a.text, points: a.points })),
  }));
}

/** CSV in the wide layout, so a custom set can be opened in a spreadsheet and pasted back. */
export function promptsToCsv(prompts) {
  const cell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const width = Math.max(1, ...prompts.map((p) => p.answers.length));
  const head = ['Question', ...Array.from({ length: width }, (_, i) => [`Answer ${i + 1}`, `Points ${i + 1}`]).flat()];
  const rows = prompts.map((p) => [p.prompt, ...Array.from({ length: width }, (_, i) => [p.answers[i]?.text ?? '', p.answers[i]?.points ?? '']).flat()]);
  return [head, ...rows].map((r) => r.map(cell).join(',')).join('\n');
}
