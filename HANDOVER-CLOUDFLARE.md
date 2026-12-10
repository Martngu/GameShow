# Cloudflare port: handover (chain of sessions)

Read this whole file first. It is the brief for the next Claude session. The original Node version
(HANDOVER.md, README.md) still works and stays in the repo; the Cloudflare version lives next to it in `worker/`.

## The goal (from the user, Martin)
Run the full Meowney Money game on **Cloudflare, on the FREE plan, with no card and no paid anything**, deployed from a
public GitHub repo, on the user's own domain. One repo, braindead to deploy. The user cannot pay for anything.
The user is not a developer: instructions must be click-by-click and nothing may need a terminal if avoidable.

## RULES FOR THE CHAIN (keep doing this)
1. Work in small, finished steps. After each step run `node --test test/*.test.js` (all must stay green).
2. **Never run out of room.** Be conservative: avoid reading big files whole (use grep, `sed -n`, `cut -c1-160`; `server/engine.js` is
   1815 lines and `server/index.js` 792, read only the parts you need). Stop starting new work while there is still comfortable
   room left. When about two thirds of your room is used, STOP, and do the wrap-up below. Never begin a step you cannot finish.
3. Wrap-up every session: (a) tests green, (b) update the STATUS section of this file and write the next session's brief,
   (c) zip the project (no node_modules, no .git, no dist) as `meowney-money-cloudflare-sN.zip` and send it with SendUserFile,
   (d) tell the user in 3 to 5 plain sentences what is done and what comes next. (e) The next brief must repeat these same rules so the chain continues.
4. Be honest. Session 3 found that the sandbox CAN reach npm (check with `npm ping`; if it works, `npx wrangler dev --local` runs the real workerd). Say clearly what is verified (Node tests, local workerd run) and what is not (anything on real Cloudflare).
5. Do not break the Node version (`npm start` must keep working). The password rule: no real password may appear in the code (public repo).

## Design decisions (made in session 1)
- **One Durable Object, "Hub"** (`worker/hub.js`, SQLite-backed so it works on the free plan) is the whole server: HTTP API, live rooms, saved data.
  Reason: it lets `server/index.js` be ported almost line by line. A single DO is plenty for friend groups. Rooms stay in memory inside it.
- **Static client** from `dist/` via Workers Static Assets (free). The Worker only runs first for `/api/*`, `/ws`, `/uploads/*`, `/avatars/*`.
- **No socket.io.** `worker/mini-io.js` re-implements the small part of the socket.io server API that `server/index.js` uses
  (`io.use`, `io.on('connection')`, `socket.join/on/emit/data/handshake.auth/disconnect`, `io.to(..).emit`, `io.in(..).disconnectSockets`, acks)
  over plain WebSockets. Client needs the matching shim `client/src/lib/wsio.js` (session 3), same wire format (documented at the top of mini-io.js).
  WebSocket URL: `/ws?a=<url-encoded JSON auth>` where auth is `{ role, code, hostKey|screenKey }` exactly like socket.io's `auth`.
- **No Express.** `worker/mini-router.js` is an Express-like router (`app.get/post/put/delete/use`, params, `json()`/`raw()` parsers, error handlers,
  `app.handle(Request, {ip}) -> Response`).
- **No disk.** `worker/vfs.js` is an in-memory file system that saves every change into Durable Object storage (`vfs:<path>` keys).
  wrangler `alias` maps `node:fs` to `worker/fs-shim.js`, so `accounts.js`, `templates.js`, `history.js`, `promptsets.js` work UNCHANGED, sync calls included.
  Call `setVfs(vfs)` once at start (the Hub does). Paths: use virtual dirs like `/data/accounts`, `/games`, `/data/history`, `/data/prompt-sets`.
- **Uploads** (pictures/audio up to 15 MB): `worker/upload-store.js`, 1 MB chunks in DO storage under `up:<name>:*`. Served by the Hub at `/uploads/:file`
  (fall back to static assets for seed pictures). The byte-sniffing code (IMAGE_TYPES/AUDIO_TYPES) in server/index.js is reused with `Buffer`.
- **Cut for Cloudflare:** the "Export a play-only zip" feature (forks processes, downloads Node). Return 404 for `/api/export*`, hide its button; keep `PACK` code out of the Hub.
- **Seed data:** the two sample shows (`seed/games/*.json`) are imported into the bundle as JSON and written into the vfs on first start when `/games` has no show;
  seed pictures (`seed/uploads/*.png`) are copied into `dist/uploads/` by the build so `/uploads/x.png` falls through to static assets.
  `public/data/*.json` and `public/audio/lobby-loop.wav` must also end up in `dist/` (vite has `publicDir: false`; add a copy step or set publicDir).
- **Room survival:** a DO can be evicted when every WebSocket drops for a few seconds (e.g. host refreshes). Persist each room (code, ownerId, hostKey, screenKey,
  idle settings, engine state via whatever `engine` exposes for restoring sessions, check `grep -n "restore\|snapshot\|serialize" server/engine.js`) to DO storage
  after each commit (debounced) and reload in the constructor. Original server kept rooms in memory only, so this is an improvement, not parity.
- **Idle sweeper / game timers:** `setInterval` and `setTimeout` as in index.js work while sockets are open.
- **Accounts:** `scryptSync` may not exist under `nodejs_compat`. Verify in docs (WebFetch developers.cloudflare.com, "nodejs compat crypto"). If missing, switch
  `accounts.js` hashing to WebCrypto PBKDF2 (async) and update `test/accounts.test.js`. New Cloudflare accounts start empty, so old hashes need not stay compatible.
- **Free limits to keep in mind** (check current numbers in the docs before claiming anything): Durable Objects free tier needs the SQLite class (done in wrangler.jsonc migration `new_sqlite_classes`);
  storage values must stay under about 2 MB; WebSocket incoming messages are billed at a 20:1 ratio against the request quota.

## STATUS after session 3
Done: 175 Node tests pass (168 + 7 in `test/wsio.test.js`), AND the Worker was run for real under workerd (`wrangler dev --local`).
- `client/src/lib/wsio.js`: browser socket client (io-like: on/off/emit/timeout(ms).emit/connect/disconnect/connected, backoff reconnect, no queueing
  while offline, a refusal from the server (bad room/key) is reported once and not retried). Option `location` exists so Node tests can use it.
- `client/src/lib/socket.js` picks the client by build mode: `vite build --mode cloudflare` defines `__CLOUDFLARE__` = true and uses wsio; every other build
  (npm start / show / dev) keeps socket.io, so the Node version is unchanged. Known small waste: socket.io-client is still bundled in the Cloudflare build (about 40 KB), not tree-shaken.
- `vite.config.js`: `--mode cloudflare` also copies `seed/uploads` -> `dist/uploads`, `public/data` -> `dist/data`, `public/audio` -> `dist/audio`. Dev proxy has `/ws`.
- `package.json`: script `build:cloudflare`; `wrangler` added as a devDependency (4.172.1). `wrangler.jsonc` got `build.command = npm run build:cloudflare`, so `wrangler deploy`
  builds the client by itself (tested: deleted dist, `wrangler dev` rebuilt it). Cloudflare's "build command" field can then stay empty/default; deploy command `npx wrangler deploy`.
- Export UI: nothing to change. `/api/export/access` answers 404 on Cloudflare and TemplateManager already hides the buttons on failure.
- `scripts/e2e-local.mjs`: end-to-end script against a running Worker using the REAL wsio client: login, seeded shows, create room, refused host key, host+screen+phone connect,
  load show, join, board open, buzz, judge (score 100), phone reconnect, picture upload and fetch, host closes room. PASSES against `wrangler dev --local`.
  How to run: put `MARTIN_PASSWORD=testpass123` in `.dev.vars` (gitignored), start `npx wrangler dev --port 8787 --local` (from a script file or with a trailing `&`; do not
  `pkill -f wrangler` from the same shell command, it kills itself), then `MARTIN_PASSWORD=testpass123 BASE=http://localhost:8787 node scripts/e2e-local.mjs`.

NOW VERIFIED on real workerd (local): `alias node:fs`, JSON `with { type: 'json' }` imports, `run_worker_first` array with `assets.binding`, `new_sqlite_classes` Durable Object,
real WebSockets (101 upgrade), static assets + `/uploads/*` fallback to the bundled sample pictures, `/audio`, `/data`.
STILL NOT VERIFIED (needs a real deploy): Cloudflare free-plan limits in practice, custom domain, Workers Builds with this repo layout, `MARTIN_PASSWORD` as a dashboard secret
(locally it only reaches the Worker through `.dev.vars`, NOT through shell env vars; on Cloudflare use Settings > Variables and Secrets), behaviour after DO eviction.
Important for the guide: if MARTIN_PASSWORD is not set before the first visit, a random password is created and printed ONCE in the Worker logs ("First start: ... got the random password ..."),
and redeploying does not change it (open gap 2 below). Tell the user to set the secret before opening the site.

Done and tested in Node (168 tests pass: 165 old + 3 new in `test/app.test.js`):
- Session 1: `worker/vfs.js`, `fs-shim.js`, `upload-store.js`, `mini-io.js`, `mini-router.js`.
- Session 2 (server port):
  - `worker/app.js`: `createGame({ app, io, uploads, env, baseDir })` = all of server/index.js except PACK mode and export (accounts, rooms, sockets, shows,
    history, prompt sets, uploads, `/uploads/:file`, avatars). `/api/export*` answers 404. `/api/info` reports `canExport:false`, `platform:'cloudflare'`.
    Join address = `JOIN_HOST` or the host of `PUBLIC_URL`, else the address the page was opened on (mini-router now answers `req.get('host')` from the URL).
  - `worker/seed.js`: sample shows written into `/games` on first start only. `worker/hub.js` now mounts the game (seed JSON imported with `with { type: 'json' }`).
  - `worker/index.js`: if the Hub answers 404 with header `x-fallback: assets` for `/uploads/*`, it asks `env.ASSETS` (bundled sample pictures). `wrangler.jsonc` got `assets.binding: "ASSETS"`.
  - Martin's password: `env.MARTIN_PASSWORD`, else random and `console.log`ged once (only when the accounts file is new). `accounts.js` has NO default password any more (random if none given); tests use an explicit one. Old PIN scrubbed from HANDOVER.md.
- Tests: `test/helpers/flow.mjs` plays a full game through fake sockets (login, room, host/screen/phone, load show, join, buzz, judge, reconnect with token, upload and fetch a picture,
  history, sign-up permissions, host closes room). It runs on a real temp folder AND in a child process where `node:fs` is aliased to the Worker shim
  (`test/helpers/alias-fs.mjs`, a resolve hook; this really exercises vfs + shim). `test/helpers/hub-flow.mjs` boots the real `Hub` class on fake DO storage, checks seeding,
  that accounts and shows survive a restart, and the entry's static-file fallback.
- Docs checked this session: `node:crypto` in Workers supports everything except argon2, randomUUIDv7, ed448/x448, DSA/DH keygen, so `scryptSync` is fine. Durable Objects on the
  free plan: SQLite-backed only, CPU 30 s per request default, key+value up to 8 MB, received WebSocket message up to 32 MiB (the page also says 1 GB per object on free; unverified).

NOT verified (no network, nothing ran on Cloudflare): `alias` of `node:fs` in wrangler.jsonc, JSON `with { type: 'json' }` imports under wrangler's bundler,
`run_worker_first` array + `assets.binding`, `new_sqlite_classes`, `setInterval(...).unref` absence (guarded with `?.`), real WebSocket behaviour.
Known gaps / ideas: (1) **Room survival** is not built: if every socket drops and the DO is evicted, live rooms vanish (accounts and shows are safe, they are in storage).
engine has no snapshot API (`grep -n "snapshot\|serialize" server/engine.js` finds nothing), so this needs `engine.state` to be saved/restored; do it after the first real deploy shows whether it matters.
(2) A forgotten random Martin password cannot be reset by redeploying; consider "if MARTIN_PASSWORD is set and differs, reset martin" (needs an accounts API + test) and mention in the guide that the secret must be set BEFORE the first visit.
(3) `generated` password is only visible in dashboard logs, which are short-lived.


## STATUS after session 4
Done: `DEPLOY-CLOUDFLARE.md` (click-by-click guide, dashboard labels checked against current Cloudflare docs: Workers & Pages > Create application > Import a repository, Settings > Variables and Secrets, Settings > Domains & Routes > Add > Custom Domain). 176 tests pass.
- Fixed a real deploy bug: `.gitignore` had `games/` and `data/`, which also hid `seed/games/` and `public/data/` from git (the build imports the seed shows). Now anchored (`/games/`, `/data/`). Proven with a clean `git clone` + `npm ci` + `wrangler deploy --dry-run`: builds, 16 assets, bindings HUB and ASSETS.
- `npm ci` works with the lockfile.
- Open gap 2 closed: if `MARTIN_PASSWORD` is set and differs from martin's current password, it is reset at start (`accounts.setPassword`, called from `worker/app.js`; test added; hub-flow test updated). Node version unchanged.
- Free-plan numbers (docs): DO 100,000 requests/day, WebSocket incoming messages count 20:1, 13,000 GB-s/day, SQLite-backed only; going over makes operations fail until 00:00 UTC, no charge.
- Not done: room survival after DO eviction (gap 1), WebSocket keep-alive ping and dropping socket.io-client from the Cloudflare bundle (gap 3). Decide after the first real deploy.

## NEXT: session 5 (after the user deploys)
Wait for the user's report of real errors (build log, site behaviour). Fix them. Then consider gap 1 and gap 3.
Repeat the RULES FOR THE CHAIN above (small finished steps, tests green, conserve room, wrap-up with updated STATUS + zip `meowney-money-cloudflare-s5.zip` + 3 to 5 plain sentences, be honest about what is verified).

## Naming rule (from the user, added at the end of session 4)
The game is called **Meowney Money**. Nothing may be named after the old working titles (see `LEGACY_PREFIX` in `client/src/lib/storage.js` for the one allowed leftover). Session 4 renamed the last leftovers
(service file folder `/opt/meowney-money`, test temp prefixes, README, HANDOVER.md, comments). The ONLY remaining occurrence is `LEGACY_PREFIX` in
`client/src/lib/storage.js`: browser settings are now stored as `meowney.*`, and values saved under the old prefix are copied over on first read so nobody
is logged out and nobody loses "my shows" (the `ownerId`). `test/naming.test.js` fails if the old name appears anywhere else, and tests the migration.
178 Node tests pass; `wrangler deploy --dry-run` still succeeds. Anything user-facing, any file name, any new text: Meowney Money.
