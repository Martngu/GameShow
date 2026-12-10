import express from 'express';
import { createServer } from 'node:http';
import { Server } from 'socket.io';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { promises as fs } from 'node:fs';
import { randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createTemplateStore } from './templates.js';
import { createRoomManager } from './rooms.js';
import { createHistoryStore } from './history.js';
import { createPromptSetStore } from './promptsets.js';
import { createAccountStore, AccountError } from './accounts.js';
import { lanAddresses } from './network.js';
import { createHash } from 'node:crypto';
import { fork, spawn } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = Number(process.env.PORT) || 3000;
// Set when guests reach the game through a domain and a reverse proxy.
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
// ---------- play-only game pack ----------
// A pack folder (made by `npm run pack`) holds one finished show in pack.json. The server then runs
// "as received": no editor, no show list, no accounts. The host page opens straight into the show,
// behind an optional access code. Everything else (code, pictures, sound) is the normal app, so a
// pack made after an update looks and plays like the update.
const packFile = path.join(root, 'pack.json');
const PACK = existsSync(packFile) ? JSON.parse(readFileSync(packFile, 'utf8')) : null;
const packToken = PACK?.accessCode ? createHash('sha256').update(`meowney-pack:${PACK.accessCode}`).digest('hex') : '';
const lanHost = () => `${lanAddresses()[0]?.address ?? 'localhost'}:${process.env.PORT || 3000}`;
// Where players are told to go. Change with JOIN_HOST if the domain moves. A pack on a laptop
// uses the laptop's own network address instead.
const joinHost = () => process.env.JOIN_HOST || (PUBLIC_URL && new URL(PUBLIC_URL).host) || (PACK ? lanHost() : 'meowney.maevede.cc');
// The full link a phone should open (used for the optional QR code on the big screen).
const joinProtocol = () => {
  if (PUBLIC_URL) return new URL(PUBLIC_URL).protocol;
  const host = joinHost();
  return /:\d+$/.test(host) || /^\d+\.\d+\.\d+\.\d+/.test(host) ? 'http:' : 'https:';
};
// Set to 127.0.0.1 so only a proxy on this computer can reach the server.
const BIND = process.env.BIND || undefined;
const dataDir = path.join(root, 'data');
const gamesDir = path.join(root, 'games');
const uploadDir = path.join(root, 'public', 'uploads');
// Read-only bundled files (the starter prompt pack). NOT the private data/ folder above.
const publicDataDir = path.join(root, 'public', 'data');
// Read-only bundled audio (the lobby music loop).
const publicAudioDir = path.join(root, 'public', 'audio');
const distDir = path.join(root, 'dist');
mkdirSync(dataDir, { recursive: true });
mkdirSync(uploadDir, { recursive: true });

// ---------- starter files ----------
// The update zip carries NO saved data: no games/, no public/uploads/, no data/. The sample shows and
// their pictures ship in seed/ and are copied into games/ and public/uploads/ only the very first time,
// when games/ does not exist yet (or is empty). After that nothing in the zip can overwrite your shows,
// so the zip can be unpacked over the app folder as is, with no --exclude list.
try {
  const seedDir = path.join(root, 'seed');
  const hasShows = existsSync(gamesDir) && readdirSync(gamesDir).some((f) => f.endsWith('.json'));
  if (!hasShows && existsSync(seedDir)) {
    mkdirSync(gamesDir, { recursive: true });
    for (const [from, to] of [['games', gamesDir], ['uploads', uploadDir]]) {
      const source = path.join(seedDir, from);
      if (!existsSync(source)) continue;
      for (const file of readdirSync(source)) if (!existsSync(path.join(to, file))) cpSync(path.join(source, file), path.join(to, file));
    }
    console.log('First start: copied the sample shows into games/.');
  }
} catch (error) {
  console.error('Could not copy the sample shows:', error.message);
}

const readJson = (file) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
};
const writeJson = (file, value) => {
  writeFileSync(`${file}.tmp`, JSON.stringify(value));
  renameSync(`${file}.tmp`, file);
};

// ---------- data safety ----------
// Saved shows, picture uploads and history live outside the code (games/, public/uploads/,
// data/). Updating the app never touches them. One extra copy of every show is taken
// the first time this version starts, before anything can rewrite a file.
try {
  const backup = path.join(dataDir, 'backups', 'games-before-meowney-v2');
  if (existsSync(gamesDir) && !existsSync(backup)) cpSync(gamesDir, backup, { recursive: true });
} catch (error) {
  console.error('Could not back up the saved shows:', error.message);
}

// ---------- host accounts ----------
// Hosts log in with a username and password (data/accounts/, hashed). "martin" exists from the
// start and is the administrator: he can open and edit every show. Anyone else can sign up, host
// games and make their own shows. Other people's shows they can only copy, and only when the owner
// made them public. Set MARTIN_PASSWORD before the very first start to choose martin's password. If it
// is not set, a random one is made and printed once in the server log (an existing account is never
// changed). No password is stored in the code, so the code can safely live in a public repository.
const generatedMartinPassword = process.env.MARTIN_PASSWORD ? '' : randomBytes(9).toString('base64url');
const accounts = createAccountStore(path.join(dataDir, 'accounts'), { defaultPassword: process.env.MARTIN_PASSWORD || generatedMartinPassword });

const failures = new Map(); // address -> { count, until }
const signups = new Map(); // address -> timestamps
const addressOf = (req) => {
  const peer = req.socket.remoteAddress ?? '';
  const proxied = PUBLIC_URL && /^(::1|(::ffff:)?127\.)/.test(peer);
  return (proxied && req.get('x-real-ip')) || peer;
};
const blockedNow = (req) => (failures.get(addressOf(req))?.until ?? 0) > Date.now();
function noteFailure(req) {
  const key = addressOf(req);
  const record = failures.get(key) ?? { count: 0, until: 0 };
  record.count += 1;
  if (record.count >= 8) Object.assign(record, { count: 0, until: Date.now() + 60_000 });
  failures.set(key, record);
}

/** Who is asking: the account their login token belongs to (empty if nobody is logged in). */
function whoIs(req) {
  if (PACK) {
    const ok = !packToken || req.get('x-session') === packToken;
    return ok ? { ownerId: 'pack', admin: false, account: { id: 'pack', username: 'host', admin: false }, token: '' } : { ownerId: '', admin: false, account: null, token: '' };
  }
  const token = req.get('x-session') ?? '';
  const account = accounts.byToken(token);
  return { ownerId: account?.id ?? '', admin: Boolean(account?.admin), account, token };
}

// ---------- stores & rooms ----------
const templates = createTemplateStore(gamesDir);
const history = createHistoryStore(path.join(dataDir, 'history'));
const promptSets = createPromptSetStore(path.join(dataDir, 'prompt-sets'));
await history.importLegacy(path.join(dataDir, 'session.json')).catch(() => {});
const rooms = createRoomManager();

const app = express();
const server = createServer(app);
const io = new Server(server, { maxHttpBufferSize: 1e6 });

// ---------- live game ----------
const socketsIn = (name) =>
  [...(io.sockets.adapter.rooms.get(name) ?? [])].map((id) => io.sockets.sockets.get(id)).filter(Boolean);

function broadcast(room) {
  const { code, engine } = room;
  io.to(`${code}:screen`).emit('state', engine.screenView());
  io.to(`${code}:host`).emit('state', engine.hostView());
  const base = engine.playBase();
  for (const socket of socketsIn(`${code}:play`)) {
    socket.emit('state', engine.playView(base, socket.data.playerId));
  }
}

function schedule(room) {
  clearTimeout(room.deadline);
  const wait = room.engine.nextDeadline();
  if (wait === null) return;
  room.deadline = setTimeout(() => {
    const { changed, fx } = room.engine.tick();
    if (changed) commit(room, { ok: true, fx });
    else schedule(room);
  }, Math.ceil(wait));
}

/** Publishes the result of a change to everyone in one room. */
function commit(room, result) {
  if (!result.ok || result.changed === false) return result;
  broadcast(room);
  for (const cue of result.fx ?? []) io.to(`${room.code}:screen`).to(`${room.code}:host`).emit('fx', cue);
  schedule(room);
  return result;
}

/** Ends a room: everyone is told why and sent back to the join screen. */
function closeRoom(code, reason) {
  const room = rooms.close(code);
  if (!room) return;
  io.to(code).emit('room:closed', { reason });
  io.in(code).disconnectSockets(true);
}

/** Any activity counts. If the host had been warned, their page is told to drop the warning. */
function touch(code) {
  if (rooms.touch(code)) io.to(`${code}:host`).emit('room:idle-clear');
}

const sweeper = setInterval(() => {
  const { warn, close } = rooms.sweep();
  for (const { code, remainingMs } of warn) io.to(`${code}:host`).emit('room:idle-warning', { remainingMs });
  for (const code of close) {
    const minutes = rooms.idleMinutes(code);
    const span = minutes % 60 === 0 && minutes >= 60 ? `${minutes / 60} hour${minutes === 60 ? '' : 's'}` : `${minutes} minutes`;
    closeRoom(code, `This game ended after ${span} with no activity.`);
  }
}, 15_000);
sweeper.unref();

io.use((socket, next) => {
  const { role, code, hostKey, screenKey } = socket.handshake.auth ?? {};
  if (!['play', 'screen', 'host'].includes(role)) return next(new Error('bad-role'));
  const room = rooms.get(code);
  if (!room) return next(new Error('room-not-found'));
  if (role === 'host' && !rooms.isHost(room, hostKey)) return next(new Error('host-key'));
  if (role === 'screen' && !rooms.isScreen(room, screenKey)) return next(new Error('screen-key'));
  socket.data.role = role;
  socket.data.code = room.code;
  next();
});

io.on('connection', (socket) => {
  const { role, code } = socket.data;
  const room = rooms.get(code);
  if (!room) return socket.disconnect(true);
  const { engine } = room;
  socket.join(code);
  socket.join(`${code}:${role}`);
  touch(code);

  /** Registers a handler that always answers and never crashes the server. */
  const on = (event, handler) => {
    socket.on(event, (payload, ack) => {
      touch(code);
      let result;
      try {
        result = handler(payload && typeof payload === 'object' ? payload : {});
      } catch (error) {
        console.error(`Error while handling ${event}:`, error);
        result = { ok: false, error: 'Something went wrong on the server.' };
      }
      if (typeof ack === 'function') {
        const { fx, ...reply } = result;
        ack(reply);
      }
    });
  };

  if (role === 'host') {
    socket.emit('state', engine.hostView());
    on('host:action', ({ type, payload }) => {
      const outcome = engine.host(String(type), payload);
      // "Play as": phones of the merged-in account now control the target player.
      if (outcome.ok && type === 'player.mergeInto') {
        const { fromId, intoId } = payload ?? {};
        for (const s of socketsIn(`${code}:play`)) {
          if (s.data.playerId === fromId) s.data.playerId = intoId;
        }
        engine.setConnected(intoId, true);
      }
      const result = commit(room, outcome);
      // Phones of removed players go back to the join screen.
      for (const s of socketsIn(`${code}:play`)) {
        if (s.data.playerId && !engine.state.players.some((p) => p.id === s.data.playerId)) {
          s.data.playerId = null;
          s.emit('state', engine.playView(engine.playBase(), null));
        }
      }
      return result;
    });
    // "Keep open" on the idle warning. Every handled event already counts as activity (see `on`).
    on('host:keep-open', () => ({ ok: true }));
    // How long the room may sit idle before it closes (5 minutes to 12 hours).
    on('host:set-idle', (data) => {
      const minutes = rooms.setIdleMinutes(code, data?.minutes);
      return minutes ? { ok: true, minutes } : { ok: false, error: 'Pick a number of minutes.' };
    });
    on('host:close', () => {
      setTimeout(() => closeRoom(code, 'The host ended the game.'), 50);
      return { ok: true };
    });
    return undefined;
  }

  if (role === 'screen') {
    socket.emit('state', engine.screenView());
    return undefined;
  }

  // ----- contestants -----
  const playerSockets = (playerId) =>
    socketsIn(`${code}:play`).filter((s) => s.data.playerId === playerId);
  const detach = () => {
    const previous = socket.data.playerId;
    socket.data.playerId = null;
    if (previous && !playerSockets(previous).length) engine.setConnected(previous, false);
  };
  const attach = (playerId) => {
    detach();
    socket.data.playerId = playerId;
    engine.setConnected(playerId, true);
  };
  const mine = () => socket.data.playerId;
  const notJoined = { ok: false, error: 'Join the game first.' };
  const guarded = (fn) => (data) => (mine() ? commit(room, fn(mine(), data)) : notJoined);

  socket.emit('state', engine.playView(engine.playBase(), null));

  on('player:join', (data) => {
    if (mine()) return { ok: false, error: 'This phone has already joined.' };
    const result = engine.join({ ...data, roomCode: code });
    if (result.ok) {
      attach(result.playerId);
      commit(room, result);
    }
    return result;
  });
  on('player:resume', ({ token }) => {
    const found = engine.findByToken(token);
    if (!found) return { ok: false, error: 'unknown-player' };
    attach(found.id);
    commit(room, { ok: true });
    return { ok: true, playerId: found.id };
  });
  on('player:buzz', guarded((id) => engine.buzz(id)));
  on('player:signature', guarded((id, { signature }) => engine.setSignature(id, signature)));
  on('player:wager', guarded((id, data) => engine.submitWager(id, data)));
  on('player:wager-draft', guarded((id, data) => engine.draftWager(id, data)));
  on('player:risk', guarded((id, data) => engine.playerRisk(id, data)));
  on('player:drawing', guarded((id, data) => engine.submitDrawing(id, data)));
  on('player:drawing-lock', guarded((id, data) => engine.lockDrawing(id, data)));
  on('player:leave', () => {
    if (!mine()) return notJoined;
    const playerId = mine();
    socket.data.playerId = null;
    return commit(room, engine.leave(playerId));
  });

  socket.on('disconnect', () => {
    if (!mine() || !rooms.get(code)) return;
    detach();
    commit(room, { ok: true });
  });
  return undefined;
});

// ---------- HTTP ----------
app.disable('x-powered-by');

const handle = (fn) => (req, res, next) => fn(req, res).catch(next);
const missing = (res) => res.status(404).json({ error: 'Not found.' });
/** Everything host-side needs a logged-in account. */
const needHost = (req, res, next) => (whoIs(req).ownerId ? next() : res.status(401).json({ error: 'Log in to continue.' }));
const needOwner = needHost;
const canView = (t, who) => who.admin || (who.ownerId && t.ownerId === who.ownerId) || t.shareable;
const canEdit = (t, who) => who.admin || Boolean(who.ownerId && t.ownerId === who.ownerId);
const readOnlyMessage = 'This show belongs to someone else. Duplicate it to get your own copy to edit.';

app.get('/api/info', (req, res) => {
  res.json({ joinHost: joinHost(), joinUrl: `${joinProtocol()}//${joinHost()}/play`, admin: whoIs(req).admin, canExport: canExport(whoIs(req)), pack: PACK ? { name: PACK.name, needsCode: Boolean(PACK.accessCode) } : null });
});

// ----- accounts -----
app.post('/api/auth/login', express.json(), (req, res) => {
  if (PACK) {
    if (blockedNow(req)) return res.status(429).json({ error: 'Too many wrong tries. Wait one minute.' });
    if (packToken && String(req.body?.password ?? '') !== PACK.accessCode) {
      noteFailure(req);
      return res.status(401).json({ error: 'Wrong code.' });
    }
    return res.json({ token: packToken, account: { id: 'pack', username: 'host', admin: false } });
  }
  if (blockedNow(req)) return res.status(429).json({ error: 'Too many wrong tries. Wait one minute.' });
  const account = accounts.verify(req.body?.username, req.body?.password);
  if (!account) {
    noteFailure(req);
    return res.status(401).json({ error: 'Wrong username or password.' });
  }
  failures.delete(addressOf(req));
  return res.json({ token: accounts.startSession(account), account: accounts.publicShape(account) });
});
app.post('/api/auth/signup', express.json(), (req, res) => {
  if (PACK) return res.status(403).json({ error: 'This game is play-only.' });
  const key = addressOf(req);
  const recent = (signups.get(key) ?? []).filter((t) => Date.now() - t < 3_600_000);
  if (recent.length >= 10) return res.status(429).json({ error: 'Too many new accounts from this connection. Try again later.' });
  try {
    const account = accounts.signup(req.body?.username, req.body?.password);
    signups.set(key, [...recent, Date.now()]);
    const full = accounts.verify(req.body.username, req.body.password);
    return res.status(201).json({ token: accounts.startSession(full), account });
  } catch (error) {
    if (error instanceof AccountError) return res.status(400).json({ error: error.message });
    throw error;
  }
});
app.get('/api/auth/me', (req, res) => {
  const { account } = whoIs(req);
  res.json({ account: account ?? null, blocked: blockedNow(req) });
});
app.post('/api/auth/logout', (req, res) => {
  accounts.endSession(whoIs(req).token);
  res.json({ ok: true });
});

// ----- rooms -----
const creations = new Map(); // address -> timestamps
app.post('/api/rooms', needHost, (req, res) => {
  const peer = req.get('x-real-ip') || req.socket.remoteAddress;
  const recent = (creations.get(peer) ?? []).filter((t) => Date.now() - t < 3_600_000);
  if (recent.length >= 30) return res.status(429).json({ error: 'Too many rooms from this connection. Try again later.' });
  const room = rooms.create({ ownerId: whoIs(req).ownerId });
  if (!room) return res.status(503).json({ error: 'The server is full right now. Try again soon.' });
  creations.set(peer, [...recent, Date.now()]);
  if (PACK) room.engine.loadShow(PACK.show, { resetScores: true });
  return res.status(201).json({ code: room.code, hostKey: room.hostKey, screenKey: room.screenKey });
});
app.post('/api/rooms/resume', express.json(), (req, res) => {
  const room = rooms.get(req.body?.code);
  if (!room || !rooms.isHost(room, req.body?.hostKey)) return res.json({ ok: false });
  return res.json({ ok: true, code: room.code, hostKey: room.hostKey, screenKey: room.screenKey });
});
app.get('/api/rooms/:code/exists', (req, res) => res.json({ exists: Boolean(rooms.get(req.params.code)) }));

const hostRoom = (req, res) => {
  const room = rooms.get(req.params.code);
  if (!room || !rooms.isHost(room, req.get('x-host-key'))) {
    res.status(403).json({ error: 'This game has ended. Start a new one.' });
    return null;
  }
  touch(room.code);
  return room;
};

/** Puts a saved show on stage in this room. */
app.post(
  '/api/rooms/:code/load',
  needOwner,
  express.json(),
  handle(async (req, res) => {
    const room = hostRoom(req, res);
    if (!room) return undefined;
    const t = await templates.get(String(req.body?.id ?? ''));
    if (!t || !canView(t, whoIs(req))) return missing(res);
    commit(room, room.engine.loadShow(t, { resetScores: req.body?.resetScores !== false }));
    return res.json({ ok: true });
  }),
);

/** Saves the final scores and full point history of this game. */
app.post(
  '/api/rooms/:code/save',
  needOwner,
  handle(async (req, res) => {
    const room = hostRoom(req, res);
    if (!room) return undefined;
    const record = await history.save(room.engine.summary(), { ownerId: whoIs(req).ownerId });
    return res.status(201).json({ id: record.id, shareToken: record.shareToken });
  }),
);

// ----- history -----
app.get('/api/history', needHost, handle(async (req, res) => res.json(await history.list(whoIs(req)))));
app.get(
  '/api/history/:id',
  needHost,
  handle(async (req, res) => {
    const record = await history.get(req.params.id, whoIs(req));
    return record ? res.json(record) : missing(res);
  }),
);
app.delete(
  '/api/history/:id',
  needHost,
  handle(async (req, res) => ((await history.remove(req.params.id, whoIs(req))) ? res.json({ ok: true }) : missing(res))),
);
// A summary anyone with the link can read. It never includes who saved it.
app.get(
  '/api/shared/:token',
  handle(async (req, res) => {
    const record = await history.byShareToken(req.params.token);
    return record ? res.json(record) : missing(res);
  }),
);

// A play-only pack has nothing to edit: shows, prompt sets, uploads and history are closed.
if (PACK) {
  app.use(['/api/templates', '/api/prompt-sets', '/api/uploads', '/api/history', '/api/export'], (req, res) => res.status(403).json({ error: 'This game is play-only.' }));
}

// ----- shows (templates) -----
app.use('/api/templates', needHost, express.json({ limit: '2mb' }));
app.get(
  '/api/templates',
  handle(async (req, res) => {
    const who = whoIs(req);
    const all = await templates.list();
    res.json(
      all
        .filter((t) => t.error ? who.admin : canView(t, who))
        .map((t) => ({ ...t, mine: Boolean(who.ownerId && (t.ownerId === who.ownerId || (who.admin && !t.ownerId))), canEdit: t.error ? false : canEdit(t, who) })),
    );
  }),
);
app.get(
  '/api/templates/:id',
  handle(async (req, res) => {
    const who = whoIs(req);
    const t = await templates.get(req.params.id);
    return t && canView(t, who) ? res.json({ ...t, readOnly: !canEdit(t, who) }) : missing(res);
  }),
);
app.post(
  '/api/templates',
  handle(async (req, res) => res.status(201).json(await templates.create(req.body, whoIs(req).ownerId))),
);
app.put(
  '/api/templates/:id',
  handle(async (req, res) => {
    const who = whoIs(req);
    const existing = await templates.get(req.params.id).catch(() => null);
    if (!existing || !canView(existing, who)) return missing(res);
    if (!canEdit(existing, who)) return res.status(403).json({ error: readOnlyMessage });
    return res.json(await templates.save(req.params.id, req.body));
  }),
);
app.post(
  '/api/templates/:id/duplicate',
  handle(async (req, res) => {
    const who = whoIs(req);
    const source = await templates.get(req.params.id).catch(() => null);
    if (!source || !canView(source, who)) return missing(res);
    return res.status(201).json(await templates.duplicate(req.params.id, who.ownerId));
  }),
);
app.delete(
  '/api/templates/:id',
  handle(async (req, res) => {
    const who = whoIs(req);
    const existing = await templates.get(req.params.id).catch(() => null);
    if (!existing || !canView(existing, who)) return missing(res);
    if (!canEdit(existing, who)) return res.status(403).json({ error: readOnlyMessage });
    return (await templates.remove(req.params.id)) ? res.json({ ok: true }) : missing(res);
  }),
);

// ----- export a show as a play-only game (admins, and people an admin allows) -----
// Builds the same zip as `npm run pack`: the game, ONE finished show, and Node for Windows and Mac,
// so friends install nothing. Building can take a minute (the first time it downloads Node once and
// keeps it in data/pack-cache), so it runs as a job: start, check progress, then download.
const exportersFile = path.join(dataDir, 'exporters.json');
const exportDir = path.join(dataDir, 'exports');
const exporterNames = () => {
  const list = readJson(exportersFile);
  return Array.isArray(list) ? list.filter((n) => typeof n === 'string') : [];
};
function canExport(who) {
  return !PACK && Boolean(who.admin || (who.account && exporterNames().includes(who.account.username)));
}
const needExporter = (req, res, next) => (canExport(whoIs(req)) ? next() : res.status(403).json({ error: 'Only the admin can export shows.' }));
function runExportWorker(payload, onLog) {
  return new Promise((resolve, reject) => {
    const child = fork(fileURLToPath(new URL('../scripts/lib/pack-worker.mjs', import.meta.url)), [], { execArgv: ['--max-old-space-size=256'], stdio: ['ignore', 'inherit', 'inherit', 'ipc'] });
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      clearTimeout(limit);
      fn(value);
    };
    const limit = setTimeout(() => {
      child.kill('SIGKILL');
      finish(reject, new Error('The export took too long and was stopped.'));
    }, 30 * 60_000);
    child.on('message', (m) => {
      if (m.log) onLog(m.log);
      else if (m.done) finish(resolve, m.done);
      else if (m.error) finish(reject, new Error(m.error));
    });
    child.on('error', (error) => finish(reject, error));
    child.on('exit', (code) => finish(reject, new Error(code === null ? 'The export ran out of memory and was stopped.' : 'The export stopped unexpectedly.')));
    child.send(payload);
  });
}
const exportJobs = new Map(); // id -> { ownerId, status, message, token, file, downloadName }
const dropJob = (id) => {
  const job = exportJobs.get(id);
  exportJobs.delete(id);
  if (job?.file) fs.rm(job.file, { force: true }).catch(() => {});
};

// The download link is a one-off address with a long random token, so it works as a plain link.
app.get('/api/export/download/:token', (req, res) => {
  if (PACK) return missing(res);
  const entry = [...exportJobs.values()].find((j) => j.status === 'done' && j.token && j.token === req.params.token);
  if (!entry) return missing(res);
  return res.download(entry.file, entry.downloadName);
});

app.use('/api/export', needHost, express.json({ limit: '10kb' }));
app.get('/api/export/access', (req, res) => {
  const who = whoIs(req);
  res.json({ canExport: canExport(who), admin: who.admin, exporters: who.admin ? exporterNames() : undefined });
});
app.put('/api/export/exporters', (req, res) => {
  if (!whoIs(req).admin) return res.status(403).json({ error: 'Only the admin can choose who may export.' });
  const names = [...new Set((Array.isArray(req.body?.usernames) ? req.body.usernames : []).map((n) => String(n).trim().toLowerCase()).filter(Boolean))];
  const unknown = names.filter((n) => !accounts.has(n));
  if (unknown.length) return res.status(400).json({ error: `No account called ${unknown.join(', ')}. They need to sign up first.` });
  writeJson(exportersFile, names);
  return res.json({ exporters: names });
});
app.post(
  '/api/export/start',
  needExporter,
  handle(async (req, res) => {
    const who = whoIs(req);
    const show = await templates.get(String(req.body?.id ?? '')).catch(() => null);
    if (!show || !canView(show, who)) return missing(res);
    if ([...exportJobs.values()].some((j) => j.status === 'working')) return res.status(409).json({ error: 'Another export is being built. Try again in a minute.' });
    const id = randomBytes(8).toString('hex');
    const code = String(req.body?.code ?? '').trim().slice(0, 40);
    const job = { ownerId: who.ownerId, status: 'working', message: 'Starting...', token: '', file: '', downloadName: '' };
    exportJobs.set(id, job);
    res.status(202).json({ job: id });
    try {
      await fs.mkdir(exportDir, { recursive: true });
      // Built in a separate, low-priority process so the website stays responsive (a Pi has few cores).
      const result = await runExportWorker(
        {
          root,
          show,
          name: String(req.body?.name ?? '').trim() || show.name,
          code,
          platforms: ['win', 'mac'],
          outDir: path.join(exportDir, id),
          cacheDir: path.join(dataDir, 'pack-cache'),
        },
        (line) => {
          job.message = line;
        },
      );
      Object.assign(job, { status: 'done', message: 'Ready.', file: result.zipPath, downloadName: path.basename(result.zipPath), bytes: result.bytes, token: randomBytes(24).toString('hex') });
    } catch (error) {
      console.error('Export failed:', error.message);
      Object.assign(job, { status: 'error', message: error.message || 'The export failed.' });
    }
    setTimeout(() => dropJob(id), 3_600_000).unref();
  }),
);
app.get('/api/export/jobs/:id', needExporter, (req, res) => {
  const job = exportJobs.get(req.params.id);
  if (!job || job.ownerId !== whoIs(req).ownerId) return missing(res);
  return res.json({ status: job.status, message: job.message, download: job.status === 'done' ? `/api/export/download/${job.token}` : '', name: job.downloadName, bytes: job.bytes });
});
// ----- custom prompt sets (data/prompt-sets) -----
// Each person's own library of Fast Money prompts. The bundled starter pack is a read-only
// static file (/data/gameshowguy-6-answers.json); copying from it creates a new set here.
app.use('/api/prompt-sets', needHost, express.json({ limit: '2mb' }));
const canUseSet = (set, who) => who.admin || Boolean(who.ownerId && set.ownerId === who.ownerId);
const setOr404 = async (req, res) => {
  const set = await promptSets.get(req.params.id).catch(() => null);
  if (!set || !canUseSet(set, whoIs(req))) {
    missing(res);
    return null;
  }
  return set;
};
app.get('/api/prompt-sets', handle(async (req, res) => res.json(await promptSets.list(whoIs(req)))));
app.get(
  '/api/prompt-sets/:id',
  handle(async (req, res) => {
    const set = await setOr404(req, res);
    return set ? res.json(set) : undefined;
  }),
);
app.post(
  '/api/prompt-sets',
  handle(async (req, res) => res.status(201).json(await promptSets.create(req.body, whoIs(req).ownerId))),
);
app.put(
  '/api/prompt-sets/:id',
  handle(async (req, res) => {
    if (!(await setOr404(req, res))) return undefined;
    return res.json(await promptSets.save(req.params.id, req.body));
  }),
);
app.post(
  '/api/prompt-sets/:id/duplicate',
  handle(async (req, res) => {
    if (!(await setOr404(req, res))) return undefined;
    return res.status(201).json(await promptSets.duplicate(req.params.id, whoIs(req).ownerId));
  }),
);
app.delete(
  '/api/prompt-sets/:id',
  handle(async (req, res) => {
    if (!(await setOr404(req, res))) return undefined;
    return (await promptSets.remove(req.params.id)) ? res.json({ ok: true }) : missing(res);
  }),
);

const IMAGE_TYPES = [
  { ext: 'png', test: (b) => b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) },
  { ext: 'jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: 'gif', test: (b) => b.subarray(0, 4).toString() === 'GIF8' },
  {
    ext: 'webp',
    test: (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP',
  },
];
// Audio clips for audio tiles. Checked by their first bytes, never by the file name or the type the browser claims.
const AUDIO_TYPES = [
  { ext: 'mp3', test: (b) => b.subarray(0, 3).toString() === 'ID3' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) },
  { ext: 'wav', test: (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WAVE' },
  { ext: 'ogg', test: (b) => b.subarray(0, 4).toString() === 'OggS' },
  { ext: 'm4a', test: (b) => b.subarray(4, 8).toString() === 'ftyp' },
  { ext: 'flac', test: (b) => b.subarray(0, 4).toString() === 'fLaC' },
  { ext: 'webm', test: (b) => b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3 },
];
app.post(
  '/api/uploads',
  needHost,
  express.raw({ type: () => true, limit: '15mb' }),
  handle(async (req, res) => {
    const body = req.body;
    const audio = req.query.kind === 'audio';
    const kind = Buffer.isBuffer(body) && body.length > 12 && (audio ? AUDIO_TYPES : IMAGE_TYPES).find((t) => t.test(body));
    if (!kind) {
      return res.status(400).json({ error: audio ? 'Use an MP3, WAV, OGG, M4A, FLAC or WebM audio file (up to 15 MB).' : 'Use a PNG, JPG, GIF or WebP image.' });
    }
    const name = `${Date.now().toString(36)}-${randomBytes(6).toString('hex')}.${kind.ext}`;
    await fs.writeFile(path.join(uploadDir, name), body);
    return res.status(201).json({ url: `/uploads/${name}` });
  }),
);

/** Contestant name-plates. They are only served for a room that is still running. */
app.get('/avatars/:file', (req, res) => {
  const playerId = req.params.file.replace(/\.png$/, '');
  for (const room of rooms.all()) {
    const p = room.engine.state.players.find((x) => x.id === playerId);
    if (!p?.signature) continue;
    res.set({ 'Content-Type': 'image/png', 'Cache-Control': 'private, max-age=31536000' });
    return res.send(Buffer.from(p.signature.split(',')[1], 'base64'));
  }
  return res.status(404).end();
});

app.use('/uploads', express.static(uploadDir, { maxAge: '1d', fallthrough: false }));
// Only public/data is served here (the starter pack). The private data/ folder never is.
app.use('/data', express.static(publicDataDir, { maxAge: '1h', fallthrough: false }));
// The lobby music loop. Only public/audio is served here.
app.use('/audio', express.static(publicAudioDir, { maxAge: '7d', fallthrough: false }));
app.use(express.static(distDir));
app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api/')) return next();
  const index = path.join(distDir, 'index.html');
  if (existsSync(index)) return res.sendFile('index.html', { root: distDir });
  return res.status(503).send('The app has not been built yet. Stop the server and run: npm run show');
});
app.use((req, res) => res.status(404).json({ error: 'Not found.' }));
app.use((error, req, res, _next) => {
  const status = error.status || error.statusCode || 500;
  if (status >= 500) console.error(error);
  const messages = { 404: 'Not found.', 413: 'That file is too large.' };
  res.status(status).json({ error: messages[status] ?? (error.message || 'Server error.') });
});

server.on('error', (error) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`Port ${PORT} is busy. Close the other program or set the PORT variable.`);
    process.exit(1);
  }
  throw error;
});

function openBrowser(url) {
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', url]] : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  try {
    spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
  } catch {
    /* the address is printed below either way */
  }
}

server.listen(PORT, BIND, () => {
  if (process.env.OPEN_BROWSER) openBrowser(`http://localhost:${PORT}/host`);
  const base = PUBLIC_URL || `http://localhost:${PORT}`;
  console.log('\n  MEOWNEY MONEY is running\n');
  console.log(`  Host a game        ${base}/host`);
  console.log(`  My shows           ${base}/templates`);
  console.log(`  Game history       ${base}/history`);
  console.log(`  Players join at    ${joinHost()}/play  (they type the 4-digit room code)`);
  const first = generatedMartinPassword ? `first password ${generatedMartinPassword} (only used if the account is new; set MARTIN_PASSWORD to choose your own)` : 'password from MARTIN_PASSWORD (only used if the account is new)';
  console.log(`\n  Host login: account "martin", ${first}. Others can sign up on /host.\n`);
});

for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0));
