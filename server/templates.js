// Show templates are plain JSON files in /games. Everything coming from the
// editor is normalised here, so a hand-edited or half-finished file still loads.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { finaleLast, CARDS } from './engine.js';

const CARD_KEYS = CARDS.filter((c) => c !== 'none');

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
const IMAGE_PATTERN = /^\/uploads\/[A-Za-z0-9_-]+\.(png|jpg|jpeg|gif|webp)$/;
export const ROUND_TYPES = ['board', 'silhouette', 'fastmoney', 'wager'];
export const SCHEMA_VERSION = 2;
const DEFAULT_STEPS = [10, 20, 30, 40, 50, 60, 70, 80, 90, 100];

const uid = (prefix) => `${prefix}_${randomBytes(5).toString('hex')}`;
const text = (value, max = 600, fallback = '') =>
  typeof value === 'string' ? value.slice(0, max) : fallback;
const num = (value, min, max, fallback) => {
  const n = Number(value);
  return value !== '' && value !== null && Number.isFinite(n)
    ? Math.min(max, Math.max(min, Math.round(n)))
    : fallback;
};
const AUDIO_PATTERN = /^\/uploads\/[A-Za-z0-9_-]+\.(mp3|wav|ogg|m4a|flac|webm)$/;
const image = (value) => (typeof value === 'string' && IMAGE_PATTERN.test(value) ? value : '');
const audio = (value) => (typeof value === 'string' && AUDIO_PATTERN.test(value) ? value : '');
const list = (value, max) => (Array.isArray(value) ? value.slice(0, max) : []);

/**
 * Picture reveal for a tile: fade up over a timer, or step through percentages.
 * style 'opacity' (default) fades from faint to solid and works with any picture;
 * style 'silhouette' goes from a black shape to full colour and needs a transparent PNG.
 * startPct is how visible the picture is at the start of a fade (0 = invisible).
 */
function imageReveal(value) {
  const v = value ?? {};
  const mode = ['fade', 'steps'].includes(v.mode) ? v.mode : 'none';
  const steps = [...new Set(list(v.steps, 20).map((n) => num(n, 1, 100, NaN)).filter(Number.isFinite))].sort((a, b) => a - b);
  return {
    mode,
    style: v.style === 'silhouette' ? 'silhouette' : 'opacity',
    startPct: num(v.startPct, 0, 95, 0),
    durationSec: num(v.durationSec, 1, 600, 20),
    stepSec: num(v.stepSec, 1, 120, 5),
    steps: steps.length ? steps : DEFAULT_STEPS,
  };
}

export function normalizeTemplate(input = {}) {
  // Ids must be unique: used tiles and awarded questions are tracked by them.
  const seen = new Set();
  const keepId = (value, prefix) => {
    const ok = typeof value === 'string' && /^[\w-]{1,64}$/.test(value) && !seen.has(value);
    const result = ok ? value : uid(prefix);
    seen.add(result);
    return result;
  };
  const settings = input.settings ?? {};

  const rounds = list(input.rounds, 20)
    .filter((r) => ROUND_TYPES.includes(r?.type))
    .map((r) => {
      const base = {
        id: keepId(r.id, 'r'),
        type: r.type,
        title: text(r.title, 60) || 'Untitled round',
        hideOnBuzz: r.hideOnBuzz !== false,
      };
      if (r.type === 'board') {
        const rows = num(list(r.values, 10).length, 1, 10, 1);
        const values = Array.from({ length: rows }, (_, i) =>
          num(r.values?.[i], 0, 1_000_000, (i + 1) * 100),
        );
        return {
          ...base,
          values,
          disappearDelaySec: num(r.disappearDelaySec, 0, 600, 6),
          categories: list(r.categories, 8).map((c) => ({
            id: keepId(c?.id, 'c'),
            title: text(c?.title, 60),
            clues: values.map((_, i) => {
              const clue = c?.clues?.[i] ?? {};
              return {
                id: keepId(clue.id, 'q'),
                question: text(clue.question),
                answer: text(clue.answer),
                notes: text(clue.notes),
                image: image(clue.image),
                // An audio clip: plays on the big screen when the host presses play (older shows have none).
                audio: audio(clue.audio),
                // Backwards compatible: boards saved before v2 keep the default (on).
                disappearOnBuzz: clue.disappearOnBuzz !== false,
                // Older shows have no such field: the tile keeps its normal value (off).
                // `card` is the special-tile type (none, double, steal, shield, risk). Older shows only have
                // `doubleScore`, which still means the 2x card; both fields stay in step.
                card: CARD_KEYS.includes(clue.card) ? clue.card : clue.doubleScore === true ? 'double' : 'none',
                doubleScore: (CARD_KEYS.includes(clue.card) ? clue.card : clue.doubleScore === true ? 'double' : 'none') === 'double',
                imageReveal: imageReveal(clue.imageReveal),
              };
            }),
          })),
        };
      }
      if (r.type === 'silhouette') {
        return {
          ...base,
          durationSec: num(r.durationSec, 3, 600, 20),
          mode: r.mode === 'opacity' ? 'opacity' : 'silhouette',
          points: num(r.points, 0, 1_000_000, 300),
          items: list(r.items, 50).map((item) => ({
            id: keepId(item?.id, 's'),
            image: image(item?.image),
            prompt: text(item?.prompt, 200),
            answer: text(item?.answer, 200),
            notes: text(item?.notes),
          })),
        };
      }
      if (r.type === 'wager') {
        return {
          ...base,
          category: text(r.category, 60),
          prompt: text(r.prompt),
          answer: text(r.answer, 200),
          notes: text(r.notes),
          image: image(r.image),
          drawing: r.drawing !== false,
        };
      }
      return {
        ...base,
        timerSec: num(r.timerSec, 5, 300, 25),
        goal: num(r.goal, 1, 100_000, 200),
        scoring: r.scoring === 'team' ? 'team' : 'versus',
        allowDuplicates: Boolean(r.allowDuplicates),
        prompts: list(r.prompts, 15).map((p) => ({
          id: keepId(p?.id, 'f'),
          prompt: text(p?.prompt, 300),
          notes: text(p?.notes),
          answers: list(p?.answers, 12).map((a) => ({
            text: text(a?.text, 80),
            points: num(a?.points, 0, 100, 0),
          })),
        })),
      };
    });

  return {
    id: ID_PATTERN.test(input.id ?? '') ? input.id : undefined,
    name: text(input.name, 80).trim() || 'Untitled show',
    updatedAt: input.updatedAt ?? null,
    schema: SCHEMA_VERSION,
    // Who made this show, and whether other people may copy it. Never trusted from the browser.
    ownerId: text(input.ownerId, 64),
    shareable: input.shareable !== false,
    settings: {
      deductOnWrong: settings.deductOnWrong !== false,
      autoOpenBuzzers: settings.autoOpenBuzzers !== false,
    },
    // The Fast Meowney Finale is always last. This only reorders in memory; a file on disk changes
    // only when someone saves it on purpose.
    rounds: finaleLast(rounds),
  };
}

export function createTemplateStore(directory) {
  const fileFor = (id) => {
    if (!ID_PATTERN.test(id)) return null;
    return path.join(directory, `${id}.json`);
  };
  const slug = (name) =>
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 40) || 'show';

  async function get(id) {
    const file = fileFor(id);
    if (!file) return null;
    try {
      // Strip a byte-order mark: some Windows editors add one.
      const raw = (await fs.readFile(file, 'utf8')).replace(/^﻿/, '');
      return { ...normalizeTemplate(JSON.parse(raw)), id };
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw new Error(`games/${id}.json could not be read: ${error.message}`);
    }
  }

  async function write(template) {
    await fs.mkdir(directory, { recursive: true });
    const file = fileFor(template.id);
    const temp = `${file}.tmp`;
    await fs.writeFile(temp, `${JSON.stringify(template, null, 2)}\n`);
    await fs.rename(temp, file);
    return template;
  }

  return {
    get,
    async list() {
      await fs.mkdir(directory, { recursive: true });
      const files = (await fs.readdir(directory)).filter((f) => f.endsWith('.json'));
      const results = await Promise.all(
        files.map(async (f) => {
          const id = f.slice(0, -5);
          try {
            const t = await get(id);
            if (!t) return null;
            return {
              id,
              name: t.name,
              ownerId: t.ownerId,
              shareable: t.shareable,
              updatedAt: t.updatedAt,
              rounds: t.rounds.map((r) => ({ type: r.type, title: r.title })),
            };
          } catch (error) {
            return { id, name: id, rounds: [], error: error.message };
          }
        }),
      );
      return results.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
    },
    create(input, ownerId = '') {
      const t = normalizeTemplate({ ...input, ownerId, shareable: input.shareable === true });
      t.id = `${slug(t.name)}-${randomBytes(3).toString('hex')}`;
      t.updatedAt = new Date().toISOString();
      return write(t);
    },
    /** Saves over an existing show. Ownership stays as stored; the browser cannot change it. */
    async save(id, input) {
      const existing = await get(id).catch(() => null);
      if (!existing) return null;
      return write({
        ...normalizeTemplate({ ...input, ownerId: existing.ownerId }),
        id,
        updatedAt: new Date().toISOString(),
      });
    },
    /** A private, editable copy owned by `ownerId`. Image links are shared, never mutated. */
    async duplicate(id, ownerId = '') {
      const source = await get(id);
      if (!source) return null;
      return this.create({ ...source, name: `${source.name} (copy)`.slice(0, 80), shareable: false }, ownerId);
    },
    async remove(id) {
      const file = fileFor(id);
      if (!file) return false;
      try {
        await fs.unlink(file);
        return true;
      } catch (error) {
        if (error.code === 'ENOENT') return false;
        throw error;
      }
    },
  };
}
