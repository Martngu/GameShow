# Meowney Money

A multiplayer cat-cash party game show: boards, buzzers, Who's That? reveals, wagers and Fast Money.
It's **Meowey Time!**

**Version 2.0.0.** Hosting works by room: open `/host` and you get a 4-digit room code. Players go to
`meowney.maevede.cc/play`, type the code, and sign their nameplate. Many groups can host at once.

## 1. Install (needs internet, once)

Install **Node.js 20 or newer** from https://nodejs.org, then:

```bash
cd meowney-money
npm install
```

(The project folder and service are named `meowney-money`. If you already run it from an older folder, either rename that folder to `/opt/meowney-money` or set `WorkingDirectory` in the service file to wherever it lives.)

## 2. Run

```bash
npm run show     # builds the app and starts the server
npm start        # starts without rebuilding
npm test         # game-logic tests
npm run dev      # development with live reload (http://localhost:5173)
```

| Page | Who | Address |
| --- | --- | --- |
| Host dashboard | you | `/host` |
| Big screen | TV / projector | opened from the host page (`Open big screen`) |
| My shows | you | `/templates` |
| Game history | you | `/history` |
| Contestants | players | `/play` + the 4-digit room code |

Open the big screen in its own window, drag it to the projector and press **Turn on sound and go full
screen**. Use "extend" display mode, not "mirror", or the audience will see your answers.

## Lobby

The big screen's lobby has slow floating coins and a looping music track (`public/audio/lobby-loop.wav`,
a generated placeholder). Browsers often block sound until someone taps, so a **Tap to enable music**
button appears; the first tap or key press also starts it. The music fades out smoothly when a round
starts and returns in the lobby. A small **Music on/off** switch is in the top-right corner.

Use your own track by replacing the WAV (same name), or run `node scripts/make-lobby-audio.mjs` to
regenerate the placeholder.

## Host login

Hosts log in with a username and password (stored hashed in `data/accounts/`). The admin account is
`martin`. Set `MARTIN_PASSWORD` in the environment before the very first start to choose its password; if you
do not, a random one is printed once in the server log. On the Cloudflare version, changing the MARTIN_PASSWORD setting resets that password; the Node version never changes an existing account. No password is
stored in the code. Contestant pages (`/play`, `/screen`, shared `/summary` links) stay open.

## Idle rooms

A room with no activity for 1 hour is closed (change this in the host header, "Auto-close when idle", from 15 minutes to 8 hours). About 2 minutes before that, `/host` shows a warning
with a countdown and a **Keep open** button. Any activity (a click on the host page, a buzz from a phone)
also resets the timer.

## Deploying on a domain (nginx + systemd)

See `deploy/nginx.conf` and `deploy/meowney-money.service`.

1. Put the project in `/opt/meowney-money` (never in a folder nginx serves as files: show files contain
   the answers). Run `npm install` and `npm run build`.
2. In the service file set `HOST_PIN` to a long admin password, and the user to run as. Keep
   `PUBLIC_URL=https://meowney.maevede.cc`, `BIND=127.0.0.1` and `PORT=3000`.
3. Enable the nginx site and add HTTPS with certbot (commands are in the file's comments).
   The `/socket.io/` block is required for buzzers; `client_max_body_size 15m` is for picture uploads.
4. `JOIN_HOST` changes the address shown to players if the domain moves.

## Running a game

1. Open `/host`, pick a show at the top and press **Load fresh**.
2. Players join with the room code and sign their nameplate.
3. In the lobby, press **Open** in the buzzer panel to test phones, then pick a round.
4. When done, press **Finish game** for the winner screen, then **Save scores** and share the results.

**Revealing is protected:** hold a reveal button for half a second, or double-click it.

**Buzzing:** the first press to reach the server wins. Then choose Correct / Half / Wrong / Re-show /
Pass / Reset buzzers.

**Picture tiles ("What is this?")**: give any board tile one picture and choose how it appears (see
*Making shows*). The reveal runs on a timer, freezes when someone buzzes, and shows in full with the answer.
(The separate "Who's That?" round is no longer offered in the Add a round menu; shows that already have one
still play and can still be edited.)

**Audio tiles:** in the board editor, click a tile and use **Upload audio** (MP3, WAV, OGG, M4A, FLAC or WebM, up to
15 MB; the player there lets you check it). The question text is optional. When the tile opens, the big screen shows
**AUDIO READY** and the buzzers stay closed. Press **Right arrow** (or **Play** on the host page) to play the clip on the
big screen; the buzzers open as it starts. When someone buzzes in the clip pauses and buzzing stops; **Right = correct**
(points, answer shown), **Left = wrong** (the clip carries on and the buzzers reopen for the others). If nobody buzzes,
hold Right to reveal as usual, or press Left to play the clip again. Phones only show "Listen to the big screen"; the sound
comes from the big screen (press **Turn on sound and go full screen** there once).

**Fast Money:** choose two finalists, press **Start clock**, and double-click (or hold) each answer.
Prompts can come from the bundled starter pack, your own sets, or a pasted/imported list.

**Special tiles:** 2x Points, Steal and High Roller are set per tile in the board editor. There are no
player boosters and no Shields; the host cannot hand out 2x or Steal to a player.

**Point history:** click any entry to halve, void, deduct from or rewrite it. Changes are added as new
lines, so the history stays complete.

## Making shows

Open **My shows**. **Duplicate** copies a show; **Edit** changes rounds, boards, pictures and surveys.
Click a tile to edit it:

- **Double score tile**: worth twice the row's points (also a double penalty for a wrong answer when wrong
  answers lose points). Players only find out when the tile opens. Tick tiles and use *Double score: ON/OFF*
  to change many at once.
- **Picture + Picture reveal**: *Fade in over time* or *Reveal in steps*, with a look of **Faint to solid**
  (any picture; choose how visible it starts, 0 to 95 %) or **Black silhouette to colour** (needs a PNG with a
  transparent background). *Copy picture reveal to ticked tiles* sets up a whole "What is this?" column quickly.

Every page has a navigation bar (Home, Host, Join as contestant, My shows, History), so you never need to edit
the address. Your host room keeps running while you visit other pages.

## Fast Meowney Finale and "play as"

- The Fast Meowney Finale is always the last round of a show. Its points are kept as a separate finale tally and are never added to the normal scores. Winners and ranks use the regular score only; the end screens, the History page, CSV and shared results text show the finale as its own line. Finalists are pre-filled with 1st and 2nd place; the host can change them or use "Use 1st and 2nd place".
- Play as (merge): if someone joins with a new account by mistake, the host opens that player in the players list and picks "Play as..." to assign them to an existing player. The existing player keeps score, signature, boosters, buzz identity and finale tally, the phone carries on as that player, and the extra account is removed. It changes the live game only; no saved file is touched.
- Board editor: drag a tile onto another tile (or onto a row's points box) to swap whole tiles. On phones and tablets use the Up/Down/Left/Right buttons in the open tile panel.

## Your data is safe

Saved games, custom boards, prompt sets and pictures live outside the code and are never overwritten by
an update or rewritten when loaded:

| Folder | Holds |
| --- | --- |
| `games/` | shows (a copy goes to `data/backups/` on the first v2 start) |
| `public/uploads/` | pictures |
| `data/` | `history/` (saved games), `prompt-sets/` (custom Fast Money sets), `config.json` |

The update zip itself contains none of these folders. The two sample shows and their pictures ship in
`seed/` and are copied into `games/` and `public/uploads/` only on the very first start (when `games/` has
no shows yet). So an update is just: unzip over the app folder, rebuild. No `--exclude` list is needed, and
`rsync` without `--delete` never removes anything. A ready script is in `scripts/update.sh`.

Back up these folders together. New fields are filled with defaults when a file is read
(`normalizeTemplate`), and the file itself is left as it was. Browser settings are stored under the `meowney.` prefix; settings saved under the older prefix are moved over automatically the first time they are read.

## Project layout

```
server/    index.js (web + sockets)  engine.js (rules)  rooms.js (rooms, idle warning)
           templates.js  history.js  promptsets.js  network.js
client/    src/views  src/rounds  src/host  src/editor  src/components  src/lib
public/    uploads/ (pictures)  data/ (starter pack)  audio/ (lobby loop)
seed/      sample shows + pictures (first start only)
games/     your shows (created at run time, not in the zip)   data/  history, prompt sets, accounts (run time)
scripts/   make-lobby-audio.mjs    deploy/  nginx + systemd examples    test/  tests
```


## Play-only game packs (give a finished show to friends)

**From the website (admin):** log in as martin, open `/templates`, click **Export** on a show, optionally set a name and access code, press **Build the zip**, then **Download**. The first export downloads Node for Windows and Mac once (the server needs internet for that) and keeps it in `data/pack-cache/`; later exports are quick. The zip has a `READ ME FIRST.txt` with step-by-step instructions for Windows and Mac. On `/templates`, the admin also sees **Who can export**: add other usernames there to give them the Export button too (they must have an account).

**From the command line:**

A pack is one zip with the game, one finished show, and Node.js built in, so friends install nothing.

```
npm run build
npm run pack -- --show <id> --code 1234 --name "Cat Night"
```

- `--show` is the file name in `games/` without `.json`. `--code` is optional: it is asked on the host page.
- `--platform win|mac|all|none` picks which Node programs are bundled (default all; first run downloads them and checks their checksums).
- The pack is made from the CURRENT build and server code, so repack after any update and it plays and looks like the update.
- The zip appears in `packs/`. Friends unzip it and double-click `Start Meowney Money.bat` (Windows) or `Start Meowney Money.command` (Mac). The host page opens, the big screen shows the address phones type on the same network.
- Play-only: the show list, editor, prompt sets, history and uploads are closed. A pack never reads or changes your `games/`, `data/` or accounts.
