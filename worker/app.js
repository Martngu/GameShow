// The game server for Cloudflare: server/index.js (the Node version) ported onto the mini router and mini-io.
// server/index.js stays untouched and keeps working. Everything here is plain functions with injected parts,
// so the Node tests can run the whole thing with fake WebSockets (test/app.test.js).
//
//   createGame({ app, io, uploads, env, baseDir })
//     app      a mini-router app (worker/mini-router.js)
//     io       a mini-io server (worker/mini-io.js)
//     uploads  an upload store (worker/upload-store.js) for pictures and audio
//     env      the Worker settings: MARTIN_PASSWORD, JOIN_HOST, PUBLIC_URL
//     baseDir  '' on Cloudflare (virtual folders in the vfs); a temp folder in Node tests
//
// Cut on purpose: play-only packs and the "export a show" feature (they need Node processes). /api/export* gives 404.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { createTemplateStore } from '../server/templates.js';
import { createRoomManager } from '../server/rooms.js';
import { createHistoryStore } from '../server/history.js';
import { createPromptSetStore } from '../server/promptsets.js';
import { createAccountStore, AccountError } from '../server/accounts.js';
import { json, raw } from './mini-router.js';

const IMAGE_TYPES = [
  { ext: 'png', test: (b) => b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) },
  { ext: 'jpg', test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { ext: 'gif', test: (b) => b.subarray(0, 4).toString() === 'GIF8' },
  { ext: 'webp', test: (b) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WEBP' },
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
export const MIME = {
  png: 'image/png', jpg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
  mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4', flac: 'audio/flac', webm: 'audio/webm',
};

export function createGame({ app, io, uploads, env = {}, baseDir = '' }) {
  const dir = (...parts) => path.posix.join(baseDir || '/', ...parts);
  const joinHostSetting = env.JOIN_HOST || (env.PUBLIC_URL ? new URL(env.PUBLIC_URL).host : '');

  // ---------- host accounts ----------
  // "martin" is the admin. His first password is the MARTIN_PASSWORD setting; without it a random one is made
  // and printed once in the log. An existing account is never changed. No password is in the code.
  const accountsDir = dir('data', 'accounts');
  const accountsExisted = existsSync(path.posix.join(accountsDir, 'accounts.json'));
  const generated = env.MARTIN_PASSWORD ? '' : randomBytes(9).toString('base64url');
  const accounts = createAccountStore(accountsDir, { defaultPassword: env.MARTIN_PASSWORD || generated });
  // Changing the MARTIN_PASSWORD setting resets martin's password (the way back in if it was forgotten).
  if (env.MARTIN_PASSWORD && !accounts.verify('martin', env.MARTIN_PASSWORD)) accounts.setPassword('martin', env.MARTIN_PASSWORD);
  if (generated && !accountsExisted) console.log(`First start: the host account "martin" got the random password ${generated} (set MARTIN_PASSWORD before the first start to choose your own).`);

  const templates = createTemplateStore(dir('games'));
  const history = createHistoryStore(dir('data', 'history'));
  const promptSets = createPromptSetStore(dir('data', 'prompt-sets'));
  const rooms = createRoomManager();

  // ---------- brute-force guards ----------
  const failures = new Map(); // address -> { count, until }
  const signups = new Map();
  const creations = new Map();
  const addressOf = (req) => req.ip || 'unknown';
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
    const token = req.get('x-session') ?? '';
    const account = accounts.byToken(token);
    return { ownerId: account?.id ?? '', admin: Boolean(account?.admin), account, token };
  }

  // ---------- live game ----------
  function broadcast(room) {
    const { code, engine } = room;
    io.to(`${code}:screen`).emit('state', engine.screenView());
    io.to(`${code}:host`).emit('state', engine.hostView());
    const base = engine.playBase();
    for (const socket of io.socketsIn(`${code}:play`)) socket.emit('state', engine.playView(base, socket.data.playerId));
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
    room.deadline?.unref?.();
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
    io.in(code).disconnectSockets();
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
  sweeper.unref?.();

  io.use((socket, next) => {
    const { role, code, hostKey, screenKey } = socket.handshake.auth ?? {};
    if (!['play', 'screen', 'host'].includes(role)) return next(new Error('bad-role'));
    const room = rooms.get(code);
    if (!room) return next(new Error('room-not-found'));
    if (role === 'host' && !rooms.isHost(room, hostKey)) return next(new Error('host-key'));
    if (role === 'screen' && !rooms.isScreen(room, screenKey)) return next(new Error('screen-key'));
    socket.data.role = role;
    socket.data.code = room.code;
    return next();
  });

  io.on('connection', (socket) => {
    const { role, code } = socket.data;
    const room = rooms.get(code);
    if (!room) return socket.disconnect();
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
          for (const s of io.socketsIn(`${code}:play`)) if (s.data.playerId === fromId) s.data.playerId = intoId;
          engine.setConnected(intoId, true);
        }
        const result = commit(room, outcome);
        // Phones of removed players go back to the join screen.
        for (const s of io.socketsIn(`${code}:play`)) {
          if (s.data.playerId && !engine.state.players.some((p) => p.id === s.data.playerId)) {
            s.data.playerId = null;
            s.emit('state', engine.playView(engine.playBase(), null));
          }
        }
        return result;
      });
      // "Keep open" on the idle warning. Every handled event already counts as activity (see `on`).
      on('host:keep-open', () => ({ ok: true }));
      on('host:set-idle', (data) => {
        const minutes = rooms.setIdleMinutes(code, data?.minutes);
        return minutes ? { ok: true, minutes } : { ok: false, error: 'Pick a number of minutes.' };
      });
      on('host:close', () => {
        setTimeout(() => closeRoom(code, 'The host ended the game.'), 50).unref?.();
        return { ok: true };
      });
      return undefined;
    }

    if (role === 'screen') {
      socket.emit('state', engine.screenView());
      return undefined;
    }

    // ----- contestants -----
    const playerSockets = (playerId) => io.socketsIn(`${code}:play`).filter((s) => s.data.playerId === playerId);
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
  const handle = (fn) => (req, res, next) => fn(req, res).catch(next);
  const missing = (res) => res.status(404).json({ error: 'Not found.' });
  const needHost = (req, res, next) => (whoIs(req).ownerId ? next() : res.status(401).json({ error: 'Log in to continue.' }));
  const needOwner = needHost;
  const canView = (t, who) => who.admin || (who.ownerId && t.ownerId === who.ownerId) || t.shareable;
  const canEdit = (t, who) => who.admin || Boolean(who.ownerId && t.ownerId === who.ownerId);
  const readOnlyMessage = 'This show belongs to someone else. Duplicate it to get your own copy to edit.';

  // Where players are told to go: JOIN_HOST / PUBLIC_URL if set, otherwise the address this page was opened on.
  const joinHost = (req) => joinHostSetting || req.get('host') || 'localhost';
  const joinProtocol = (host) => (/:\d+$/.test(host) || /^\d+\.\d+\.\d+\.\d+/.test(host) || /^localhost/.test(host) ? 'http:' : 'https:');

  app.get('/api/info', (req, res) => {
    const host = joinHost(req);
    res.json({ joinHost: host, joinUrl: `${joinProtocol(host)}//${host}/play`, admin: whoIs(req).admin, canExport: false, pack: null, platform: 'cloudflare' });
  });

  // ----- accounts -----
  app.post('/api/auth/login', json(), (req, res) => {
    if (blockedNow(req)) return res.status(429).json({ error: 'Too many wrong tries. Wait one minute.' });
    const account = accounts.verify(req.body?.username, req.body?.password);
    if (!account) {
      noteFailure(req);
      return res.status(401).json({ error: 'Wrong username or password.' });
    }
    failures.delete(addressOf(req));
    return res.json({ token: accounts.startSession(account), account: accounts.publicShape(account) });
  });
  app.post('/api/auth/signup', json(), (req, res) => {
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
  app.post('/api/rooms', needHost, (req, res) => {
    const peer = addressOf(req);
    const recent = (creations.get(peer) ?? []).filter((t) => Date.now() - t < 3_600_000);
    if (recent.length >= 30) return res.status(429).json({ error: 'Too many rooms from this connection. Try again later.' });
    const room = rooms.create({ ownerId: whoIs(req).ownerId });
    if (!room) return res.status(503).json({ error: 'The server is full right now. Try again soon.' });
    creations.set(peer, [...recent, Date.now()]);
    return res.status(201).json({ code: room.code, hostKey: room.hostKey, screenKey: room.screenKey });
  });
  app.post('/api/rooms/resume', json(), (req, res) => {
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
    json(),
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

  // ----- shows (templates) -----
  app.use('/api/templates', needHost, json({ limit: '2mb' }));
  app.get(
    '/api/templates',
    handle(async (req, res) => {
      const who = whoIs(req);
      const all = await templates.list();
      res.json(
        all
          .filter((t) => (t.error ? who.admin : canView(t, who)))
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
  app.post('/api/templates', handle(async (req, res) => res.status(201).json(await templates.create(req.body, whoIs(req).ownerId))));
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

  // ----- export a show as a play-only game: not available on Cloudflare -----
  app.use('/api/export', (req, res) => res.status(404).json({ error: 'Not found.' }));

  // ----- custom prompt sets -----
  app.use('/api/prompt-sets', needHost, json({ limit: '2mb' }));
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
  app.post('/api/prompt-sets', handle(async (req, res) => res.status(201).json(await promptSets.create(req.body, whoIs(req).ownerId))));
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

  // ----- uploads -----
  app.post(
    '/api/uploads',
    needHost,
    raw({ limit: '15mb' }),
    handle(async (req, res) => {
      const body = req.body;
      const audio = req.query.kind === 'audio';
      const kind = Buffer.isBuffer(body) && body.length > 12 && (audio ? AUDIO_TYPES : IMAGE_TYPES).find((t) => t.test(body));
      if (!kind) {
        return res.status(400).json({ error: audio ? 'Use an MP3, WAV, OGG, M4A, FLAC or WebM audio file (up to 15 MB).' : 'Use a PNG, JPG, GIF or WebP image.' });
      }
      const name = `${Date.now().toString(36)}-${randomBytes(6).toString('hex')}.${kind.ext}`;
      await uploads.put(name, body);
      return res.status(201).json({ url: `/uploads/${name}` });
    }),
  );

  /**
   * Uploaded pictures and sounds. A name that is not stored here answers 404 with `x-fallback: assets`, so the
   * Worker entry (worker/index.js) can try the bundled sample pictures in the static files instead.
   */
  app.get(
    '/uploads/:file',
    handle(async (req, res) => {
      const name = req.params.file;
      const ext = /^[A-Za-z0-9_-]+\.([a-z0-9]+)$/.exec(name)?.[1];
      const data = ext && MIME[ext] ? await uploads.get(name) : null;
      if (!data) return res.set('x-fallback', 'assets').status(404).json({ error: 'Not found.' });
      return res.set({ 'content-type': MIME[ext], 'cache-control': 'public, max-age=86400' }).send(data);
    }),
  );

  /** Contestant name-plates. They are only served for a room that is still running. */
  app.get('/avatars/:file', (req, res) => {
    const playerId = req.params.file.replace(/\.png$/, '');
    for (const room of rooms.all()) {
      const p = room.engine.state.players.find((x) => x.id === playerId);
      if (!p?.signature) continue;
      res.set({ 'content-type': 'image/png', 'cache-control': 'private, max-age=31536000' });
      return res.send(Buffer.from(p.signature.split(',')[1], 'base64'));
    }
    return res.status(404).end();
  });

  app.use((req, res) => res.status(404).json({ error: 'Not found.' }));
  app.use((error, req, res, _next) => {
    const status = error.status || error.statusCode || 500;
    if (status >= 500) console.error(error);
    const messages = { 404: 'Not found.', 413: 'That file is too large.' };
    res.status(status).json({ error: messages[status] ?? (error.message || 'Server error.') });
  });

  return { accounts, templates, history, promptSets, rooms, stop: () => { clearInterval(sweeper); for (const r of rooms.all()) clearTimeout(r.deadline); } };
}
