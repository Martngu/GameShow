// Pictures and audio are too big (up to 15 MB) for one Durable Object storage value (about 2 MB), so each
// file is stored as 1 MB chunks under `up:<name>:<n>` plus a small `up:<name>:meta` record.
const CHUNK = 1024 * 1024;

export function createUploadStore(storage) {
  return {
    async put(name, data) {
      const buf = data instanceof Uint8Array ? data : new Uint8Array(data);
      const count = Math.max(1, Math.ceil(buf.length / CHUNK));
      const entries = { [`up:${name}:meta`]: { size: buf.length, count } };
      for (let i = 0; i < count; i++) entries[`up:${name}:${i}`] = buf.slice(i * CHUNK, (i + 1) * CHUNK);
      await storage.put(entries); // DO storage accepts up to 128 keys per put
    },
    async get(name) {
      const meta = await storage.get(`up:${name}:meta`);
      if (!meta) return null;
      const out = new Uint8Array(meta.size);
      for (let i = 0; i < meta.count; i++) {
        const part = await storage.get(`up:${name}:${i}`);
        out.set(part, i * CHUNK);
      }
      return out;
    },
    async remove(name) {
      const meta = await storage.get(`up:${name}:meta`);
      if (!meta) return;
      await storage.delete([`up:${name}:meta`, ...Array.from({ length: meta.count }, (_, i) => `up:${name}:${i}`)]);
    },
  };
}
