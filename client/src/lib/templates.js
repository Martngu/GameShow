import { newId } from './storage.js';

// Rounds that can still be added from the menu. "Who's That?" is retired in favour of a picture on a board tile
// (faint-to-solid or silhouette reveal), but shows that already contain one keep working and stay editable.
export const ADDABLE_ROUNDS = ['board', 'fastmoney', 'wager'];

export const ROUND_KINDS = {
  board: 'Money board',
  silhouette: "Who's That? reveal",
  fastmoney: 'Fast meowney finale',
  wager: 'Wager and draw',
};

export const blankReveal = () => ({ mode: 'none', style: 'opacity', startPct: 0, durationSec: 20, stepSec: 5, steps: [10, 20, 30, 40, 50, 60, 70, 80, 90, 100] });
export const blankClue = () => ({
  id: newId('q'),
  question: '',
  answer: '',
  notes: '',
  image: '',
  audio: '',
  disappearOnBuzz: true,
  doubleScore: false,
  imageReveal: blankReveal(),
});
export const blankCategory = (rows, n) => ({
  id: newId('c'),
  title: `Category ${n}`,
  clues: Array.from({ length: rows }, blankClue),
});
/**
 * Swaps two tiles of a board round (question, answer, notes, picture, flags and all) so nothing is lost.
 * `from` and `to` are { c, row }. Mutates the round it is given (call it inside `update`). Returns true if anything moved.
 */
export function swapClues(round, from, to) {
  const a = round.categories?.[from.c]?.clues;
  const b = round.categories?.[to.c]?.clues;
  if (!a || !b || !a[from.row] || !b[to.row]) return false;
  if (from.c === to.c && from.row === to.row) return false;
  [a[from.row], b[to.row]] = [b[to.row], a[from.row]];
  return true;
}
export const blankItem = () => ({ id: newId('s'), image: '', prompt: "Who's that?", answer: '', notes: '' });
export const blankPrompt = () => ({
  id: newId('f'),
  prompt: '',
  notes: '',
  answers: [40, 25, 15, 10, 5].map((points) => ({ text: '', points })),
});

export function blankRound(type) {
  const base = { id: newId('r'), type, title: ROUND_KINDS[type], hideOnBuzz: true };
  if (type === 'board') {
    const values = [100, 200, 300, 400, 500];
    return { ...base, values, disappearDelaySec: 6, categories: [1, 2, 3, 4, 5].map((n) => blankCategory(values.length, n)) };
  }
  if (type === 'wager') {
    return { ...base, category: 'Final wager', prompt: '', answer: '', notes: '', image: '', drawing: true };
  }
  if (type === 'silhouette') {
    return { ...base, durationSec: 20, mode: 'silhouette', points: 300, items: [blankItem()] };
  }
  return { ...base, timerSec: 25, goal: 200, scoring: 'versus', allowDuplicates: false, prompts: [1, 2, 3, 4, 5].map(blankPrompt) };
}

/** A copy of a round with new ids, so the two never share played tiles. */
export function copyRound(round) {
  const copy = structuredClone(round);
  copy.id = newId('r');
  copy.title = `${copy.title} (copy)`.slice(0, 60);
  copy.categories?.forEach((c) => {
    c.id = newId('c');
    c.clues.forEach((q) => (q.id = newId('q')));
  });
  copy.items?.forEach((i) => (i.id = newId('s')));
  copy.prompts?.forEach((p) => (p.id = newId('f')));
  return copy;
}

export const move = (list, from, by) => {
  const to = from + by;
  if (to < 0 || to >= list.length) return;
  [list[from], list[to]] = [list[to], list[from]];
};

const isFinale = (r) => r?.type === 'fastmoney';
/** The Fast Meowney Finale is always the last round. Mirrors server finaleLast. */
export const finaleLast = (rounds) => [...rounds.filter((r) => !isFinale(r)), ...rounds.filter(isFinale)];
/** Adds a round: the finale goes at the end, anything else goes just before the first finale. Returns its index. */
export function addRound(rounds, round) {
  const firstFinale = rounds.findIndex(isFinale);
  const at = isFinale(round) || firstFinale < 0 ? rounds.length : firstFinale;
  rounds.splice(at, 0, round);
  return at;
}
/** Moving is blocked when it would put a round after the finale, or the finale before another round. */
export function canMove(rounds, from, by) {
  const to = from + by;
  if (to < 0 || to >= rounds.length) return false;
  return isFinale(rounds[from]) === isFinale(rounds[to]);
}
