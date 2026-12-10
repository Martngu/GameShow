// Many groups can host at once: each room has its own game engine, its own
// 4-digit code, and its own keys. Rooms live in memory only and are thrown away
// when the host closes them or nobody has done anything for an hour (the host can change
// this). The host is warned 2 minutes before that happens and can press "Keep open".
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { createEngine } from './engine.js';

export const IDLE_MS = 60 * 60 * 1000;
export const MIN_IDLE_MINUTES = 5;
export const MAX_IDLE_MINUTES = 12 * 60;
export const IDLE_WARNING_MS = 2 * 60 * 1000; // how long before expiry the host is warned
export const MAX_ROOMS = 200;

const same = (a, b) => {
  const x = Buffer.from(String(a ?? ''));
  const y = Buffer.from(String(b ?? ''));
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
};

export function createRoomManager({ now = Date.now, idleMs = IDLE_MS, warnMs = IDLE_WARNING_MS } = {}) {
  const rooms = new Map();

  /** A 4-digit code that no active room is using. */
  function freeCode() {
    if (rooms.size >= MAX_ROOMS) return null;
    for (let tries = 0; tries < 200; tries++) {
      const code = String(randomInt(0, 10_000)).padStart(4, '0');
      if (!rooms.has(code)) return code;
    }
    for (let n = 0; n < 10_000; n++) {
      const code = String(n).padStart(4, '0');
      if (!rooms.has(code)) return code;
    }
    return null;
  }

  const limit = (room) => room.idleMs ?? idleMs;

  return {
    get size() {
      return rooms.size;
    },
    create({ ownerId = '' } = {}) {
      const code = freeCode();
      if (!code) return null;
      const room = {
        code,
        ownerId: String(ownerId).slice(0, 64),
        hostKey: randomBytes(18).toString('hex'),
        screenKey: randomBytes(9).toString('hex'),
        engine: createEngine({ roomCode: code }),
        createdAt: now(),
        lastActivity: now(),
        idleMs: null, // the host's own choice; null = the default
        warned: false, // the host has been told the room is about to close
        deadline: null, // timer handle owned by the server
        saveTimer: null,
      };
      rooms.set(code, room);
      return room;
    },
    get: (code) => rooms.get(String(code ?? '').trim()) ?? null,
    /** Records activity. Returns true when this cancelled a pending idle warning. */
    touch(code) {
      const room = rooms.get(code);
      if (!room) return false;
      const hadWarning = room.warned;
      room.lastActivity = now();
      room.warned = false;
      return hadWarning;
    },
    /** The host picks how long the room may sit idle. Clamped to 5 minutes .. 12 hours. */
    setIdleMinutes(code, minutes) {
      const room = rooms.get(code);
      const n = Math.round(Number(minutes));
      if (!room || !Number.isFinite(n)) return null;
      room.idleMs = Math.min(MAX_IDLE_MINUTES, Math.max(MIN_IDLE_MINUTES, n)) * 60_000;
      room.warned = false;
      return room.idleMs / 60_000;
    },
    idleMinutes: (code) => Math.round((rooms.get(code)?.idleMs ?? idleMs) / 60_000),
    /** The host pressed "Keep open": the same as any other activity. */
    keepOpen(code) {
      return this.touch(code);
    },
    /** Milliseconds left before a warned room closes, or null when the room is not in its warning period. */
    idleWarning(code) {
      const room = rooms.get(code);
      return room?.warned ? Math.max(0, limit(room) - (now() - room.lastActivity)) : null;
    },
    /**
     * Run on a timer. `warn` lists rooms that just entered their last minutes (each is listed once
     * until activity resets it); `close` lists rooms that have been idle for the full time.
     */
    sweep() {
      const warn = [];
      const close = [];
      for (const room of rooms.values()) {
        const idle = now() - room.lastActivity;
        const max = limit(room);
        if (idle >= max) close.push(room.code);
        else if (idle >= max - warnMs && !room.warned) {
          room.warned = true;
          warn.push({ code: room.code, remainingMs: max - idle });
        }
      }
      return { warn, close };
    },
    isHost: (room, key) => Boolean(room) && same(room.hostKey, key),
    isScreen: (room, key) => Boolean(room) && same(room.screenKey, key),
    /** Removes a room. The caller disconnects its sockets. */
    close(code) {
      const room = rooms.get(code);
      if (!room) return null;
      clearTimeout(room.deadline);
      rooms.delete(code);
      return room;
    },
    /** Codes of rooms that have been idle for too long. */
    idle() {
      return [...rooms.values()].filter((r) => now() - r.lastActivity >= limit(r)).map((r) => r.code);
    },
    all: () => [...rooms.values()],
  };
}
