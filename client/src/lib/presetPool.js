// The "gameshow" preset list: public/data/gameshowguy-7-answers.json (read-only, 7 answers per prompt).
// Prompts are always copied into a show with new ids; the file itself is never changed.
import { api } from './api.js';
import { newId } from './storage.js';
import { toEditorPrompts } from './importPrompts.js';

let cached = null;

/** Loads the preset list once per page. Resolves to an array of { prompt, answers }. */
export function loadPresetPool() {
  cached ??= api.presetPack().then((file) => {
    const pool = (file?.prompts ?? []).filter((p) => p?.prompt && Array.isArray(p.answers) && p.answers.length);
    if (!pool.length) throw new Error('The preset list is empty.');
    return pool;
  }).catch((error) => {
    cached = null; // try again next time
    throw error;
  });
  return cached;
}

const same = (a, b) => String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

/** `count` random prompts from `pool`, none whose question is in `avoid`, shaped for the editor. */
export function pickRandomPrompts(pool, count, avoid = [], random = Math.random) {
  const free = pool.filter((p) => !avoid.some((q) => same(p.prompt, q)));
  const source = free.length >= count ? free : pool;
  const copy = [...source];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return toEditorPrompts(copy.slice(0, count), () => newId('f'));
}
