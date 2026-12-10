// A tiny in-memory file system with write-through persistence.
// Cloudflare Workers have no disk. The server modules (accounts, templates, history, prompt sets) only use
// a handful of `node:fs` calls on small JSON files, so wrangler aliases `node:fs` to worker/fs-shim.js, which
// forwards to one of these. Everything is kept in memory (fast, and sync calls work) and every change is
// also reported to `persist(op, path, value)` so the Durable Object can save it.
import { posix } from 'node:path';

const norm = (p) => posix.normalize(String(p)).replace(/\/+$/, '') || '/';
const enoent = (p, call) => Object.assign(new Error(`ENOENT: no such file or directory, ${call} '${p}'`), { code: 'ENOENT' });
const text = (v) => (typeof v === 'string' ? v : new TextDecoder().decode(v));
const bytes = (v) => (typeof v === 'string' ? new TextEncoder().encode(v) : v);

export function createVfs({ persist = () => {}, initial = new Map() } = {}) {
  const files = new Map(initial); // path -> string | Uint8Array
  const save = (op, p, v) => {
    try {
      const r = persist(op, p, v);
      if (r && typeof r.catch === 'function') r.catch((e) => console.error('vfs persist failed', p, e?.message));
    } catch (e) {
      console.error('vfs persist failed', p, e?.message);
    }
  };
  const read = (p, enc, call = 'open') => {
    const key = norm(p);
    if (!files.has(key)) throw enoent(p, call);
    const v = files.get(key);
    return enc ? text(v) : bytes(v);
  };
  const write = (p, data) => {
    const key = norm(p);
    const value = typeof data === 'string' || data instanceof Uint8Array ? data : String(data);
    files.set(key, value);
    save('set', key, value);
  };
  const remove = (p) => {
    const key = norm(p);
    if (!files.has(key)) throw enoent(p, 'unlink');
    files.delete(key);
    save('delete', key);
  };
  const move = (from, to) => {
    const a = norm(from);
    if (!files.has(a)) throw enoent(from, 'rename');
    const value = files.get(a);
    files.delete(a);
    save('delete', a);
    write(to, value);
  };
  const list = (dir) => {
    const base = norm(dir);
    const prefix = base === '/' ? '/' : `${base}/`;
    const names = new Set();
    for (const key of files.keys()) if (key.startsWith(prefix)) names.add(key.slice(prefix.length).split('/')[0]);
    return [...names];
  };
  const has = (p) => files.has(norm(p));
  return {
    files,
    sync: {
      readFileSync: (p, enc) => read(p, enc),
      writeFileSync: (p, d) => write(p, d),
      renameSync: move,
      existsSync: (p) => has(p) || list(p).length > 0,
      mkdirSync: () => undefined,
      readdirSync: (d) => list(d),
      unlinkSync: remove,
    },
    promises: {
      readFile: async (p, enc) => read(p, typeof enc === 'string' ? enc : enc?.encoding),
      writeFile: async (p, d) => write(p, d),
      rename: async (a, b) => move(a, b),
      readdir: async (d) => list(d),
      unlink: async (p) => remove(p),
      mkdir: async () => undefined,
      access: async (p) => {
        if (!has(p) && !list(p).length) throw enoent(p, 'access');
      },
    },
  };
}
