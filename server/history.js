// Saved games are plain JSON files in data/history. They are only ever added to,
// never overwritten by an update, so past results survive new versions.
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const TOKEN = /^[a-f0-9]{12,48}$/;

export function createHistoryStore(directory) {
  const fileFor = (id) => (ID.test(id) ? path.join(directory, `${id}.json`) : null);

  async function readAll() {
    await fs.mkdir(directory, { recursive: true });
    const files = (await fs.readdir(directory)).filter((f) => f.endsWith('.json'));
    const records = await Promise.all(
      files.map((f) => fs.readFile(path.join(directory, f), 'utf8').then(JSON.parse).catch(() => null)),
    );
    return records.filter(Boolean);
  }
  const publicShape = ({ ownerId, ...rest }) => rest;

  return {
    async save(summary, { ownerId = '' } = {}) {
      await fs.mkdir(directory, { recursive: true });
      const record = {
        id: `g-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`,
        savedAt: new Date().toISOString(),
        ownerId,
        shareToken: randomBytes(9).toString('hex'),
        ...summary,
      };
      const file = fileFor(record.id);
      await fs.writeFile(`${file}.tmp`, `${JSON.stringify(record, null, 2)}\n`);
      await fs.rename(`${file}.tmp`, file);
      return record;
    },
    /** Saved games a person may see: their own, or all of them for the admin. */
    async list({ ownerId = '', admin = false } = {}) {
      const all = await readAll();
      return all
        .filter((r) => admin || (ownerId && r.ownerId === ownerId))
        .sort((a, b) => String(b.savedAt).localeCompare(String(a.savedAt)))
        .map((r) => ({ ...r, ledger: undefined, events: r.ledger?.length ?? 0 }))
        .map(publicShape);
    },
    async get(id, { ownerId = '', admin = false } = {}) {
      const file = fileFor(id);
      if (!file) return null;
      const record = await fs.readFile(file, 'utf8').then(JSON.parse).catch(() => null);
      if (!record) return null;
      return admin || (ownerId && record.ownerId === ownerId) ? record : null;
    },
    async byShareToken(token) {
      if (!TOKEN.test(token ?? '')) return null;
      const record = (await readAll()).find((r) => r.shareToken === token);
      return record ? publicShape(record) : null;
    },
    async remove(id, access) {
      if (!(await this.get(id, access))) return false;
      await fs.unlink(fileFor(id));
      return true;
    },
    /** Keeps the single game the v1 server had in data/session.json. Runs once. */
    async importLegacy(sessionFile) {
      const marker = path.join(directory, '.legacy-imported');
      await fs.mkdir(directory, { recursive: true });
      try {
        await fs.access(marker);
        return false;
      } catch {
        /* not imported yet */
      }
      let session = null;
      try {
        session = JSON.parse(await fs.readFile(sessionFile, 'utf8'));
      } catch {
        /* nothing to import */
      }
      await fs.writeFile(marker, new Date().toISOString());
      if (!session?.ledger?.length) return false;
      const players = [...(session.players ?? [])].sort((a, b) => b.score - a.score).map((p, i) => ({ rank: i + 1, name: p.name, score: p.score }));
      const record = {
        id: 'legacy-session',
        savedAt: new Date().toISOString(),
        ownerId: '', // visible to the admin
        shareToken: randomBytes(9).toString('hex'),
        legacy: true,
        roomCode: session.roomCode ?? '',
        showName: session.show?.name ?? null,
        boards: session.show ? [{ id: null, name: session.show.name, rounds: session.show.rounds.map((r) => r.title) }] : [],
        players,
        ledger: session.ledger.map(({ at, playerName, delta, balance, label, kind }) => ({ at, playerName, delta, balance, label, kind })),
      };
      await fs.writeFile(fileFor(record.id), `${JSON.stringify(record, null, 2)}\n`);
      return true;
    },
  };
}
