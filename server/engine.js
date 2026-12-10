// Authoritative game state. No I/O in here: the server feeds it actions and
// broadcasts the role-specific views it produces. Secrets (answers, notes,
// hidden questions) are removed here, so they never reach a guest's browser.
import { randomBytes, randomInt } from 'node:crypto';

/**
 * Special tiles (a clue's `card`). Older shows only know `doubleScore: true`, which still means the 2x card.
 * `risk` is shown to people as "High Roller" (the contestant wagers points on this tile).
 */
export const CARDS = ['none', 'double', 'steal', 'risk'];
export const CARD_NAMES = { double: '2x Points', steal: 'Steal', risk: 'High Roller' };
export const cardOf = (clue) => (CARDS.includes(clue?.card) && clue.card !== 'none' ? clue.card : clue?.doubleScore === true ? 'double' : 'none');
const MAX_PLAYERS = 24;
const MAX_SIGNATURE_CHARS = 400_000;
// How long a tile's open/appear animation takes on the big screen. The
// "disappear on buzz" timer starts when it ends.
export const OPEN_ANIM_MS = 900;
/** A double-score tile shows a full-screen banner for this long before the question appears. */
export const DOUBLE_INTRO_MS = 2600;
const MAX_DRAWING_CHARS = 150_000;
const TEST_CUES = ['buzz', 'wrong', 'correct', 'reveal', 'survey', 'timeup', 'fanfare', 'open', 'round', 'join', 'booster', 'steal'];

const id = (prefix) => `${prefix}_${randomBytes(6).toString('hex')}`;
const monotonic = () => performance.timeOrigin + performance.now();

/** Four digits only, e.g. "2727". The room manager makes sure active rooms never share one. */
export function makeRoomCode() {
  return String(randomInt(0, 10_000)).padStart(4, '0');
}

/**
 * The Fast Meowney Finale (round type `fastmoney`) is always the last round. A stable partition:
 * every other round keeps its place and the finale(s) keep their relative order. Pure, never
 * touches a saved file; callers use the result in memory (loading a show, saving a new copy).
 */
export function finaleLast(rounds) {
  const list = Array.isArray(rounds) ? rounds : [];
  return [...list.filter((r) => r?.type !== 'fastmoney'), ...list.filter((r) => r?.type === 'fastmoney')];
}

const isPng = (url) => /\.png$/i.test(url ?? '');

class GameError extends Error {}
const fail = (message) => {
  throw new GameError(message);
};

const int = (value, label = 'Amount') => {
  const n = Math.round(Number(value));
  if (value === '' || value === null || !Number.isFinite(n) || Math.abs(n) > 10_000_000) {
    fail(`${label} must be a number.`);
  }
  return n;
};

const emptyBuzz = () => ({ open: false, winnerId: null, winnerAt: 0, order: [], lockedOut: [] });
const idleTimer = (durationMs = 30_000) => ({
  durationMs,
  remainingMs: durationMs,
  endsAt: 0,
  running: false,
  expired: false,
  visible: false,
});

export function initialState(roomCode = makeRoomCode()) {
  return {
    roomCode,
    show: null,
    showsUsed: [],
    testCard: false,
    showQr: false,
    finished: null,
    wager: {},
    roundIndex: -1,
    players: [],
    ledger: [],
    used: {},
    resolved: {},
    question: null,
    silhouettes: {},
    fast: {},
    // Finale points are a separate tally per player (playerId -> points). They never touch p.score.
    finale: {},
    finaleLedger: [],
    // Accounts merged into another player: inactive, host-only record (never on the big screen or scoreboard).
    merged: [],
    hidden: false,
    buzz: emptyBuzz(),
    timer: idleTimer(),
  };
}

export function createEngine({ state: saved, now = monotonic, roomCode } = {}) {
  let state = saved ? { ...initialState(roomCode), ...saved } : initialState(roomCode);
  let fx = [];

  // Older saved sessions have no finale tally: start it empty (nothing on disk is rewritten here).
  state.finale = { ...(state.finale ?? {}) };
  state.finaleLedger = [...(state.finaleLedger ?? [])];
  state.merged = [...(state.merged ?? [])];

  // A restart must never leave clocks running against a stale timestamp.
  if (saved) {
    state.timer = { ...state.timer, running: false, endsAt: 0 };
    for (const s of Object.values(state.silhouettes)) {
      if (s.status === 'running') s.status = 'paused';
    }
    state.buzz = emptyBuzz();
    state.players.forEach((p) => (p.connected = false));
  }

  // ---------- lookups ----------
  const round = () => state.show?.rounds[state.roundIndex] ?? null;
  const roundOf = (type) => {
    const r = round();
    if (r?.type !== type) fail('That control belongs to a different round.');
    return r;
  };
  const findPlayer = (playerId) => state.players.find((p) => p.id === playerId);
  const player = (playerId) => findPlayer(playerId) ?? fail('Player not found.');
  const settings = () => state.show?.settings ?? {};

  function findClue(r, clueId) {
    for (const category of r.categories) {
      const row = category.clues.findIndex((c) => c.id === clueId);
      if (row >= 0) {
        const clue = category.clues[row];
        // A double-score tile is worth twice the row's points, for the award and for a wrong-answer penalty.
        const card = cardOf(clue);
        return { category, clue, card, double: card === 'double', value: (r.values[row] ?? 0) * (card === 'double' ? 2 : 1) };
      }
    }
    return null;
  }

  function silState(r) {
    const s = (state.silhouettes[r.id] ??= {
      index: 0,
      status: 'idle',
      elapsedMs: 0,
      startedAt: 0,
      answerRevealed: false,
    });
    if (s.index >= r.items.length) s.index = Math.max(0, r.items.length - 1);
    return s;
  }
  const silElapsed = (r, s) =>
    Math.min(
      r.durationSec * 1000,
      s.elapsedMs + (s.status === 'running' ? now() - s.startedAt : 0),
    );

  /** Ids of 1st and 2nd place by the regular score (the finale never counts toward it). Ties: join order. */
  const topTwoIds = () => [...state.players].sort((a, b) => b.score - a.score).slice(0, 2).map((p) => p.id);

  function fastState(r) {
    const f = (state.fast[r.id] ??= {
      finalists: [null, null],
      manual: false, // true once the host picks or clears a finalist by hand
      active: 0,
      promptIndex: 0,
      showPrompt: false,
      timerSec: null, // host override of the clock length for this run (null = use the round's setting)
      entries: [{}, {}],
      covered: [true, true], // answers stay private until the grand reveal
      grand: false, // grand reveal in progress: rows show only up to revealStep
      revealStep: 0, // step k shows prompt floor(k/2) for finalist k%2 (1 first, then 2)
      board: {},
      banked: [0, 0],
      celebrated: false,
      finalShown: false, // grand reveal: final totals stay hidden on the big screen until the host shows them
    });
    if (f.promptIndex >= r.prompts.length) f.promptIndex = 0;
    // Pre-fill with 1st and 2nd place until the host chooses by hand or the round is under way.
    const started = f.entries.some((e) => Object.keys(e).length) || f.banked.some(Boolean);
    if (!f.manual && !started) {
      const top = topTwoIds();
      f.finalists = [top[0] ?? null, top[1] ?? null];
    }
    return f;
  }
  function wagerState(r) {
    return (state.wager[r.id] ??= {
      phase: 'idle',
      wagers: {},
      drawings: {},
      revealed: [],
      drawShown: [],
      focus: null,
      answerShown: false,
      judged: {},
      applied: {}, // points each verdict moved, so a changed verdict can be undone cleanly
      drafts: {}, // amounts typed on phones but not yet locked in
      before: {}, // each player's total when wagers locked
      locked: {}, // contestants who pressed "Lock in" on their drawing
      hideQuestion: false, // host switch: keep the question off the big screen
    });
  }
  /** Most a contestant may risk: their points if positive, or the size of their debt if negative. */
  const wagerMax = (p) => Math.abs(p.score);
  /** Entering a wager round opens wagering by itself (an already started round is never touched). */
  function autoOpenWager() {
    const r = round();
    if (r?.type !== 'wager') return;
    const w = wagerState(r);
    if (w.phase !== 'idle') return;
    w.phase = 'wagering';
    w.focus = null;
    fx.push('open');
  }
  /** What the next press of the step button does, in words (null once the answer is showing). */
  function wagerNextLabel(w) {
    if (w.phase === 'idle') return 'Open wagers';
    if (w.phase === 'wagering') return 'Show question and start drawing';
    if (w.phase === 'drawing') return 'Lock drawings';
    if (w.answerShown) return null;
    const order = wagerOrder(w);
    const next = order[(w.focus ? order.indexOf(w.focus) : -1) + 1];
    return next ? `Drawing: ${state.players.find((p) => p.id === next)?.name ?? '?'}` : 'Reveal answer';
  }
  /** Contestants who sent a drawing, in table order: the order the host steps through them. */
  const wagerOrder = (w) => state.players.filter((p) => w.drawings[p.id]).map((p) => p.id);

  /**
   * Moving on from "wagers open": whatever each contestant typed (locked in or not) becomes their
   * wager, each wager is revealed on the big screen, and every total before the wager is remembered.
   */
  function lockWagers(w) {
    if (w.phase !== 'wagering') return;
    state.players.forEach((p) => {
      const draft = w.drafts[p.id];
      if (draft !== undefined) w.wagers[p.id] = { amount: Math.max(0, Math.min(wagerMax(p), draft)) };
      w.before[p.id] = p.score;
    });
    w.revealed = state.players.map((p) => p.id);
    fx.push('survey');
  }

  /** Takes back every verdict's points (each with a ledger line) so wagers can be set again cleanly. */
  function clearVerdicts(r, w) {
    for (const p of state.players) {
      if (w.judged[p.id] && w.applied[p.id]) record(p, -w.applied[p.id], `Verdict undone: ${r.title}`, 'wager');
    }
    w.judged = {};
    w.applied = {};
  }
  /** Back to "wagers open": wagers and typed amounts are kept, hidden again, and can be changed. */
  function reopenWagering(r, w) {
    clearVerdicts(r, w);
    for (const p of state.players) {
      if (w.wagers[p.id] && w.drafts[p.id] === undefined) w.drafts[p.id] = w.wagers[p.id].amount;
    }
    Object.assign(w, { phase: 'wagering', focus: null, revealed: [], answerShown: false, locked: {} });
    fx.push('open');
  }

  const fastTotal = (f, slot) =>
    Object.values(f.entries[slot]).reduce((sum, e) => sum + e.points, 0);
  // What the big screen may count: during the grand reveal only the answers revealed so far.
  const fastShown = (f, slot) =>
    !f.grand
      ? fastTotal(f, slot)
      : Object.entries(f.entries[slot]).reduce((sum, [p, e]) => (2 * Number(p) + slot < f.revealStep ? sum + e.points : sum), 0);

  function setFastEntry(r, f, p, entry) {
    f.entries[f.active][p] = entry;
    // Same neutral cue for every answer (a miss must not sound different): contestants learn nothing yet.
    fx.push('survey');
    // Jump to this finalist's next unanswered prompt.
    for (let step = 1; step < r.prompts.length; step++) {
      const next = (p + step) % r.prompts.length;
      if (!f.entries[f.active][next]) {
        f.promptIndex = next;
        break;
      }
    }
    const total = r.scoring === 'team' ? fastTotal(f, 0) + fastTotal(f, 1) : fastTotal(f, f.active);
    // Goal reached: remembered, but no fanfare while answers are private (it would give the score away).
    if (total >= r.goal && !f.celebrated) f.celebrated = true;
  }

  // ----- board tile helpers: disappear-on-buzz grace timer and picture reveal -----
  // Time on the tile counts from the END of the open animation. It is negative while the
  // animation plays: the browser starts counting when it receives the state, up to
  // OPEN_ANIM_MS before the clock below starts, so it must be told how much head start to wait out.
  const signedTileTime = (q) => now() - (q.openedAt + OPEN_ANIM_MS);
  const tileTime = (q) => Math.max(0, signedTileTime(q));
  const elapsedOnTile = (q) => q.frozenMs ?? tileTime(q);
  const signedElapsedOnTile = (q) => q.frozenMs ?? signedTileTime(q);

  // ----- audio tiles: the host presses play, the clip runs on the big screen, a buzz pauses it -----
  // q.audio = { status: 'ready' | 'playing' | 'paused' | 'stopped', playedMs, startedAt }.
  // Played time is kept like the picture-reveal clock: playedMs plus (now - startedAt) while playing.
  const audioPlayed = (a) => Math.round(a.status === 'playing' ? a.playedMs + (now() - a.startedAt) : a.playedMs);
  function audioQuestion() {
    const q = state.question;
    if (round()?.type !== 'board' || !q?.audio) fail('Open a tile with an audio clip first.');
    if (q.risk && q.risk.phase !== 'locked') fail('High Roller: pick the player and lock in the wager first.');
    return q;
  }
  function pauseAudio() {
    const a = state.question?.audio;
    if (a?.status !== 'playing') return;
    a.playedMs = audioPlayed(a);
    a.status = 'paused';
  }
  /** Reveal or a correct answer ends the clip for good (the position is kept so Play can resume it). */
  function stopAudio() {
    const a = state.question?.audio;
    if (!a || a.status === 'ready' || a.status === 'stopped') return;
    a.playedMs = audioPlayed(a);
    a.status = 'stopped';
  }
  /** Buzzers reopening (wrong answer, pass, reset) carry the clip on from where the buzz paused it. */
  function resumeAudio() {
    const a = state.question?.audio;
    if (a?.status !== 'paused') return;
    a.status = 'playing';
    a.startedAt = now();
  }
  /** Starts the clip at `fromMs` and opens the buzzers (if the show opens them automatically). */
  function startAudio(q, fromMs) {
    q.audio = { status: 'playing', playedMs: fromMs, startedAt: now() };
    state.hidden = false;
    if (!q.answerRevealed) state.buzz.open = Boolean(settings().autoOpenBuzzers);
    fx.push('open');
  }

  /** True while a buzz should still make this tile's question disappear. */
  function withinGrace(r) {
    if (r.type !== 'board') return true;
    const found = state.question && findClue(r, state.question.clueId);
    if (!found) return true;
    if (found.clue.disappearOnBuzz === false) return false;
    const delay = (r.disappearDelaySec ?? 6) * 1000;
    if (!delay) return true; // 0 = no time limit
    return now() < state.question.openedAt + OPEN_ANIM_MS + delay;
  }

  /** Percentage of a picture that is visible after `elapsedMs`. */
  function imagePct(cfg, elapsedMs) {
    if (cfg.mode === 'fade') {
      const start = cfg.startPct ?? 0;
      return Math.min(100, Math.round(start + (100 - start) * Math.min(1, elapsedMs / (cfg.durationSec * 1000))));
    }
    const index = Math.min(cfg.steps.length - 1, Math.floor(elapsedMs / (cfg.stepSec * 1000)));
    return cfg.steps[index] ?? 100;
  }
  function imageRevealOf(clue) {
    const cfg = clue.imageReveal;
    if (!cfg || cfg.mode === 'none' || !clue.image) return null;
    // A black-silhouette reveal only makes sense for a transparent PNG.
    if (cfg.style === 'silhouette' && !isPng(clue.image)) return null;
    if (cfg.mode === 'steps' && !cfg.steps?.length) return null;
    return cfg;
  }

  /** The thing players are currently being asked, if any. */
  function activeItem() {
    const r = round();
    if (!r) return null;
    if (r.type === 'board' && state.question) {
      const found = findClue(r, state.question.clueId);
      if (!found) return null;
      // A High Roller tile is worth the locked-in wager (nothing yet while the wager is still being set).
      const risk = found.card === 'risk' ? state.question.risk : null;
      const value = risk ? (risk.phase === 'locked' ? risk.wager : 0) : found.value;
      return {
        key: found.clue.id,
        value,
        label: `${found.category.title} - ${value}`,
        ...(risk ? { risk: true } : {}),
      };
    }
    if (r.type === 'silhouette') {
      const s = silState(r);
      const item = r.items[s.index];
      if (!item || (s.status === 'idle' && !s.answerRevealed)) return null;
      return { key: item.id, value: r.points, label: `${r.title} - #${s.index + 1}` };
    }
    return null;
  }

  // ---------- clocks ----------
  function pauseTimer() {
    const t = state.timer;
    if (!t.running) return;
    t.remainingMs = Math.max(0, t.endsAt - now());
    t.running = false;
  }
  function startTimer() {
    const t = state.timer;
    if (t.running) return;
    if (t.remainingMs <= 0) t.remainingMs = t.durationMs;
    t.endsAt = now() + t.remainingMs;
    t.running = true;
    t.expired = false;
    t.visible = true;
  }
  function pauseSilhouette() {
    const r = round();
    if (r?.type !== 'silhouette') return;
    const s = silState(r);
    if (s.status !== 'running') return;
    s.elapsedMs = silElapsed(r, s);
    s.status = 'paused';
  }

  function resetStage() {
    pauseSilhouette();
    state.question = null;
    state.hidden = false;
    state.buzz = emptyBuzz();
    const r = round();
    const seconds = r?.type === 'fastmoney' ? (fastState(r).timerSec ?? r.timerSec) : 30;
    state.timer = idleTimer(seconds * 1000);
    if (r?.type === 'fastmoney') fastState(r).showPrompt = false;
  }

  // ---------- scoring ----------
  function record(p, delta, label, kind, extra = {}) {
    p.score += delta;
    const entry = {
      id: id('e'),
      at: Date.now(),
      playerId: p.id,
      playerName: p.name,
      delta,
      balance: p.score,
      label,
      kind,
      ...extra,
    };
    state.ledger.push(entry);
    return entry;
  }

  /** Finale points live apart from p.score, with their own history. */
  function recordFinale(p, delta, label) {
    state.finale[p.id] = (state.finale[p.id] ?? 0) + delta;
    state.finaleLedger.push({ id: id('f'), at: Date.now(), playerId: p.id, playerName: p.name, delta, balance: state.finale[p.id], label });
  }

  // ---------- High Roller tile ----------
  const riskPending = () => {
    const risk = state.question?.risk;
    return Boolean(risk && risk.phase !== 'locked' && round()?.type === 'board' && !state.question.answerRevealed);
  };
  function riskQuestion() {
    const r = roundOf('board');
    const q = state.question;
    if (!q || !q.risk || findClue(r, q.clueId)?.card !== 'risk') fail('Open a High Roller tile first.');
    return q;
  }
  /** Most a contestant may wager: their points, or the biggest tile on the board if that is more. */
  const riskMax = (p) => Math.max(0, p.score, ...(round()?.values ?? [0]));
  function setRiskDraft(q, amount) {
    if (q.risk.phase !== 'wager') fail('Pick the High Roller first.');
    const n = int(amount, 'Wager');
    const max = riskMax(player(q.risk.playerId));
    if (n < 0 || n > max) fail(`Wager between 0 and ${max}.`);
    q.risk.draft = n;
  }
  function lockRisk(q) {
    if (q.risk.phase === 'locked') return;
    if (q.risk.phase !== 'wager') fail('Pick the High Roller first.');
    if (q.risk.draft === null || q.risk.draft === undefined) fail('Enter a wager first (0 is allowed).');
    q.risk = { ...q.risk, phase: 'locked', wager: q.risk.draft };
    // The question clock starts now; the buzzers follow the show's setting (only the High Roller can buzz).
    q.openedAt = now();
    q.frozenMs = null;
    state.buzz.open = q.audio?.status === 'ready' ? false : Boolean(settings().autoOpenBuzzers);
    fx.push('open');
  }

  function judge(verdict, playerId) {
    if (!['correct', 'half', 'wrong'].includes(verdict)) fail('Unknown verdict.');
    const item = activeItem() ?? fail('Open a question first.');
    const p = player(playerId || state.buzz.winnerId || fail('Nobody has buzzed in.'));
    if (state.resolved[item.key]) {
      fail('This question was already awarded. Change the score in the point history.');
    }
    const q = state.question;
    const tile = round()?.type === 'board' && q ? findClue(round(), q.clueId) : null;
    const tileCard = tile?.card ?? 'none';
    const risk = tileCard === 'risk' ? q.risk : null;
    if (risk) {
      if (risk.phase !== 'locked') fail('Lock in the High Roller wager first.');
      if (p.id !== risk.playerId) fail(`Only ${findPlayer(risk.playerId)?.name ?? 'the High Roller'} can answer this one.`);
    }

    if (verdict === 'wrong') {
      // A High Roller always risks the wager; other tiles follow the show's "deduct on wrong" setting.
      const penalty = risk || settings().deductOnWrong ? item.value : 0;
      if (penalty) record(p, -penalty, `Wrong${risk ? ' (High Roller)' : ''}${tileCard === 'double' ? ' (2x)' : ''}: ${item.label}`, 'penalty');
      if (!state.buzz.lockedOut.includes(p.id)) state.buzz.lockedOut.push(p.id);
      // Judging someone who did not buzz leaves the live buzzers alone.
      if (state.buzz.winnerId === p.id) {
        Object.assign(state.buzz, { open: false, winnerId: null, order: [] });
      }
      fx.push('wrong');
      return;
    }

    const base = verdict === 'half' ? Math.round(item.value / 2) : item.value;
    const gain = base;
    const tag = `${verdict === 'half' ? 'Half: ' : ''}${tileCard === 'double' ? '2x: ' : ''}${risk ? 'High Roller: ' : ''}`;
    record(p, gain, `${tag}${item.label}`, 'answer');
    const steal = (target) => {
      if (!target || target.id === p.id) return;
      record(target, -gain, `Stolen by ${p.name} (${item.label})`, 'steal');
      record(p, gain, `Stole from ${target.name} (${item.label})`, 'steal');
      fx.push('steal');
    };
    // A Steal tile: the winner takes the tile's points from the chosen rival (default: the leader).
    if (tileCard === 'steal') {
      const rivals = state.players.filter((x) => x.id !== p.id);
      const chosen = q.stealFrom ? findPlayer(q.stealFrom) : null;
      steal(chosen && chosen.id !== p.id ? chosen : [...rivals].sort((a, b) => b.score - a.score)[0]);
    }
    state.resolved[item.key] = p.id;
    state.buzz.open = false;
    stopAudio();
    pauseTimer();
    pauseSilhouette();
    // A correct answer also shows the answer, even if the question was on hold after the buzz.
    const r = round();
    if (r?.type === 'board' && state.question) {
      state.question.answerRevealed = true;
    } else if (r?.type === 'silhouette' && r.items.length) {
      const sil = silState(r);
      Object.assign(sil, { answerRevealed: true, status: 'revealed', elapsedMs: r.durationSec * 1000 });
    }
    state.hidden = false;
    fx.push('correct');
  }

  // ---------- final standings ----------
  /** Everyone ranked by score. Ties share a rank (1, 1, 3), in the order they joined. */
  function standings() {
    const sorted = [...state.players].sort((a, b) => b.score - a.score);
    let rank = 0;
    let previous = null;
    return sorted.map((p, i) => {
      if (p.score !== previous) {
        rank = i + 1;
        previous = p.score;
      }
      return { id: p.id, name: p.name, score: p.score, rank, finale: state.finale[p.id] ?? 0 };
    });
  }
  /** Ids of everyone sharing the top score. Nobody wins a game where nobody scored above zero. */
  function winnerIds() {
    const table = standings();
    if (!table.length || table[0].score <= 0) return [];
    return table.filter((row) => row.rank === 1).map((row) => row.id);
  }

  // ---------- host actions ----------
  const actions = {
    'round.goto': ({ index }) => {
      if (!state.show) fail('Load a show first.');
      state.testCard = false;
      state.finished = null;
      const i = int(index, 'Round');
      if (i < -1 || i >= state.show.rounds.length) fail('No such round.');
      resetStage();
      state.roundIndex = i;
      resetStage();
      if (i >= 0) fx.push('round');
      autoOpenWager();
    },

    'board.open': ({ clueId }) => {
      const r = roundOf('board');
      if (!findClue(r, clueId)) fail('No such tile.');
      resetStage();
      const card = findClue(r, clueId).card;
      // The tile clock (picture reveal, disappear timer) starts after the card banner.
      state.question = { clueId, card, answerRevealed: false, openedAt: now() + (card !== 'none' ? DOUBLE_INTRO_MS : 0), frozenMs: null };
      // An audio tile waits, silent, until the host plays it; buzzers stay closed until then.
      const hasAudio = Boolean(findClue(r, clueId).clue.audio);
      if (hasAudio) state.question.audio = { status: 'ready', playedMs: 0, startedAt: 0 };
      if (card === 'steal') state.question.stealFrom = null;
      // High Roller: nobody may buzz until the host picks the player and the wager is locked in.
      if (card === 'risk') state.question.risk = { phase: 'pick', playerId: null, wager: null, draft: null, playerLocked: false };
      delete state.resolved[clueId];
      state.buzz.open = card === 'risk' || hasAudio ? false : Boolean(settings().autoOpenBuzzers);
      fx.push(card === 'double' ? 'double' : card === 'steal' ? 'steal' : card === 'risk' ? 'booster' : 'open');
    },
    'board.close': ({ markUsed = true }) => {
      roundOf('board');
      if (state.question && markUsed) state.used[state.question.clueId] = true;
      resetStage();
    },
    'board.setUsed': ({ clueId, used }) => {
      if (!findClue(roundOf('board'), clueId)) fail('No such tile.');
      if (used) state.used[clueId] = true;
      else delete state.used[clueId];
    },

    // Steal tile: who the points are taken from (null = the current leader).
    'board.stealFrom': ({ playerId }) => {
      const q = state.question;
      if (!q || q.card !== 'steal') fail('Open a Steal tile first.');
      q.stealFrom = playerId ? player(playerId).id : null;
    },

    // High Roller tile: pick whose card it is. Everyone else is locked out of the buzzers.
    'risk.choose': ({ playerId }) => {
      const q = riskQuestion();
      if (q.risk.phase === 'locked') fail('The wager is already locked in. Use "Change player" first.');
      const p = player(playerId);
      state.buzz = { ...emptyBuzz(), lockedOut: state.players.filter((x) => x.id !== p.id).map((x) => x.id) };
      q.risk = { phase: 'wager', playerId: p.id, wager: null, draft: q.risk.playerId === p.id ? q.risk.draft : null, playerLocked: false };
      fx.push('open');
    },
    // Host types or nudges the wager for the player (the phone can do the same).
    'risk.set': ({ amount }) => setRiskDraft(riskQuestion(), amount),
    'risk.lock': ({ amount } = {}) => {
      const q = riskQuestion();
      if (amount !== undefined && amount !== null && amount !== '') setRiskDraft(q, amount);
      lockRisk(q);
    },
    // Start over: pick a different player (or the same one) and wager again. Scores are not touched.
    'risk.reset': () => {
      const q = riskQuestion();
      if (state.resolved[q.clueId]) fail('This question was already awarded.');
      q.risk = { phase: 'pick', playerId: null, wager: null, draft: null, playerLocked: false };
      state.buzz = emptyBuzz();
      state.hidden = false;
    },

    'answer.reveal': () => {
      const r = round();
      if (r?.type === 'board' && state.question) {
        state.question.answerRevealed = true;
      } else if (r?.type === 'silhouette' && r.items.length) {
        const s = silState(r);
        s.answerRevealed = true;
        s.status = 'revealed';
        s.elapsedMs = r.durationSec * 1000;
      } else {
        fail('There is no answer to reveal right now.');
      }
      state.hidden = false;
      state.buzz.open = false;
      stopAudio();
      pauseTimer();
      fx.push('reveal');
    },
    'answer.hide': () => {
      const r = round();
      if (r?.type === 'board' && state.question) state.question.answerRevealed = false;
      else if (r?.type === 'silhouette') silState(r).answerRevealed = false;
    },

    'question.visibility': ({ hidden }) => {
      state.hidden = Boolean(hidden);
    },

    'buzz.open': () => {
      if (riskPending()) fail('High Roller: pick the player and lock in the wager first.');
      if (state.buzz.winnerId) fail('Judge or pass the current buzz first.');
      state.buzz.open = true;
      resumeAudio();
    },
    // ----- audio tiles -----
    // Play (or carry on): the clip starts on the big screen and the buzzers open (as the show's setting says).
    'audio.play': () => {
      const q = audioQuestion();
      if (q.audio.status === 'playing') return;
      if (state.buzz.winnerId) fail('Judge or pass the current buzz first.');
      startAudio(q, q.audio.playedMs);
    },
    // From the start again (nobody got it): same as Play but from 0:00.
    'audio.replay': () => {
      const q = audioQuestion();
      if (state.buzz.winnerId) fail('Judge or pass the current buzz first.');
      startAudio(q, 0);
    },
    'audio.stop': () => {
      const q = audioQuestion();
      pauseAudio();
      if (q.audio.status === 'paused') q.audio.status = 'stopped';
    },
    'buzz.close': () => {
      state.buzz.open = false;
    },
    'buzz.reset': () => {
      if (riskPending()) fail('High Roller: pick the player and lock in the wager first.');
      state.buzz = { ...emptyBuzz(), open: true };
      resumeAudio();
    },
    'buzz.pass': () => {
      const winner = state.buzz.winnerId ?? fail('Nobody has buzzed in.');
      state.buzz.lockedOut.push(winner);
      Object.assign(state.buzz, { winnerId: null, order: [], open: true });
      resumeAudio();
    },
    'buzz.reopen': () => {
      if (riskPending()) fail('High Roller: pick the player and lock in the wager first.');
      const winner = state.buzz.winnerId;
      if (winner && !state.buzz.lockedOut.includes(winner)) state.buzz.lockedOut.push(winner);
      Object.assign(state.buzz, { winnerId: null, order: [], open: true });
      state.hidden = false;
      resumeAudio();
      // Picture reveal and the disappear timer carry on from where the buzz froze them.
      const q = state.question;
      if (q && q.frozenMs !== null && q.frozenMs !== undefined) {
        q.openedAt = now() - OPEN_ANIM_MS - q.frozenMs;
        q.frozenMs = null;
      }
    },
    'buzz.lockout': ({ playerId, locked }) => {
      player(playerId);
      state.buzz.lockedOut = state.buzz.lockedOut.filter((x) => x !== playerId);
      if (locked) {
        state.buzz.lockedOut.push(playerId);
        if (state.buzz.winnerId === playerId) {
          Object.assign(state.buzz, { winnerId: null, order: [] });
        }
      }
    },

    judge: ({ verdict, playerId }) => judge(verdict, playerId),

    'sil.select': ({ index }) => {
      const r = roundOf('silhouette');
      const i = int(index, 'Image');
      if (i < 0 || i >= r.items.length) fail('No such image.');
      resetStage();
      state.silhouettes[r.id] = {
        index: i,
        status: 'idle',
        elapsedMs: 0,
        startedAt: 0,
        answerRevealed: false,
      };
      delete state.resolved[r.items[i].id];
    },
    'sil.start': () => {
      const r = roundOf('silhouette');
      if (!r.items.length) fail('This round has no images.');
      const s = silState(r);
      delete state.resolved[r.items[s.index].id];
      Object.assign(s, { status: 'running', elapsedMs: 0, startedAt: now(), answerRevealed: false });
      state.hidden = false;
      state.buzz = { ...emptyBuzz(), open: true };
      fx.push('open');
    },
    'sil.pause': () => {
      roundOf('silhouette');
      pauseSilhouette();
    },
    'sil.resume': () => {
      const r = roundOf('silhouette');
      const s = silState(r);
      if (s.status !== 'paused') fail('The reveal is not paused.');
      if (state.buzz.winnerId) fail('Judge or pass the current buzz first.');
      Object.assign(s, { status: 'running', startedAt: now() });
      state.hidden = false;
      state.buzz.open = !state.resolved[r.items[s.index].id];
    },
    'sil.instant': () => {
      const r = roundOf('silhouette');
      if (!r.items.length) fail('This round has no images.');
      Object.assign(silState(r), { status: 'revealed', elapsedMs: r.durationSec * 1000 });
      state.hidden = false;
      fx.push('reveal');
    },

    'timer.set': ({ seconds, start }) => {
      const s = int(seconds, 'Seconds');
      if (s < 1 || s > 3600) fail('Use 1 to 3600 seconds.');
      state.timer = { ...idleTimer(s * 1000), visible: true };
      if (start) startTimer();
    },
    'timer.start': () => startTimer(),
    'timer.pause': () => pauseTimer(),
    'timer.reset': () => {
      state.timer = idleTimer(state.timer.durationMs);
    },

    'fast.finalist': ({ slot, playerId }) => {
      const f = fastState(roundOf('fastmoney'));
      const i = slotIndex(slot);
      if (playerId) {
        player(playerId);
        if (f.finalists[1 - i] === playerId) fail('Pick two different finalists.');
      }
      if (f.banked[i]) fail("This finalist's points are already on the scoreboard. Reset fast money to change.");
      f.finalists[i] = playerId || null;
      f.manual = true;
    },
    // Back to 1st and 2nd place by the regular score.
    'fast.prefill': () => {
      const f = fastState(roundOf('fastmoney'));
      if (f.banked.some(Boolean)) fail('Finale points are already banked. Reset fast money to change finalists.');
      f.manual = false;
      fastState(round());
    },
    'fast.active': ({ slot }) => {
      const r = roundOf('fastmoney');
      const f = fastState(r);
      f.active = slotIndex(slot);
      f.covered = [true, true]; // answers stay private until the grand reveal
      f.grand = false;
      f.promptIndex = 0;
      f.board = {};
      resetStage();
    },
    'fast.prompt': ({ index }) => {
      const r = roundOf('fastmoney');
      const i = int(index, 'Prompt');
      if (i < 0 || i >= r.prompts.length) fail('No such prompt.');
      fastState(r).promptIndex = i;
    },
    // One tap: on to the next prompt (stays on the last one).
    'fast.next': () => {
      const r = roundOf('fastmoney');
      const f = fastState(r);
      if (f.promptIndex < r.prompts.length - 1) f.promptIndex += 1;
      f.board = {};
    },
    'fast.showPrompt': ({ show }) => {
      fastState(roundOf('fastmoney')).showPrompt = Boolean(show);
    },
    'fast.start': () => {
      const f = fastState(roundOf('fastmoney'));
      f.showPrompt = true;
      state.hidden = false;
      startTimer();
    },
    'fast.pause': () => {
      roundOf('fastmoney');
      pauseTimer();
    },
    'fast.resetTimer': () => {
      const r = roundOf('fastmoney');
      state.timer = { ...idleTimer((fastState(r).timerSec ?? r.timerSec) * 1000), visible: true };
      fastState(r).showPrompt = false;
    },
    // Host picks the clock length (default stays the round's setting, 25 s unless edited).
    'fast.setDuration': ({ seconds }) => {
      const r = roundOf('fastmoney');
      const n = int(seconds, 'Seconds');
      if (n < 5 || n > 300) fail('Use 5 to 300 seconds.');
      fastState(r).timerSec = n;
      if (!state.timer.running) state.timer = { ...idleTimer(n * 1000), visible: true };
    },
    'fast.mark': ({ answerIndex, promptIndex }) => {
      const r = roundOf('fastmoney');
      const f = fastState(r);
      const p = promptIndex === undefined ? f.promptIndex : int(promptIndex, 'Prompt');
      const prompt = r.prompts[p] ?? fail('No such prompt.');
      let entry = { answerIndex: null, text: 'No match', points: 0 };
      if (answerIndex !== null) {
        const a = prompt.answers[int(answerIndex, 'Answer')] ?? fail('No such answer.');
        const other = f.entries[1 - f.active][p];
        if (!r.allowDuplicates && other && other.answerIndex === Number(answerIndex)) {
          fx.push('duplicate');
          return { notice: 'The other finalist already gave that answer. Ask for another.' };
        }
        entry = { answerIndex: Number(answerIndex), text: a.text, points: a.points };
      }
      setFastEntry(r, f, p, entry);
    },
    // A typed answer that is not on the list. Worth 0 points unless the host sets points.
    'fast.custom': ({ text, points, promptIndex }) => {
      const r = roundOf('fastmoney');
      const f = fastState(r);
      const p = promptIndex === undefined ? f.promptIndex : int(promptIndex, 'Prompt');
      if (!r.prompts[p]) fail('No such prompt.');
      const clean = String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
      if (!clean) fail('Type the answer first.');
      const n = points === undefined || points === '' ? 0 : Math.round(Number(points));
      if (!Number.isFinite(n)) fail('Points must be a number.');
      setFastEntry(r, f, p, { answerIndex: null, text: clean, points: Math.max(0, Math.min(1000, n)), custom: true });
    },
    // Change the points of an answer already entered (any finalist, any prompt).
    'fast.setPoints': ({ slot, promptIndex, points }) => {
      const r = roundOf('fastmoney');
      const f = fastState(r);
      const entry = f.entries[slotIndex(slot)][int(promptIndex, 'Prompt')] ?? fail('There is no answer there yet.');
      const n = Math.round(Number(points));
      if (!Number.isFinite(n)) fail('Points must be a number.');
      entry.points = Math.max(0, Math.min(1000, n));
    },
    // Grand reveal on the big screen: finalist 1 answer 1, finalist 2 answer 1, finalist 1 answer 2, ...
    'fast.grand': ({ mode }) => {
      const r = roundOf('fastmoney');
      const f = fastState(r);
      const steps = r.prompts.length * 2;
      if (mode === 'start') {
        Object.assign(f, { grand: true, revealStep: 0, covered: [false, false], board: {}, finalShown: false });
        f.promptIndex = 0;
        state.hidden = false;
      } else if (mode === 'off') {
        f.grand = false;
      } else {
        if (!f.grand) fail('Start the grand reveal first.');
        if (mode === 'next') {
          if (f.revealStep >= steps) fail('Everything is already revealed.');
          f.revealStep += 1;
          f.promptIndex = Math.min(r.prompts.length - 1, Math.floor((f.revealStep - 1) / 2));
          fx.push(f.revealStep >= steps ? 'fanfare' : 'survey');
        } else if (mode === 'all') {
          f.revealStep = steps;
          fx.push('fanfare');
        } else if (mode === 'back') {
          f.revealStep = Math.max(0, f.revealStep - 1);
          f.promptIndex = Math.max(0, Math.min(r.prompts.length - 1, Math.floor((f.revealStep - 1) / 2)));
        } else fail('Unknown reveal step.');
      }
    },
    // Show or hide the final totals on the big screen (grand reveal).
    'fast.finalScore': ({ show }) => {
      const f = fastState(roundOf('fastmoney'));
      f.finalShown = Boolean(show);
      if (f.finalShown) fx.push('fanfare');
    },
    'fast.clear': ({ slot, promptIndex }) => {
      const r = roundOf('fastmoney');
      const f = fastState(r);
      delete f.entries[slotIndex(slot)][int(promptIndex, 'Prompt')];
      const totals = [fastTotal(f, 0), fastTotal(f, 1)];
      const best = r.scoring === 'team' ? totals[0] + totals[1] : Math.max(...totals);
      if (best < r.goal) f.celebrated = false;
    },
    'fast.cover': ({ slot, covered }) => {
      fastState(roundOf('fastmoney')).covered[slotIndex(slot)] = Boolean(covered);
    },
    'fast.board': ({ promptIndex, show }) => {
      const r = roundOf('fastmoney');
      const i = int(promptIndex, 'Prompt');
      if (!r.prompts[i]) fail('No such prompt.');
      const f = fastState(r);
      f.board = show ? { index: i } : {};
      if (show) fx.push('reveal');
    },
    // Banks each finalist's tally into the SEPARATE finale tally. Regular scores are never touched.
    'fast.bank': () => {
      const r = roundOf('fastmoney');
      const f = fastState(r);
      let changed = false;
      f.finalists.forEach((playerId, slot) => {
        const p = findPlayer(playerId);
        const delta = fastTotal(f, slot) - f.banked[slot];
        if (!p || !delta) return;
        recordFinale(p, delta, `${r.title} tally`);
        f.banked[slot] += delta;
        changed = true;
      });
      if (!changed) fail('Nothing new to add. Check that both finalists are selected.');
      fx.push('correct');
    },
    // Host correction of one player's finale tally.
    'finale.set': ({ playerId, points, label }) => {
      const p = player(playerId);
      const target = Math.max(0, int(points, 'Finale points'));
      const delta = target - (state.finale[p.id] ?? 0);
      if (!delta) return;
      recordFinale(p, delta, cleanLabel(label, `Finale points set to ${target}`));
    },
    'fast.reset': () => {
      const r = roundOf('fastmoney');
      // Banked finale points stay in the finale tally; the next tally starts from zero.
      const { finalists } = fastState(r);
      delete state.fast[r.id];
      fastState(r).finalists = finalists;
      resetStage();
    },

    // ----- optional join QR code on the big screen (host toggles it) -----
    'qr.show': () => {
      state.showQr = true;
    },
    'qr.hide': () => {
      state.showQr = false;
    },

    // ----- repeatable test card -----
    'testcard.show': () => {
      pauseSilhouette();
      pauseTimer();
      state.testCard = true;
      state.buzz = { ...emptyBuzz(), open: true };
      fx.push('open');
    },
    'testcard.hide': () => {
      state.testCard = false;
      state.buzz = emptyBuzz();
    },
    'testcard.reset': () => {
      if (!state.testCard) fail('The test card is not showing.');
      state.buzz = { ...emptyBuzz(), open: true };
      fx.push('open');
    },
    'testcard.sound': ({ cue }) => {
      if (!TEST_CUES.includes(cue)) fail('Unknown sound.');
      fx.push(cue);
    },

    // ----- wager & draw round -----
    'wager.open': () => {
      const r = roundOf('wager');
      reopenWagering(r, wagerState(r));
    },
    'wager.draw': () => {
      const w = wagerState(roundOf('wager'));
      lockWagers(w);
      w.phase = 'drawing';
      fx.push('reveal');
    },
    'wager.lock': () => {
      const w = wagerState(roundOf('wager'));
      lockWagers(w);
      w.phase = 'judging';
    },
    // Show or hide the question on the big screen. Phones still need it to draw their answer.
    'wager.question': ({ show }) => {
      const w = wagerState(roundOf('wager'));
      w.hideQuestion = show === false;
      if (show !== false) fx.push('reveal');
    },
    // Let a contestant change a locked-in drawing again.
    'wager.unlockDrawing': ({ playerId }) => {
      const w = wagerState(roundOf('wager'));
      delete w.locked[player(playerId).id];
    },
    'wager.revealAll': () => {
      const w = wagerState(roundOf('wager'));
      w.revealed = state.players.map((p) => p.id);
      fx.push('survey');
    },
    'wager.revealNext': () => {
      const w = wagerState(roundOf('wager'));
      const next = state.players.find((p) => !w.revealed.includes(p.id));
      if (!next) fail('Every wager is already revealed.');
      w.revealed.push(next.id);
      fx.push('survey');
    },
    'wager.hideWagers': () => {
      wagerState(roundOf('wager')).revealed = [];
    },
    'wager.showDrawing': ({ playerId, show }) => {
      const w = wagerState(roundOf('wager'));
      const ids = playerId ? [player(playerId).id] : state.players.map((p) => p.id);
      w.drawShown = show === false ? w.drawShown.filter((x) => !ids.includes(x)) : [...new Set([...w.drawShown, ...ids])];
      // Hiding a drawing also ends its spotlight; showing everyone ends it too (the grid takes over).
      if (w.focus && (show === false ? ids.includes(w.focus) : !playerId)) w.focus = null;
      if (show !== false) fx.push('reveal');
    },
    // Put one contestant's drawing alone, large, on the big screen. playerId null clears it.
    'wager.spotlight': ({ playerId }) => {
      const w = wagerState(roundOf('wager'));
      if (!playerId) {
        w.focus = null;
        return;
      }
      const p = player(playerId);
      if (!w.drawings[p.id]) fail(`${p.name} has not sent a drawing.`);
      w.focus = p.id;
      if (!w.drawShown.includes(p.id)) w.drawShown.push(p.id);
      fx.push('reveal');
    },
    'wager.showAnswer': ({ show }) => {
      wagerState(roundOf('wager')).answerShown = show !== false;
      if (show !== false) fx.push('reveal');
    },
    'wager.judge': ({ playerId, verdict }) => {
      const r = roundOf('wager');
      const w = wagerState(r);
      if (!['correct', 'wrong'].includes(verdict)) fail('Unknown verdict.');
      const p = player(playerId);
      const amount = w.wagers[p.id]?.amount ?? 0;
      if (w.judged[p.id] === verdict) return; // already that verdict: nothing to do
      // Changing a verdict first takes back what the earlier one did.
      if (w.judged[p.id] && w.applied[p.id]) {
        record(p, -w.applied[p.id], `Verdict changed: ${r.title}`, 'wager');
      }
      w.judged[p.id] = verdict;
      if (!w.revealed.includes(p.id)) w.revealed.push(p.id);
      const delta = verdict === 'correct' ? amount : -amount;
      w.applied[p.id] = delta;
      if (delta) record(p, delta, `Wager ${verdict === 'correct' ? 'won' : 'lost'}: ${r.title}`, 'wager');
      fx.push(verdict === 'correct' ? 'correct' : 'wrong');
    },
    'wager.reset': () => {
      delete state.wager[roundOf('wager').id];
      autoOpenWager();
    },
    /**
     * One "step" button for the remote, keyboard and screen. Never fails and never undoes anything:
     * wagers open -> question + drawing -> lock -> drawing 1 .. N, one at a time -> answer.
     * Once the answer is shown, extra presses do nothing (points are awarded by hand).
     */
    'wager.next': () => {
      const w = wagerState(roundOf('wager'));
      if (w.phase === 'idle') {
        Object.assign(w, { phase: 'wagering', focus: null });
        fx.push('open');
      } else if (w.phase === 'wagering') {
        lockWagers(w);
        w.phase = 'drawing';
        fx.push('reveal');
      } else if (w.phase === 'drawing') {
        lockWagers(w);
        w.phase = 'judging';
      } else if (w.answerShown) {
        return { notice: 'The answer is already showing. Award the points with Correct or Wrong.' };
      } else {
        const order = wagerOrder(w);
        const at = w.focus ? order.indexOf(w.focus) : -1;
        const next = order[at + 1];
        if (next) {
          w.focus = next;
          if (!w.drawShown.includes(next)) w.drawShown.push(next);
          fx.push('reveal');
        } else {
          w.focus = null;
          w.answerShown = true;
          fx.push('reveal');
        }
      }
    },
    /**
     * One step back, all the way to the start: answer -> drawings one by one -> drawings open again
     * -> wagers open again. Reopening wagers takes back any points already awarded (with a ledger line).
     */
    'wager.back': () => {
      const r = roundOf('wager');
      const w = wagerState(r);
      const order = wagerOrder(w);
      if (w.phase === 'judging') {
        if (w.answerShown) {
          w.answerShown = false;
          w.focus = order.at(-1) ?? null;
        } else if (w.focus) {
          const at = order.indexOf(w.focus);
          const prev = order[at - 1];
          const gone = w.focus;
          w.focus = prev ?? null;
          w.drawShown = w.drawShown.filter((x) => x !== gone);
        } else {
          // Drawings were locked: open them again so people can keep drawing.
          Object.assign(w, { phase: 'drawing', focus: null });
          fx.push('open');
        }
      } else if (w.phase === 'drawing') {
        reopenWagering(r, w);
      } else if (w.phase === 'wagering') {
        return { notice: 'Wagers are already open.' };
      } else return { notice: 'Nothing to go back to.' };
    },

    'game.finish': () => {
      if (!state.players.length) fail('Nobody has joined yet, so there is no winner to show.');
      state.testCard = false;
      // Stop anything still running. The round, question and scores stay exactly as they are,
      // so "Back to the game" picks up where the host left off.
      pauseTimer();
      pauseSilhouette();
      state.buzz.open = false;
      state.finished = { at: Date.now() };
      fx.push('fanfare');
    },
    'game.resume': () => {
      state.finished = null;
    },

    'score.adjust': ({ playerId, delta, label }) => {
      const amount = int(delta);
      if (!amount) fail('Enter an amount other than zero.');
      record(player(playerId), amount, cleanLabel(label, 'Host adjustment'), 'manual');
    },
    'score.set': ({ playerId, score, label }) => {
      const p = player(playerId);
      const delta = int(score, 'Score') - p.score;
      if (!delta) return;
      record(p, delta, cleanLabel(label, `Score set to ${p.score + delta}`), 'manual');
    },
    'ledger.amend': ({ entryId, mode, amount }) => {
      let entry = state.ledger.find((e) => e.id === entryId) ?? fail('Entry not found.');
      if (entry.refId) entry = state.ledger.find((e) => e.id === entry.refId) ?? entry;
      const p = findPlayer(entry.playerId) ?? fail('That player is no longer in the game.');
      const current =
        entry.delta +
        state.ledger.filter((e) => e.refId === entry.id).reduce((sum, e) => sum + e.delta, 0);
      let target;
      if (mode === 'half') target = Math.round(entry.delta / 2);
      else if (mode === 'void') target = 0;
      else if (mode === 'restore') target = entry.delta;
      else if (mode === 'set') target = int(amount);
      else if (mode === 'deduct') target = current - Math.abs(int(amount));
      else fail('Unknown change.');
      if (target === current) fail('That entry is already worth that.');
      const verbs = { half: 'Halved', void: 'Voided', restore: 'Restored', set: 'Changed', deduct: 'Deducted from' };
      record(p, target - current, `${verbs[mode]}: ${entry.label} (now ${target})`, 'adjust', {
        refId: entry.id,
      });
    },

    'player.rename': ({ playerId, name }) => {
      player(playerId).name = cleanName(name);
    },
    'player.remove': ({ playerId }) => {
      removePlayer(player(playerId).id);
    },
    /**
     * Host-only "play as": the new account `fromId` (a fresh joiner) now plays as the existing
     * player `intoId`. The target keeps its score, signature, buzz identity and
     * finale tally; the phone's token is added to the target (so resume keeps working) and the
     * new account is removed. Nothing is copied from the new account.
     */
    'player.mergeInto': ({ fromId, intoId }) => {
      const from = player(fromId);
      const into = player(intoId);
      if (from.id === into.id) fail('Pick a different player to play as.');
      into.tokens = [...new Set([...(into.tokens ?? []), from.token, ...(from.tokens ?? [])])];
      // Kept as an inactive record for the host; gone from the scoreboard, big screen and phones.
      state.merged.push({ id: from.id, name: from.name, intoId: into.id, intoName: into.name, at: Date.now(), avatar: from.signature ? `/avatars/${from.id}.png?v=${from.signatureVersion}` : null });
      removePlayer(from.id);
    },
    // Host clears one inactive merged record from the list (the account is already gone from play).
    'player.forgetMerged': ({ id: mergedId }) => {
      state.merged = state.merged.filter((m) => m.id !== mergedId);
    },
    'players.clear': () => {
      [...state.players].forEach((p) => removePlayer(p.id));
    },
    'game.reset': () => {
      state.ledger = [];
      state.used = {};
      state.resolved = {};
      state.silhouettes = {};
      state.fast = {};
      state.finale = {};
      state.finaleLedger = [];
      state.wager = {};
      state.showsUsed = state.showsUsed.slice(-1);
      state.testCard = false;
      state.finished = null;
      state.players.forEach((p) => {
        p.score = 0;
      });
      state.roundIndex = -1;
      resetStage();
    },
  };

  function slotIndex(slot) {
    const i = Number(slot);
    if (i !== 0 && i !== 1) fail('Finalist must be 1 or 2.');
    return i;
  }

  function removePlayer(playerId) {
    state.players = state.players.filter((p) => p.id !== playerId);
    delete state.finale[playerId];
    state.buzz.lockedOut = state.buzz.lockedOut.filter((x) => x !== playerId);
    state.buzz.order = state.buzz.order.filter((x) => x.playerId !== playerId);
    if (state.buzz.winnerId === playerId) state.buzz.winnerId = null;
    for (const f of Object.values(state.fast)) {
      f.finalists = f.finalists.map((x) => (x === playerId ? null : x));
    }
  }

  function cleanName(name) {
    const clean = String(name ?? '').replace(/\s+/g, ' ').trim().slice(0, 20);
    return clean || fail('Type a name.');
  }
  function cleanLabel(label, fallback) {
    return String(label ?? '').trim().slice(0, 80) || fallback;
  }
  function cleanSignature(signature) {
    if (!signature) return '';
    if (
      typeof signature !== 'string' ||
      signature.length > MAX_SIGNATURE_CHARS ||
      !/^data:image\/png;base64,[A-Za-z0-9+/]+=*$/.test(signature)
    ) {
      fail('That drawing could not be saved. Clear it and try again.');
    }
    return signature;
  }

  /** Runs a mutation and collects the sound cues it produced. */
  function run(mutation) {
    fx = [];
    try {
      const extra = mutation() ?? {};
      return { ok: true, ...extra, fx };
    } catch (error) {
      if (!(error instanceof GameError)) throw error;
      return { ok: false, error: error.message, fx: [] };
    }
  }

  // ---------- views ----------
  function timerView() {
    const t = state.timer;
    return {
      durationMs: t.durationMs,
      remainingMs: t.running ? Math.max(0, t.endsAt - now()) : t.remainingMs,
      running: t.running,
      expired: t.expired,
      visible: t.visible,
    };
  }

  function publicPlayers() {
    return state.players.map((p) => ({
      id: p.id,
      name: p.name,
      score: p.score,
      connected: p.connected,
      avatar: p.signature ? `/avatars/${p.id}.png?v=${p.signatureVersion}` : null,
    }));
  }

  function roundView(role) {
    const r = round();
    if (!r) return null;
    const head = { id: r.id, type: r.type, title: r.title };

    if (r.type === 'board') {
      let question = null;
      const found = state.question && findClue(r, state.question.clueId);
      if (found) {
        const { answerRevealed, clueId } = state.question;
        const ir = imageRevealOf(found.clue);
        const rq = found.card === 'risk' ? state.question.risk : null;
        const riskHold = Boolean(rq && rq.phase !== 'locked' && !answerRevealed);
        const visible = (!state.hidden || answerRevealed) && !riskHold;
        const rp = rq?.playerId ? findPlayer(rq.playerId) : null;
        question = {
          clueId,
          category: found.category.title,
          value: rq ? (rq.phase === 'locked' ? rq.wager : found.value) : found.value,
          ...(found.card !== 'none' ? { card: found.card, cardName: CARD_NAMES[found.card] } : {}),
          ...(found.double ? { doubleScore: true } : {}),
          ...(rq
            ? { risk: { phase: rq.phase, playerId: rq.playerId, playerName: rp?.name ?? null, wager: rq.phase === 'locked' ? rq.wager : null, max: rp ? riskMax(rp) : null } }
            : {}),
          ...(found.card === 'steal'
            ? { stealFrom: (state.question.stealFrom && findPlayer(state.question.stealFrom)?.name) || null }
            : {}),
          ...(found.card !== 'none' && (state.question.frozenMs === null || state.question.frozenMs === undefined) && !answerRevealed
            ? { introMs: Math.max(0, state.question.openedAt - now()) }
            : {}),
          answerRevealed,
          ...(state.question.audio
            ? {
                audio: {
                  status: state.question.audio.status,
                  positionMs: audioPlayed(state.question.audio),
                  // Only the big screen (and the host) get the file. Phones just show what is going on.
                  ...(role !== 'play' ? { src: found.clue.audio } : {}),
                },
              }
            : {}),
          resolvedBy: state.resolved[clueId] ?? null,
          ...(visible ? { text: found.clue.question } : {}),
          ...(visible && found.clue.image && !(role === 'play' && ir && !answerRevealed)
            ? { image: found.clue.image }
            : {}),
          ...(ir
            ? {
                imageReveal: {
                  mode: ir.mode,
                  style: ir.style === 'silhouette' ? 'silhouette' : 'opacity',
                  startPct: ir.startPct ?? 0,
                  durationMs: (ir.durationSec ?? 20) * 1000,
                  stepMs: (ir.stepSec ?? 5) * 1000,
                  steps: ir.steps ?? [],
                  elapsedMs: Math.round(signedElapsedOnTile(state.question)),
                  frozen: state.question.frozenMs !== null && state.question.frozenMs !== undefined,
                  pct: answerRevealed ? 100 : imagePct(ir, elapsedOnTile(state.question)),
                },
              }
            : {}),
          ...(answerRevealed ? { answer: found.clue.answer } : {}),
        };
      }
      return {
        ...head,
        values: r.values,
        categories: r.categories.map((c) => ({
          id: c.id,
          title: c.title,
          clues: c.clues.map((clue) => ({ id: clue.id, used: Boolean(state.used[clue.id]) })),
        })),
        question,
      };
    }

    if (r.type === 'silhouette') {
      const s = silState(r);
      const item = r.items[s.index];
      const started = s.status !== 'idle';
      const visible = started && (!state.hidden || s.answerRevealed);
      // Phones only receive the picture after the answer is out: otherwise a
      // long-press would show the unfiltered original.
      const sendImage = visible && (role !== 'play' || s.answerRevealed);
      return {
        ...head,
        index: s.index,
        count: r.items.length,
        mode: r.mode,
        points: r.points,
        status: s.status,
        durationMs: r.durationSec * 1000,
        elapsedMs: item ? silElapsed(r, s) : 0,
        answerRevealed: s.answerRevealed,
        resolvedBy: item ? (state.resolved[item.id] ?? null) : null,
        ...(visible && item ? { prompt: item.prompt } : {}),
        ...(sendImage && item ? { image: item.image } : {}),
        ...(s.answerRevealed && item ? { answer: item.answer } : {}),
      };
    }

    if (r.type === 'wager') {
      const w = wagerState(r);
      const showPrompt = ['drawing', 'judging'].includes(w.phase) && !state.hidden && (role !== 'screen' || !w.hideQuestion);
      return {
        ...head,
        category: r.category,
        phase: w.phase,
        drawing: r.drawing !== false,
        focus: w.focus,
        questionShown: !w.hideQuestion,
        ...(showPrompt ? { prompt: r.prompt, image: r.image } : {}),
        ...(w.answerShown ? { answer: r.answer } : {}),
        players: state.players.map((p) => {
          const open = role === 'host' || w.revealed.includes(p.id);
          return {
            id: p.id,
            submitted: Boolean(w.wagers[p.id]),
            drawn: Boolean(w.drawings[p.id]),
            locked: Boolean(w.locked[p.id]),
            shown: w.drawShown.includes(p.id),
            wager: open ? (w.wagers[p.id]?.amount ?? 0) : null,
            ...(open ? { total: w.before[p.id] ?? p.score } : {}),
            ...(role === 'host' && w.drafts[p.id] !== undefined ? { draft: w.drafts[p.id] } : {}),
            max: role === 'host' ? wagerMax(p) : undefined,
            verdict: w.judged[p.id] ?? null,
            drawing: role !== 'play' && (role === 'host' || w.drawShown.includes(p.id)) ? (w.drawings[p.id] ?? null) : null,
          };
        }),
        ...(role === 'host' ? { prompt: r.prompt, answer: r.answer, image: r.image, notes: r.notes, nextLabel: wagerNextLabel(w) } : {}),
      };
    }

    const f = fastState(r);
    const totals = [fastShown(f, 0), fastShown(f, 1)];
    const boardPrompt = r.prompts[f.board.index];
    return {
      ...head,
      goal: r.goal,
      scoring: r.scoring,
      finalists: f.finalists,
      active: f.active,
      promptIndex: f.promptIndex,
      promptCount: r.prompts.length,
      timerSec: f.timerSec ?? r.timerSec,
      // Grand reveal: the question of the answer just revealed, so the screen can say what was asked.
      revealPrompt: f.grand && f.revealStep > 0 ? (r.prompts[Math.floor((f.revealStep - 1) / 2)]?.prompt ?? null) : null,
      prompt: f.showPrompt && !state.hidden ? (r.prompts[f.promptIndex]?.prompt ?? null) : null,
      rows: r.prompts.map((_, p) =>
        [0, 1].map((slot) => {
          const e = f.entries[slot][p];
          if (!e) return null;
          const q = r.prompts[p]?.prompt ?? '';
          if (f.grand) return 2 * p + slot < f.revealStep ? { text: e.text, points: e.points, prompt: q } : null;
          return f.covered[slot] ? { covered: true } : { text: e.text, points: e.points, prompt: q };
        }),
      ),
      covered: f.covered,
      grand: f.grand,
      revealStep: f.revealStep,
      stepCount: r.prompts.length * 2,
      totals: totals.map((t, slot) => (!f.grand && f.covered[slot] && r.scoring !== 'team' ? null : t)),
      teamTotal: totals[0] + totals[1],
      // The full final score is only sent once the host clicks "Show final score".
      finalShown: f.finalShown,
      finalTotals: f.finalShown ? [fastTotal(f, 0), fastTotal(f, 1)] : null,
      board: boardPrompt
        ? {
            prompt: boardPrompt.prompt,
            answers: [...boardPrompt.answers].sort((a, b) => b.points - a.points),
          }
        : null,
    };
  }

  function view(role) {
    return {
      role,
      roomCode: state.roomCode,
      showName: state.show?.name ?? null,
      rounds: state.show?.rounds.map((r) => ({ id: r.id, type: r.type, title: r.title })) ?? [],
      roundIndex: state.roundIndex,
      players: publicPlayers(),
      buzz: {
        open: state.buzz.open,
        winnerId: state.buzz.winnerId,
        order: state.buzz.order.map((o) => ({ ...o })),
        lockedOut: [...state.buzz.lockedOut],
      },
      hidden: state.hidden,
      testCard: state.testCard,
      showQr: Boolean(state.showQr),
      finished: state.finished,
      // Filled in only once the host has finished the game. They follow the live scores, so a
      // correction made on the winner screen is reflected straight away.
      winners: state.finished ? winnerIds() : [],
      standings: state.finished ? standings() : [],
      timer: timerView(),
      round: roundView(role),
    };
  }

  return {
    get state() {
      return state;
    },

    loadShow(show, { resetScores = true } = {}) {
      return run(() => {
        state.show = structuredClone(show);
        state.show.rounds = finaleLast(state.show.rounds); // the finale is always last
        const last = state.showsUsed.at(-1);
        if (!last || last.id !== (show.id ?? null)) {
          state.showsUsed.push({
            id: show.id ?? null,
            name: show.name,
            rounds: state.show.rounds.map((r) => r.title),
            at: Date.now(),
          });
        }
        if (resetScores) actions['game.reset']();
        else {
          if (state.roundIndex >= show.rounds.length) state.roundIndex = -1;
          resetStage();
        }
      });
    },

    host(type, payload = {}) {
      return run(() => {
        if (!Object.hasOwn(actions, type)) fail('Unknown action.');
        return actions[type](payload ?? {});
      });
    },

    join({ name, signature, roomCode } = {}) {
      return run(() => {
        if (String(roomCode ?? '').trim() !== state.roomCode) {
          fail('Wrong room code. Check the big screen.');
        }
        if (state.players.length >= MAX_PLAYERS) fail('The game is full.');
        const clean = cleanName(name);
        if (state.players.some((p) => p.name.toLowerCase() === clean.toLowerCase())) {
          fail('That name is taken. Pick another one.');
        }
        const p = {
          id: id('p'),
          token: randomBytes(24).toString('hex'),
          name: clean,
          signature: cleanSignature(signature),
          signatureVersion: 1,
          score: 0,
          connected: true,
        };
        state.players.push(p);
        fx.push('join');
        return { playerId: p.id, token: p.token };
      });
    },

    findByToken: (token) =>
      typeof token === 'string' && token
        ? state.players.find((p) => p.token === token || p.tokens?.includes(token))
        : undefined,

    setSignature(playerId, signature) {
      return run(() => {
        const p = player(playerId);
        p.signature = cleanSignature(signature);
        p.signatureVersion += 1;
      });
    },

    setConnected(playerId, connected) {
      const p = findPlayer(playerId);
      if (p) p.connected = connected;
    },

    leave(playerId) {
      return run(() => removePlayer(player(playerId).id));
    },

    /** First press to arrive at the server wins. Later presses are timed against it. */
    buzz(playerId) {
      return run(() => {
        player(playerId);
        const b = state.buzz;
        const at = now();
        if (b.lockedOut.includes(playerId)) return { result: 'locked', changed: false };
        if (b.winnerId) {
          const fresh = at - b.winnerAt < 5000 && !b.order.some((o) => o.playerId === playerId);
          if (fresh) b.order.push({ playerId, ms: Math.round((at - b.winnerAt) * 10) / 10 });
          return { result: b.winnerId === playerId ? 'won' : 'late', changed: fresh };
        }
        if (!b.open) return { result: 'closed', changed: false };
        // A reveal or countdown that already ran out is settled before freezing.
        const r = round();
        pauseSilhouette();
        pauseTimer();
        pauseAudio();
        Object.assign(b, {
          open: false,
          winnerId: playerId,
          winnerAt: at,
          order: [{ playerId, ms: 0 }],
        });
        // Freeze the picture reveal (and the disappear timer) at this exact moment.
        if (r?.type === 'board' && state.question && !state.question.answerRevealed) {
          state.question.frozenMs = Math.round(tileTime(state.question));
        }
        if (r && r.hideOnBuzz !== false && withinGrace(r)) {
          const revealed =
            r.type === 'board'
              ? state.question?.answerRevealed
              : r.type === 'silhouette' && silState(r).answerRevealed;
          if (!revealed) state.hidden = true;
        }
        fx.push('buzz');
        return { result: 'won', changed: true };
      });
    },

    /** A contestant's private wager. Nobody else sees the amount until the host reveals it. */
    submitWager(playerId, { amount } = {}) {
      return run(() => {
        const p = player(playerId);
        const r = roundOf('wager');
        const w = wagerState(r);
        if (w.phase !== 'wagering') fail('Wagers are not open right now.');
        const n = int(amount, 'Wager');
        const max = wagerMax(p);
        if (n < 0 || n > max) fail(`Wager between 0 and ${max}.`);
        w.wagers[p.id] = { amount: n };
        w.drafts[p.id] = n;
      });
    },
    /** The amount currently typed on a phone. It is locked in automatically when the host moves on. */
    draftWager(playerId, { amount } = {}) {
      return run(() => {
        const p = player(playerId);
        const w = wagerState(roundOf('wager'));
        if (w.phase !== 'wagering') return { changed: false };
        const n = Math.round(Number(amount));
        if (!Number.isFinite(n)) return { changed: false };
        w.drafts[p.id] = Math.max(0, Math.min(wagerMax(p), n));
        return undefined;
      });
    },
    /** High Roller: the chosen contestant sets (and optionally locks) their own wager from their phone. */
    playerRisk(playerId, { amount, lock, unlock } = {}) {
      return run(() => {
        const p = player(playerId);
        const q = riskQuestion();
        if (q.risk.phase !== 'wager') fail('No wager is being taken right now.');
        if (q.risk.playerId !== p.id) fail('This High Roller wager is not yours.');
        // "Lock in" on the phone only tells the host the wager is final. The host reveals the question.
        if (unlock) {
          q.risk.playerLocked = false;
          return;
        }
        if (q.risk.playerLocked) fail('Your wager is locked in. Tap "Change wager" to edit it.');
        if (amount !== undefined && amount !== null) setRiskDraft(q, amount);
        if (lock) {
          if (q.risk.draft === null || q.risk.draft === undefined) fail('Enter a wager first (0 is allowed).');
          q.risk.playerLocked = true;
        }
      });
    },
    submitDrawing(playerId, { drawing } = {}) {
      return run(() => {
        const p = player(playerId);
        const w = wagerState(roundOf('wager'));
        if (w.phase !== 'drawing') fail('Drawing is not open right now.');
        if (typeof drawing !== 'string' || drawing.length > MAX_DRAWING_CHARS) fail('That drawing is too large.');
        if (w.locked[p.id]) fail('Your drawing is locked in. Tap "Change drawing" to edit it.');
        w.drawings[p.id] = cleanSignature(drawing);
      });
    },
    /** A contestant says they are done drawing (or wants to change it again). The host still decides what is shown. */
    lockDrawing(playerId, { locked = true } = {}) {
      return run(() => {
        const p = player(playerId);
        const w = wagerState(roundOf('wager'));
        if (w.phase !== 'drawing') fail('Drawing is not open right now.');
        if (locked) w.locked[p.id] = true;
        else delete w.locked[p.id];
      });
    },

    /** Final standings and full point history, for saving and sharing. */
    summary() {
      const players = [...state.players]
        .sort((a, b) => b.score - a.score)
        .map((p, i) => ({ rank: i + 1, name: p.name, score: p.score, finale: state.finale[p.id] ?? 0 }));
      // Only a finished game has winners. A save made mid-game lists scores but names nobody.
      const top = new Set(state.finished ? winnerIds() : []);
      return {
        roomCode: state.roomCode,
        showName: state.show?.name ?? null,
        boards: state.showsUsed.map((x) => ({ ...x })),
        players,
        // Added in v2. Older saved games simply do not have these two fields.
        finishedAt: state.finished?.at ?? null,
        winners: state.players.filter((p) => top.has(p.id)).map((p) => ({ name: p.name, score: p.score })),
        // Added in v2.0.8. The finale is a separate tally; older saved games do not have it.
        finale: state.players.filter((p) => state.finale[p.id]).map((p) => ({ name: p.name, points: state.finale[p.id] })),
        finaleLedger: state.finaleLedger.map(({ at, playerName, delta, balance, label }) => ({ at, playerName, delta, balance, label })),
        ledger: state.ledger.map(({ at, playerName, delta, balance, label, kind }) => ({ at, playerName, delta, balance, label, kind })),
      };
    },

    /** Settles anything whose time is up. */
    tick() {
      fx = [];
      let changed = false;
      const t = state.timer;
      if (t.running && now() >= t.endsAt - 1) {
        Object.assign(t, { running: false, remainingMs: 0, expired: true });
        fx.push('timeup');
        changed = true;
      }
      const r = round();
      if (r?.type === 'silhouette') {
        const s = silState(r);
        if (s.status === 'running' && silElapsed(r, s) >= r.durationSec * 1000 - 1) {
          Object.assign(s, { status: 'revealed', elapsedMs: r.durationSec * 1000 });
          changed = true;
        }
      }
      return { changed, fx };
    },

    /** Milliseconds until tick() next has work to do, or null. */
    nextDeadline() {
      const waits = [];
      if (state.timer.running) waits.push(state.timer.endsAt - now());
      const r = round();
      if (r?.type === 'silhouette') {
        const s = silState(r);
        if (s.status === 'running') waits.push(r.durationSec * 1000 - silElapsed(r, s));
      }
      return waits.length ? Math.max(0, Math.min(...waits)) : null;
    },

    screenView: () => view('screen'),

    playBase: () => view('play'),
    /** One phone's view of `base`, with anything that player must not see removed. */
    playView(base, playerId) {
      const p = findPlayer(playerId);
      if (!p) return { ...base, me: null };
      let shown = base.round;
      // The waiting finalist must not preview the fast money prompts.
      if (shown?.type === 'fastmoney' && shown.finalists[1 - shown.active] === p.id) {
        shown = { ...shown, prompt: null, board: null, waiting: true };
      }
      const me = { id: p.id };
      const r = round();
      const rq = r?.type === 'board' ? state.question?.risk : null;
      if (rq && rq.phase === 'wager' && rq.playerId === p.id) me.risk = { max: riskMax(p), draft: rq.draft, locked: Boolean(rq.playerLocked) };
      if (r?.type === 'wager') {
        const w = wagerState(r);
        me.wager = {
          phase: w.phase,
          max: wagerMax(p),
          amount: w.wagers[p.id]?.amount ?? null,
          drawn: Boolean(w.drawings[p.id]),
          locked: Boolean(w.locked[p.id]),
          drawing: w.drawings[p.id] || null, // their own, so they still see it after the lock
        };
      }
      return { ...base, round: shown, me };
    },

    hostView() {
      return {
        ...view('host'),
        role: 'host',
        show: state.show,
        used: state.used,
        resolved: state.resolved,
        question: state.question,
        activeItem: activeItem(),
        fastData: round()?.type === 'fastmoney' ? fastState(round()) : null,
        ledger: state.ledger,
        finale: { ...state.finale },
        finaleLedger: state.finaleLedger,
        merged: state.merged,
      };
    },
  };
}
