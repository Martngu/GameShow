// Custom prompt sets: a person's own library of Fast Money prompts (question + survey answers).
// They are plain JSON files in data/prompt-sets, outside the code, so an update never touches
// them. The bundled starter pack (public/data/gameshowguy-6-answers.json) is read-only: copying
// it into a set creates a NEW file here and never changes the pack.
// Like shows and saved games, a file is only ever written by an explicit save, never when loaded.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/;
export const SET_SCHEMA = 1;
export const MAX_PROMPTS_PER_SET = 300;

const uid = (prefix) => `${prefix}_${randomBytes(5).toString('hex')}`;
const text = (value, max, fallback = '') => (typeof value === 'string' ? value.slice(0, max) : fallback);
const points = (value) => {
  const n = Number(value);
  return value !== '' && value !== null && Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : 0;
};

/**
 * Cleans anything coming from the editor or a hand-edited file. The limits match
 * the Fast Money round in templates.js, so a prompt can move between a set and a show unchanged.
 */
export function normalizePromptSet(input = {}) {
  const seen = new Set();
  const keepId = (value) => {
    const ok = typeof value === 'string' && /^[\w-]{1,64}$/.test(value) && !seen.has(value);
    const result = ok ? value : uid('f');
    seen.add(result);
    return result;
  };
  const prompts = (Array.isArray(input.prompts) ? input.prompts : []).slice(0, MAX_PROMPTS_PER_SET).map((p) => ({
    id: keepId(p?.id),
    prompt: text(p?.prompt, 300),
    notes: text(p?.notes, 600),
    answers: (Array.isArray(p?.answers) ? p.answers : []).slice(0, 12).map((a) => ({
      text: text(a?.text, 80),
      points: points(a?.points),
    })),
  }));
  return {
    id: ID_PATTERN.test(input.id ?? '') ? input.id : undefined,
    name: text(input.name, 80).trim() || 'Untitled set',
    schema: SET_SCHEMA,
    // Who made this set. Never trusted from the browser.
    ownerId: text(input.ownerId, 64),
    // Where a set started, e.g. { pack: 'gameshowguy-6-answers' }. Information only.
    origin: text(input.origin, 80),
    updatedAt: input.updatedAt ?? null,
    prompts,
  };
}

export function createPromptSetStore(directory) {
  const fileFor = (id) => (ID_PATTERN.test(id) ? path.join(directory, `${id}.json`) : null);
  const slug = (name) =>
    name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'set';

  async function get(id) {
    const file = fileFor(id);
    if (!file) return null;
    try {
      const raw = (await fs.readFile(file, 'utf8')).replace(/^\uFEFF/, '');
      return { ...normalizePromptSet(JSON.parse(raw)), id };
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw new Error(`data/prompt-sets/${id}.json could not be read: ${error.message}`);
    }
  }

  async function write(set) {
    await fs.mkdir(directory, { recursive: true });
    const file = fileFor(set.id);
    const temp = `${file}.tmp`;
    await fs.writeFile(temp, `${JSON.stringify(set, null, 2)}\n`);
    await fs.rename(temp, file);
    return set;
  }

  return {
    get,
    /** Sets this person may see: their own, or all of them for the administrator. */
    async list({ ownerId = '', admin = false } = {}) {
      await fs.mkdir(directory, { recursive: true });
      const files = (await fs.readdir(directory)).filter((f) => f.endsWith('.json'));
      const sets = await Promise.all(
        files.map(async (f) => {
          const id = f.slice(0, -5);
          try {
            const s = await get(id);
            if (!s || !(admin || (ownerId && s.ownerId === ownerId))) return null;
            return { id, name: s.name, ownerId: s.ownerId, origin: s.origin, updatedAt: s.updatedAt, count: s.prompts.length };
          } catch (error) {
            // A damaged file is reported, never deleted or rewritten.
            return admin ? { id, name: id, count: 0, error: error.message } : null;
          }
        }),
      );
      return sets.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
    },
    create(input, ownerId = '') {
      const set = normalizePromptSet({ ...input, ownerId, id: undefined });
      set.id = `${slug(set.name)}-${randomBytes(3).toString('hex')}`;
      set.updatedAt = new Date().toISOString();
      return write(set);
    },
    /** Saves over an existing set. Ownership stays as stored. */
    async save(id, input) {
      const existing = await get(id).catch(() => null);
      if (!existing) return null;
      return write({
        ...normalizePromptSet({ ...input, ownerId: existing.ownerId, origin: existing.origin }),
        id,
        updatedAt: new Date().toISOString(),
      });
    },
    async duplicate(id, ownerId = '') {
      const source = await get(id);
      if (!source) return null;
      return this.create({ ...source, name: `${source.name} (copy)`.slice(0, 80), origin: source.origin }, ownerId);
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
