# Meowney Money - handover after milestone 4 (v2.0.0)

Folder/service name is `meowney-money` (renamed from the old internal name in session 4).

## Done
Items 1-10 are implemented. 83 tests pass; the client bundles with esbuild (react, framer-motion and socket.io-client external).

## Not verified (no network in the build sandbox)
- `npm install` and `vite build` were not run. Run `npm install && npm test && npm run build` first, then open /host, /screen, /play.
- Express routes (`/audio`, idle warning events) are syntax-checked and the logic behind them is unit tested, but not run against a live server.
- Styling (Tailwind), lobby particles, music autoplay behaviour and the scrollbar fixes have not been looked at in a real browser.

## Rules carried forward
- Data Preservation Rule: never overwrite or wipe `games/`, `public/uploads/`, `data/` (incl. `data/history/`, `data/prompt-sets/`). Schema changes migrate safely (`normalizeTemplate` fills defaults; files are never rewritten on load). localStorage prefix is `meowney.` (old-prefix values are migrated on read, see client/src/lib/storage.js); folder/service name is `meowney-money`.
- Progressive Handover Rule: at roughly halfway through the remaining scope, or when response/context/usage is long or near a limit, stop at a natural milestone, summarise done vs remaining, and output a complete "Next Handover Prompt" that repeats BOTH rules (and tells the next session to do the same).

## Files created or modified in milestone 4
Created: client/src/components/LobbyParticles.jsx, client/src/host/IdleWarning.jsx, client/src/lib/music.js, client/src/lib/useLobbyMusic.js, client/src/lib/idle.js, public/audio/lobby-loop.wav, scripts/make-lobby-audio.mjs, test/rooms.test.js, test/lobbyMusic.test.js
Modified: server/index.js, server/rooms.js, server/network.js, server/print-ip.js, vite.config.js, client/src/views/ScreenView.jsx, HostView.jsx, PlayView.jsx, Home.jsx, client/src/lib/socket.js, client/src/components/AutoFitText.jsx, client/src/styles.css, README.md, package.json, HANDOVER.md, deploy/meowney-money.service (removed a blank comment line only)

## Follow-up (same day)
Added: double-score tiles, tile picture reveal style (faint-to-solid with start opacity / black silhouette) for any picture type, "Who's That?" removed from the Add-a-round menu (existing ones still work), SiteNav on Host/Editor/Shows/History plus Home links on /play, CatCoin now uses the supplied cat icon (client/src/assets/cat.png on a gold coin). 91 tests pass.
Files created: client/src/components/SiteNav.jsx, client/src/assets/cat.png, test/tiles.test.js
Files modified: server/engine.js, server/templates.js, client/src/lib/reveal.js, client/src/lib/templates.js, client/src/components/CatCoin.jsx, RevealImage.jsx, client/src/rounds/BoardStage.jsx, client/src/host/HostBoard.jsx, client/src/editor/BoardEditor.jsx, client/src/views/HostView.jsx, TemplateEditor.jsx, TemplateManager.jsx, HistoryPage.jsx, PlayView.jsx, README.md
Note: Vite handles the PNG import natively; the esbuild check needs `--loader:.png=file`.

## Session 5 (v2.0.1)
Done:
- Remote logic (client/src/lib/remoteLogic.js, tested in test/remote.test.js): someone buzzed, Right = correct, Left = wrong (then buzzers reopen for the others). Nobody buzzed: hold Right reveals the answer, Left re-shows and reopens. After the answer is shown or awarded, Right = back to board (marks played). 700 ms guard against double taps.
- Double-score tiles: server plays the `double` hype cue (sound.js, also on the Test card sound list), the big screen shows a full-screen DOUBLE SCORE banner for DOUBLE_INTRO_MS (2600) before the question; phones show "DOUBLE SCORE! Get ready." The tile clock (picture reveal, disappear timer) starts after the banner.
- "Test card" button now in the host header (the panel is also still in the right column).
- Scoreboard top padding fixed: the "Buzzed in" label was clipped by overflow-x-auto.
- Host board: big "Done, back to board" button (full width row, 2/3), "Back, keep tile" next to it.
Tests: 96 passing. npm install / vite build still NOT run (no network). Client files only syntax-checked with tsc. Nobody has seen it in a browser.
Rules: Data Preservation Rule and Progressive Handover Rule still apply as stated in earlier sections.

## Session 6 (v2.0.2) wager and draw
- Steps now: 1 Open wagers, 2 Show question and start drawing, 3 Lock drawings (only locks; phones say "Drawings are locked" and whether theirs was sent; the question stays on screen).
- Host sees every drawing privately (large, labelled "Private" or "On big screen"). Per contestant: "Reveal this drawing" (new action `wager.spotlight`, state `focus`, shows only that drawing, large, on /screen) and "Hide it again". "End spotlight", "Show all drawings on big screen", "Hide all drawings from big screen" kept.
- Engine already hid/showed drawings correctly (tested). The "not working" cause was UI: the host list always shows drawings and the screen cards were tiny. Screen drawing row is now taller.
- Tests: 97 pass. Still no npm install / vite build / browser check.
- Rules: Data Preservation Rule and Progressive Handover Rule still apply.

## Session 7 (v2.0.3) idle auto-close
- Default idle time is now 1 hour (server/rooms.js IDLE_MS). Host picks 15 min to 8 hours in the host header ("Auto-close when idle"); server clamps 5 min to 12 h (`host:set-idle`, rooms.setIdleMinutes). The choice is remembered in this browser (`meowney.idleMinutes`) and re-sent on reconnect. The 2-minute warning and "Keep open" are unchanged.
- Tests: 98 pass (the two old 10-minute tests were updated to the 1-hour default). Still no npm install / vite build / browser check.
- Rules: Data Preservation Rule and Progressive Handover Rule still apply.

## Session 8 (v2.0.4) temporary host password
- Host password is `<redacted>` (server/index.js ADMIN_PIN; `HOST_PIN` env overrides). TEMPORARY, the user plans a better login. data/config.json is no longer read or written for this (old random pin ignored, file untouched).
- Server `needHost` guards POST /api/rooms, /api/history*, /api/templates, /api/prompt-sets, /api/uploads (401 wrong/none, 429 locked after 8 tries/min). /api/admin returns { admin, blocked }. /play, /screen, /summary stay open. Same-computer access skips the prompt when PUBLIC_URL is unset.
- Client: components/HostGate.jsx wraps /host, /templates(/id), /history(/id) in main.jsx; the browser stores the password once in `meowney.pin`.
- Not run: no server or browser here (node --check only). Tests unchanged at 98. Still no npm install / vite build.
- Rules: Data Preservation Rule and Progressive Handover Rule still apply.

## Session 9 (v2.0.5; version badge added: package.json version, vite define __APP_VERSION__, components/VersionBadge.jsx shown by HostGate. Bump package.json each session.)
## Session 9 (v2.0.5) wager and draw fixes
- Live drawing: phones stream the drawing to the host as they draw (SignaturePad liveMs=400, `player:drawing` on every snapshot); no "Send" button. The host lock ("3. Lock drawings") stops it.
- Wager auto lock-in: phones send `player:wager-draft` (debounced). On step 2 (or 3) the server (`lockWagers`) turns each typed amount into the wager, reveals all wagers on the big screen with "Wagered X of Y" (Y = total before the wager, stored in w.before), and the host sees "Typing N (locks in when you move on)" before that.
- Judging: Correct, Wrong, Reveal this drawing, Hide it again are always pressable. A verdict can be changed; the earlier effect is reversed with a ledger entry (w.applied). Cause of the dead buttons: a verdict from an earlier try was blocking re-judging.
- Tests: 99 pass. Still no npm install / vite build / browser check. Rules (Data Preservation, Progressive Handover) apply as before.

## Preset Pack and Prompt Architecture Spec (for the session that swaps in the real Family Feud spreadsheet and adds "Use gameshow answers")
1. Files and schema
   - Bundled starter pack: `public/data/gameshowguy-6-answers.json` (NOT client/public). Read-only, shipped with the code. Shape:
     `{ "pack": { id, title, label, version, readOnly, answersPerPrompt: 6, notice }, "prompts": [ { id: "starter-001", category: "Cats", prompt, answers: [ { text, points } x6 ] } ] }` (24 prompts, made-up points). `category` exists only in the pack; it is dropped when a prompt is copied into a show or set.
   - Custom sets: `data/prompt-sets/<id>.json`, id matches `^[a-z0-9][a-z0-9-]{0,63}$`. Shape: `{ id, name, schema: 1, ownerId, origin ("" or e.g. "gameshowguy-6-answers"), updatedAt, prompts: [ { id, prompt (<=300), notes (<=600), answers: [ { text (<=80), points (0-100 int) } ] (<=12) } ] }`, max 300 prompts. Written only by an explicit save (atomic temp file + rename), never on load. Damaged files are reported, never deleted.
   - Prompt inside a show (Fast Money round, template state and games/*.json): `{ id, prompt, notes, answers: [ { text, points } ] }`, max 15 per round (server/templates.js, `list(r.prompts, 15)`). `blankPrompt()` in client/src/lib/templates.js gives 5 empty answers with points 40/25/15/10/5.
2. Loading and serving
   - The pack is a static file: server/index.js serves `public/data` at `/data` (`express.static`, 1 h cache); the client fetches it with `api.starterPack()` (client/src/lib/api.js, GET /data/gameshowguy-6-answers.json). No server-side validation of the pack. To replace it: keep the same shape (or add a new file and a second fetch), keep `readOnly: true`, fix the `notice` text ("made-up sample values"), and update the pack id (it is stored in a set's `origin`).
   - Custom sets: REST under `/api/prompt-sets` (GET list, GET/PUT/DELETE `:id`, POST create, POST `:id/duplicate`), all behind the host password (`needHost`). Server normalizer: `normalizePromptSet` in server/promptsets.js (limits as above); store: `createPromptSetStore`. Show side normalizer: `normalizeTemplate` in server/templates.js. Client importer/parsing: client/src/lib/importPrompts.js (`parsePromptText` for JSON/CSV/TSV, `toEditorPrompts(prompts, makeId)` gives prompts new ids and fills `notes`, `promptsToCsv`, `LIMITS`, `defaultPoints`). A spreadsheet export can go straight through `parsePromptText` (wide layout "Question, Answer 1, Points 1, ..."), so converting the Family Feud sheet needs no new parser; to bundle it, convert to the pack JSON shape once (script in scripts/).
3. Consumers and where to wire "Use gameshow answers"
   - client/src/editor/PromptPicker.jsx: tabs `PackTab` (fetches pack, search/topic filter, checkbox list, `ActionBar` -> `onAdd(chosen)`), `SetsTab` (custom sets, `SetEditor`), `PasteTab`. Props: `capacity`, `onAdd(prompts)`, `onClose`, `addLabel`.
   - client/src/editor/FastMoneyEditor.jsx: opens PromptPicker; `onAdd` pushes into `round.prompts` (cap 15, MAX_PROMPTS); renders one `PromptCard` per prompt (client/src/editor/PromptCard.jsx edits `prompt`, `notes`, `answers[]`).
   - client/src/views/TemplateEditor.jsx: "Fast money from prompts" opens PromptPicker and creates a new Fast Money round (`blankRound('fastmoney')`, `made.prompts = prompts.slice(0, 15)`). BoardEditor.jsx and the wager/silhouette editors do not use prompt sets.
   - Suggested wiring: (a) add a shared helper `pickRandomPrompts(pool, n, excludeIds)` in client/src/lib/importPrompts.js (or a new lib/gameshowAnswers.js) that returns copies through `toEditorPrompts`; (b) in FastMoneyEditor add "Use gameshow answers" (replace all: fetch pack via `api.starterPack()`, confirm before overwriting, take up to 15 random prompts) and in PromptCard a per-prompt "Randomize" that swaps `prompt` and `answers` from a random pack prompt not already used in the round (keep `id` and `notes`); (c) both go through `update((r) => ...)`, so autosave/dirty handling stays as it is; never write into the pack file or existing sets; (d) cap at 15 and 12 answers; (e) add a test next to test/promptsets.test.js and test/importPrompts.test.js.

## Session 10 (v2.0.6) gameshow 7-answer preset list
- Added public/data/gameshowguy-7-answers.json (739 prompts, 7 answers each, uploaded by the user; copied unchanged, read-only). Fetched by `api.presetPack()`; helpers in client/src/lib/presetPool.js (`loadPresetPool`, `pickRandomPrompts`).
- Fast Money editor: "Use preset list (7 answers)" replaces every prompt with random ones (same count, 5 if empty, max 15; asks first if anything is filled in). Each prompt card has "Randomize" (swaps prompt and answers, keeps id and host notes, avoids questions already in the round).
- Not done: the 7-answer list is not yet a tab in PromptPicker (browse/search/select); only the starter pack tab is. Randomize is not in the custom-set editor cards (onRandomize prop is optional, pass it there if wanted). This also fulfils the "Use gameshow answers" plan in the spec above, with the 7-answer file as the pool.
- Tests: 100 pass. Still no npm install / vite build / browser check. Rules (Data Preservation, Progressive Handover) apply as before.

## Session 11 (v2.0.7) milestone 1 of 2 (its "NOT done yet" list is superseded by Session 12)
Done:
- Wager and draw: phones still see their own drawing after "Lock drawings" (me.wager.drawing); spotlighting a drawing on the big screen keeps the question visible (smaller) above it.
- Fast Meowney Finale (renamed in labels and the sample show; internal round type is still `fastmoney`): answers are single tap (no hold). Custom typed answer (`fast.custom`, 0 points by default, 80 chars) and editable points for any entered answer (`fast.setPoints`). Answers are now PRIVATE on the big screen by default (covered = [true, true], also after `fast.active`).
- Grand reveal (`fast.grand` modes start / next / all / back / off): order is finalist 1 answer 1, finalist 2 answer 1, finalist 1 answer 2, and so on; totals on the big screen tally only what has been revealed; "Reveal all at once" is there. Host panel "Grand reveal on the big screen".
- Tests: 101 pass. Still no npm install / vite build / browser check.

NOT done yet (milestone 2), in this order:
1. Finale scoring is separate: the Fast Meowney Finale must ALWAYS be the last round (enforce in the editor and normalizeTemplate order on load, never rewriting saved files; move it last when running/saving a new copy). Finalists are chosen manually by the host but pre-filled with 1st and 2nd place by the score before the finale. Its points must NOT go into the normal scores: `fast.bank` currently calls record(...) on the player score; change it to keep a separate `finale` tally per player. History and the end/winner screens (lib/share.js, summary, History page, saved game records) show the final score for everyone, then the finale points as a separate line. Saved history files must stay readable (default finale to none; never rewrite old files).
2. Merge / "play as": a new joiner (new account) can be assigned by the host to play as an existing player (host-only action in the host players list), taking over that player's score, signature, boosters and buzz identity; host can then kick the new account. Needs engine action (e.g. `player.mergeInto`), socket session remap so the phone keeps working, tests.
3. Drag and drop for board tiles in client/src/editor/BoardEditor.jsx: drag a clue card to another row/column (or to another value) so question, answer and extras move together instead of copy-paste; keep keyboard fallback buttons.

## Session 12 (v2.0.8) milestone 1 of 2: separate always-last finale
First session WITH network: `npm install`, `npm test` (101 passed) and `npm run build` (vite) all ran clean, no build fixes were needed. Still no live server or browser check (UI changes were only built, not looked at).

Done:
- Finale is always last: `finaleLast()` (server/engine.js, stable partition, exported) is used by `normalizeTemplate` (in memory on load, so a file on disk is only reordered when someone saves it on purpose; test proves loading/listing never rewrites a file) and by `engine.loadShow`. Restored saved sessions are left as they were. Editor (client/src/lib/templates.js `addRound`, `canMove`, `finaleLast`; TemplateEditor.jsx): new rounds are inserted before the finale, the finale is added at the end, Move earlier/later is disabled when it would pass the finale.
- Finale scoring is separate: `state.finale` (playerId -> points) and `state.finaleLedger`. `fast.bank` no longer touches `p.score` or the regular ledger. New actions: `finale.set` (host correction), `fast.prefill`. `fast.reset` keeps the finale tally (a replay adds on top, as before). Removing a player drops their tally; `game.reset` clears it. Old saved sessions restore with an empty tally.
- Finalists are pre-filled with 1st and 2nd place by regular score (`topTwoIds`), following the scores until the host picks by hand (`f.manual`) or an answer/bank exists; `fast.prefill` ("Use 1st and 2nd place") resets to that.
- End of game: `standings()` rows have `finale`; WinnerScreen, WinnerPanel, phone FinalResult show the finale as a separate line; winners/ranks use the regular score only. `summary()` adds `finale: [{name, points}]`, `finaleLedger`, and `finale` on each players row. HistoryPage shows a separate finale block, finale history table and CSV section; records without these fields (older files) render exactly as before and are never rewritten. share.js `resultsText` adds a separate "Fast Meowney Finale (separate)" block only when someone has finale points. WinnerPanel `standingsKey` includes finale.
- Host: HostFastMoney has a per-finalist editable finale tally, "Use 1st and 2nd place", and "Add to the finale tally".
- EXTRA requested this session: when the host marks a buzzer correct (or half) the answer is now revealed and the question comes back from hold (`state.hidden = false`), for board tiles and silhouettes (engine `judge`). This also covers the remote Right button. Wrong answers do not reveal.
- Tests: 114 pass (new test/finale.test.js; test/engine.test.js bank test and test/winner.test.js standings keys were updated on purpose for the new contract).

NOT done yet (milestone 2), in this order:
1. Merge / "play as": a new joiner (new account) can be assigned by the host to play as an existing player (host-only action in the host players list, client/src/host/PlayersPanel.jsx), taking over that player's score, signature, boosters and buzz identity; host can then kick the new account. Needs engine action (e.g. `player.mergeInto`), socket session remap in server/index.js so the phone keeps working (the phone's token must now resolve to the target player), finale tally moves with it, tests.
2. Drag and drop for board tiles in client/src/editor/BoardEditor.jsx: drag a clue card to another row/column (or to another value) so question, answer and extras move together instead of copy-paste; keep keyboard fallback buttons.
Also still worth doing: open /host, /screen, /play in a real browser (nobody has seen the UI), and add the finale mention to README.md.

## Session 13 (v2.0.9) milestone 2 of 2: play-as merge and tile drag-and-drop
Sandbox had NO network this time: `npm install` failed, so `vite build` and any JSX compile check were NOT run (server/index.js passes `node --check`; `npm test` = 117 passing). First thing next session: `npm install && npm test && npm run build`, fix any JSX typo in client/src/editor/BoardEditor.jsx or client/src/host/PlayersPanel.jsx if the build complains.

Done:
- Merge / "play as": engine action `player.mergeInto { fromId, intoId }` (server/engine.js). The target keeps score, signature, boosters, buzz identity and finale tally; the new account's token(s) are added to the target as `tokens[]` (`findByToken` checks `token` and `tokens`, so phone resume works); the new account is removed (removePlayer cleans buzz, lockouts, finalists). Nothing is copied from the new account. In-memory only, no saved file touched. server/index.js `host:action` remaps live phone sockets from the new id to the target and marks it connected before broadcasting. Host UI: "Play as... (merge)" dropdown with a confirm in each player's editor (client/src/host/PlayersPanel.jsx).
- Drag and drop for board tiles: `swapClues(round, from, to)` in client/src/lib/templates.js swaps whole tiles (question, answer, notes, picture, flags, id) between any two cells. BoardEditor: drag a tile onto another tile, or onto a row's points box (same column, that row); highlight ring on the target. Keyboard fallback: Up/Down/Left/Right buttons in the open-tile panel (swap with neighbour). Swap rather than overwrite, so nothing is lost.
- Tests: test/merge.test.js (3 new). 117 pass.

Remaining / worth doing:
- Run the real build, then open /host, /screen, /play and try merge with two phones and tile dragging in a browser (nobody has seen the UI).
- Add finale + merge mention to README.md.
- Possible: drag support on touch screens (HTML5 drag events do not fire on most phones; the buttons are the fallback there).

## Session 14 (v2.0.10) verification and README
Sandbox had NO network again: `npm install` crashed (partial node_modules, no vite), so `npm run build` (vite) could NOT run. Instead:
- `npm test`: 117 passing, 0 failing.
- Offline esbuild (/opt/npm-tools) bundled client/src/main.jsx (all JSX, CSS stubbed, react/framer-motion/socket.io-client external, PNG as file): no errors. BoardEditor.jsx and PlayersPanel.jsx compile cleanly, so no JSX typo fix was needed. This does not cover Tailwind/Vite plugin behaviour.
- README.md: added "Fast Meowney Finale and play as" section (finale separate/last, merge, tile drag and button fallback).
- package.json version 2.0.10. No code, data, games/, uploads or data/ files touched.

Remaining / worth doing:
- On a machine with network: `npm install && npm test && npm run build` (real vite build).
- Open /host, /screen, /play in a real browser; try merge with two phones and tile dragging (nobody has seen the UI).
- Possible: touch-screen drag support (buttons are the fallback).

## Session 15 (v2.0.11) Fast Meowney host UI and merge clarity
User feedback from a real browser (first UI look). Still NO network: vite build not run; offline esbuild bundle of client/src/main.jsx OK; 119 tests pass.
- Bug fixed: host answer rows in HostFastMoney had no `btn` class, so they looked like plain text ("no buttons").
- "Remove answer" and Skip / Hold-board row now sit directly under the answer buttons; each entered answer also has its own Remove button.
- Clear progress: "Prompt N of M" badge, red pulsing "LAST PROMPT (M of M)", answered count, "All answers are in" notice, prompt pills show points or "open" (last is labelled), per-finalist entered-answers table with total and "N to goal".
- Sound: every private entry plays the same neutral `survey` cue (a no-match no longer plays `wrong`); the goal-reached fanfare no longer plays during private entry (state.celebrated still set). `duplicate` cue kept (existing test).
- Final score: host box "Final score (only you)" (hidden, Peek) plus `fast.finalScore {show}` which shows/hides a full-screen FINAL SCORE banner on /screen (view `finalShown`, `finalTotals` only sent when shown; plays fanfare). The grand-reveal running tally is unchanged.
- Merge: one "Merge" panel at the top of Players (1 new account, 2 existing player, live sentence "X's phone will take the place of Y"). Old per-player dropdown removed. Merged account is no longer deleted outright: `state.merged` records {id,name,intoId,intoName,at,avatar}, host-only (hostView `merged`, never on screen/phones), listed as "Merged accounts (inactive)" with `player.forgetMerged {id}` ("Clear from list"). The account is still removed from players, scores, buzz and finalists. Saved sessions without `merged` load as empty.
- Tests added: merge record and clear; fast no-match cue / no fanfare / final score hidden until shown.
Remaining: real `npm run build`, browser check of all of the above (esp. merge direction and the FINAL SCORE banner), touch drag.

## Session 16 (v2.0.12) Milestone 1: Fast Money flow and timer UX
Still NO network: `npm run build` (vite) could not run (vite not installed). Offline esbuild bundle of client/src/main.jsx (`--loader:.png=file`, CSS empty, react/framer-motion/socket.io-client external) compiled cleanly. `npm test`: 123 passing, 0 failing (117 old + 4 new, 2 old assertions updated for the new `prompt` field).
Done:
- Next control: "Next prompt" button beside the "Prompt N of M" badge and a "Next" button beside the question text in client/src/host/HostFastMoney.jsx (engine action `fast.next`, stops at the last prompt). Marking an answer already jumps to that finalist's next unanswered prompt (unchanged).
- Readback line under the question: "The question was ..., A said X, survey says N" for each finalist who answered that prompt.
- Grand reveal: "Reveal next" is now "Next (reveal)"; each step moves `promptIndex` to the prompt being revealed (Back moves it back). Host sees "The question was ..." under it.
- Big screen (client/src/rounds/FastMoneyStage.jsx): the header shows the question being revealed (`round.revealPrompt`) during the grand reveal, and every visible answer row shows its question in small text above the answer (`row.prompt`, only sent when the row is uncovered or revealed; covered rows still send nothing).
- Configurable clock: host "Clock length" row (15/25/30/45/60 + custom, 5 to 300 s) calls `fast.setDuration`. Stored per run in fast state `timerSec` (null = round setting, default 25 s). Reset clock and Reset fast money use it (reset fast money returns to the round default). Template files untouched; `fastData.timerSec` is new and simply defaults to null for saved sessions.
- Timer panel (client/src/host/TimerPanel.jsx): 10/20/30/60 presets now set and start at once (`timer.set` accepts `start: true`); added "Set & start" for the custom box (plain "Set" kept).
Files modified: server/engine.js, client/src/host/HostFastMoney.jsx, client/src/rounds/FastMoneyStage.jsx, client/src/host/TimerPanel.jsx, test/finale.test.js, test/engine.test.js, package.json, HANDOVER.md. No games/, public/uploads/ or data/ files touched.
Remaining:
- Milestone 2 and Milestone 3 (scope as given by the user in the next sessions).
- Real `npm install && npm test && npm run build`, and a browser check of the Next buttons, the reveal question text on /screen, the Clock length row and the instant-start presets (nobody has seen them).

## Session 17 (v2.0.13) Milestone 2: Wager / Draw flow, bigger drawings, no overlap
Still NO network: `npm install` failed, so `vite build` is unverified. Offline esbuild bundle of client/src/main.jsx (`--loader:.png=file`, CSS empty, react/framer-motion/socket.io-client external) compiled cleanly. `npm test`: 127 passing, 0 failing (123 old + 4 new; one old assertion "not open yet" replaced because wagering now auto-opens).
Done:
- Auto-open: `round.goto` into a wager round opens wagering (phase `wagering`, `open` cue) if the round is still `idle`. A round already in progress is never touched when you come back to it. `wager.reset` also restarts at "wagers open". Old `wager.open` button still works.
- Step machine, engine actions `wager.next` / `wager.back` (never fail, never touch scores): wagers open -> question + start drawing (locks typed wagers) -> lock drawings -> Drawing A -> B -> ... -> last drawing -> reveal answer. Only contestants who sent a drawing are stepped through (table order). After the answer shows, extra Right presses return a notice and change nothing; points are awarded by hand with Correct/Wrong (verdicts were already idempotent and reversible). `wager.back` only walks the reveal back (answer -> last drawing -> ... -> none); it never reopens drawing.
- Host view gets `nextLabel` (what Right will do, null when the answer is showing).
- Remote / keyboard: `remoteDecision` takes `ctx.isWager` (HostView sets it): Right = `wager.next`, Left = `wager.back`, no hold, no buzzer reopen. The 700 ms double-tap guard in useRemote still applies.
- Host UI (client/src/host/HostWager.jsx): a gold "Next: <step>" button plus Back at the top; the old manual step buttons moved into a "Manual controls" fold-out; private drawings are taller (h-64).
- Big screen (client/src/rounds/WagerStage.jsx) rewritten: every block owns a slot (shrink-0 vh heights or flex-1 min-h-0 overflow-hidden); pictures are `absolute inset-0 object-contain` in a relative box so they cannot push text. Spotlight takes the rest of the screen (header compacts, question becomes a one-line 11vh banner, answer bar 10vh, slim text-only strip of contestants 13vh with the active one highlighted). Without a spotlight, the contestant cards get flex-5 so drawings are larger. Verdict shows next to the name in the spotlight.
Files modified: server/engine.js, client/src/lib/remoteLogic.js, client/src/views/HostView.jsx, client/src/host/HostWager.jsx, client/src/rounds/WagerStage.jsx, test/remote.test.js, package.json, HANDOVER.md. No games/, public/uploads/ or data/ files touched.
Remaining:
- Milestone 3 (the main board cards / flow; the user describes the scope in the next message).
- Real `npm install && npm test && npm run build`, and a browser check on /screen of the spotlight size and that nothing overlaps at 16:9, 4:3 and with 2 vs 6 contestants; check Logitech Right/Left in a real browser (nobody has seen any of this).

## Session 18 (v2.0.14) Milestone 3: Board cards (Steal, Shield, High Roller) and smoother board flow
Still NO network: `vite build` unverified. Offline esbuild bundle of client/src/main.jsx (`--loader:.png=file`, css empty, react/framer-motion/socket.io-client external; esbuild at /opt/npm-tools) compiled cleanly. `npm test`: 135 passing, 0 failing (127 old + 8 new; 2 old tests adjusted for passive Shields).
Design:
- Tiles now have `clue.card`: none | double | steal | shield | risk (shown as "High Roller"). `doubleScore` stays in step (card === 'double'); old shows with only `doubleScore: true` still mean 2x (`cardOf` in engine.js, client/src/lib/cards.js; `normalizeTemplate` fills `card`, files are never rewritten).
- Banner: every card tile shows a full-screen slam-in banner (`CardBanner` in BoardStage.jsx, same animation as old DOUBLE SCORE, per-card colour) for DOUBLE_INTRO_MS; phones show "<BANNER> Get ready". `question.card`, `cardName`, `introMs` in the view.
- Steal card: winner is right -> normal award, then the same points are taken from a rival (host picks `board.stealFrom {playerId|null}`, default = current leader, never the winner). Wrong answer steals nothing. Booster Steal still works too.
- Shield: the old "arm a Shield" mechanic is gone. A Shield tile gives the correct-answering winner one Shield (`boosters.shield`, max 9). A held Shield is passive: it auto-blocks the next point loss (penalty or steal) and is used up. `arm`/phone buttons for shield removed (engine refuses). Scoreboards show a held Shield as active (`armed.shield` is derived). Default starting Shields per show is now 0 (was 1); explicit settings in saved shows are unchanged. PlayersPanel still lets the host +/- Shields.
- High Roller: open tile -> banner -> `risk.choose {playerId}` (everyone else added to buzz.lockedOut, buzzers closed, question text hidden on screen/phones, "X is placing a wager" panel) -> wager by host (`risk.set`, `risk.lock {amount}`) or on the chosen phone (`player:risk {amount, lock}`, RiskPanel in PlayView) -> locked: clock starts, buzzers open per the show's autoOpenBuzzers (else host presses Open), only the High Roller can buzz/be judged. Max wager = max(own points, biggest tile value); 0 allowed. Right = +wager, wrong = -wager (always, regardless of deductOnWrong), half = half. `risk.reset` starts over (scores untouched). `buzz.open/reopen/reset` are refused while the wager is pending; remote Right/Left show a hint instead (`riskPending` ctx in remoteLogic/HostView; useRemote handles `say` on Back).
- Editor: BoardEditor has a "Card on this tile" select and bulk buttons per card. TemplateEditor label "Starting Shields each".
- Host flow (HostBoard.jsx rewritten): the open-question panel and the tile grid share one slot (grid hidden while a question is open, "Peek at the other tiles" toggle). Opening/closing only scrolls if the slot is off-screen. Done / Back buttons are sticky at the bottom. Opening another tile while one is open asks first. Cause of the old jump: the aside sits above the board on narrow screens and the panel pushed the grid down.
Files modified: server/engine.js, server/templates.js, server/index.js, client/src/lib/cards.js (new), remoteLogic.js, useRemote.js, client/src/host/HostBoard.jsx, PlayersPanel.jsx, client/src/rounds/BoardStage.jsx, client/src/editor/BoardEditor.jsx, client/src/views/HostView.jsx, PlayView.jsx, TemplateEditor.jsx, test/engine.test.js, test/remote.test.js, package.json (+lock). No games/, public/uploads/ or data/ files touched.
Browser-check notes (nobody has seen any of this): all four banners on /screen at 16:9; High Roller end-to-end with a phone (wager box, lock, locked-out buzzers on other phones); HostBoard scrolling on a phone-sized window and the sticky Done bar; Steal target buttons; Shield plate shows active after winning; Editor select/bulk buttons; real `npm install && npm run build`.
Remaining ideas: a Steal/High Roller sound of its own (reuses steal/booster cues), cap Steal at the rival's points if wanted, show the High Roller's wager on phones of others.

## Next Handover Prompt (paste into the next session)
Continue building "Meowney Money". Folder and service name is meowney-money. I attach the latest meowney-money zip (v2.0.14) with HANDOVER.md. Read it first, especially Session 18 (Milestone 3: board cards Steal / Shield / High Roller and the smoother board flow are DONE in code, browser-unverified). Run `npm install && npm test && npm run build` (earlier sandboxes had NO network; expect 135 passing tests; offline check: esbuild with `--loader:.png=file`, e.g. /opt/npm-tools/node_modules/.bin/esbuild).

Data Preservation Rule (apply now, carry forward): Never overwrite or wipe `games/`, `public/uploads/`, or `data/` (including `data/history/` and `data/prompt-sets/`). Migrate schemas safely (`normalizeTemplate` fills defaults; files are never rewritten on load). localStorage prefix is `meowney.` (with a migration from the old prefix) and the folder and service name is `meowney-money`.

Progressive Handover Rule (apply now, carry forward): At roughly halfway through the remaining scope, or when your response, context or usage is long or near a limit, stop at a natural milestone, summarize what is done vs. remaining, and output a complete "Next Handover Prompt" that explicitly repeats BOTH this Progressive Handover Rule and the Data Preservation Rule. Instruct any next session to do the same if stopping early or hitting limits.

Scope: fix whatever the browser check of Session 18 finds, then whatever I describe in my message. At the end bump package.json (currently 2.0.14), update HANDOVER.md, run npm test and the build check, and finish with the next handover prompt.

## v2.0.15 fixes
- Wager and draw: Back now steps all the way back (answer -> drawings -> drawings open again -> wagers open again). Reopening wagers hides the wagers, keeps what was typed, and takes back any awarded points with ledger lines. Left arrow / remote Left does the same.
- Contestants get a sticky "Lock in drawing" / "Change drawing" button (and the wager lock button is sticky too), so small phones never hide it. The host sees "Locked in" and can let someone edit again. New host switch hides the question from the big screen (phones still get it to draw).
- High Roller phone panel is no longer squeezed or clipped; its Lock in button is sticky and the buzzer is hidden for the chosen player.
- Shields, 2x and Steal boosters for players are removed entirely (engine, views, host panel, phone, nameplates, show settings). 2x, Steal and High Roller stay as tile cards. Old shows with a Shield tile load as plain tiles; files are not rewritten.
- Fast Meowney Finale: a row no longer repeats the question already shown in the title.
- Host panels fold away (Test card, Timer, Players, Point history, wager contestants, header "More"); the choice is remembered per browser.
- Tests: 139 pass. vite build and a browser check were not run (no network).

## v2.0.16 accounts and High Roller
- High Roller phone panel has a slider; the amount streams to the host as it moves. The player's "Lock in" only marks `risk.playerLocked`; the host sees the amount and a "pressed Lock in" badge and presses "3. Next: reveal the question" (`risk.lock`). The player can take it back with "Change wager" until then.
- Host accounts: server/accounts.js (data/accounts/accounts.json + sessions.json; scrypt hashes, hashed session tokens, 90 day sessions). "martin" is created on first start if missing (password from MARTIN_PASSWORD env, else random on the very first start); he is the admin and sees/edits every show. Anyone can sign up on /host (3-24 chars a-z 0-9 _ -, password 6+). The old shared PIN and the browser-made owner id are gone; the owner of shows, history, prompt sets and rooms is now the account id. Shows with no owner (the shipped ones) are treated as martin's.
- Public/private: the existing `shareable` flag, now labelled "Public board". Others can see and duplicate a public board but never edit or delete it; private boards are invisible to others. Toggle in the editor header and on each card in My shows.
- Client: components/LoginGate.jsx replaces PinGate; HostGate shows "Signed in as ... / Log out"; api.js sends `x-session`.
- Not run: no node_modules here, so the server and build were not started. 143 tests pass.


## v2.0.17 (project renamed meowney-money)
- Folder/package/zip are now named meowney-money. deploy/mogul-night.service was renamed deploy/meowney-money.service; in session 4 its WorkingDirectory became /opt/meowney-money.
- Prompt picker: new first tab "All questions (7 answers)" searches/browses the whole 739-prompt preset list (paged); starter pack tab kept. Round prompt cards have "Save to my prompts" (into a set called "My prompts"; same question already there: OK overwrites, Cancel saves a second copy). Set editor: "Save (overwrite)" and "Save as new copy". Randomize buttons unchanged.
- Play-only packs: server/index.js reads pack.json next to the server (PACK mode): show auto-loaded on room create, editor/templates/prompt-sets/uploads/history closed (403), no accounts, optional access code (host page shows a code-only login), join address uses the laptop's LAN IP, OPEN_BROWSER=1 opens the host page. scripts/make-pack.mjs (`npm run pack`) builds folder + zip (scripts/lib/zip.mjs keeps unix modes) with Node 22.12.0 bundled for win/mac. UNTESTED end to end: no network in the build sandbox, so make-pack, the Node download and the start scripts were not run. Zip writer and everything else covered by tests (145 pass).
- (QR code: done in 2.0.18.)

## v2.0.18
- Update zip no longer contains saved data. `games/*.json` and `public/uploads/sample-*.png` moved to `seed/games` and `seed/uploads`; server/index.js copies them into `games/` and `public/uploads/` only when `games/` has no .json files (first start). Tests read `seed/games/sample-show.json`. scripts/update.sh is a no-exclude update script (backup, unzip to staging, rsync without --delete, docker compose build).
- Optional join QR code: engine `qr.show`/`qr.hide` (`state.showQr`, `screenView().showQr`), host header button "QR code", big-screen overlay bottom right (ScreenView JoinQr). Encoder is client/src/lib/qr.js (no dependency, byte mode, level M, versions 1-10), checked by decoding with OpenCV. Link is `/api/info` `joinUrl` + `?room=CODE` (PlayView already reads `room`).
- Finale: no target. "Each finalist is chasing X", "to goal", "needs N more", "Goal reached!" and "Team total, goal X" removed from host, big screen and phones; the "Target points" field is gone from the editor (`goal` stays in saved files and the engine, unused). Most points wins.
- Host page: with no show loaded, the show list pulses with "Step 1: choose a show", then "Load fresh" pulses with "Step 2"; the lobby panel shows a larger pulsing hint.
- Not run: vite build and a browser check (no node_modules/network here). 148 tests pass.

## Session: v2.0.20 (export no longer freezes the Pi)
- Export now runs in a separate low-priority child process (scripts/lib/pack-worker.mjs, forked by server/index.js `runExportWorker`, 256 MB heap cap, 30 min limit). Before, buildPack ran inside the web server process and blocked the event loop (sync deflate/CRC of ~250 MB of Node binaries) -> site hung, nginx 502.
- build-pack.mjs: each Node runtime is unpacked once into data/pack-cache (single member only) and the zip reads it from there (no staging copy); zip.mjs uses native zlib.crc32 when available and deflate level 1 for files over 1 MB.
- UI: "Who can export (N)" is now a button on /templates that opens a pop-up (ExporterList in ExportPanel.jsx).
- 152 tests pass; worker checked end to end with fake Node archives. vite build and a browser check NOT run here (no network).


## Session (v2.0.21) audio tiles
- Board tiles can carry an audio clip (`clue.audio`, `/uploads/<name>.(mp3|wav|ogg|m4a|flac|webm)`, validated in server/templates.js). Upload: `POST /api/uploads?kind=audio` (magic-byte checked, 15 MB; plain `/api/uploads` is still images only). Editor: components/AudioUpload.jsx in BoardEditor.
- Engine: `question.audio = { status: ready|playing|paused|stopped, playedMs, startedAt }`. board.open on an audio tile starts `ready` with buzzers CLOSED; `audio.play` / `audio.replay` / `audio.stop` host actions; play opens buzzers (if the show auto-opens them); a buzz pauses (`pauseAudio`), buzz.reopen / buzz.pass / buzz.reset / buzz.open resume (`resumeAudio`); answer.reveal and a correct judge stop it. View: `question.audio {status, positionMs, src}`; `src` is not sent to phones.
- Remote (remoteLogic.js, ctx.audioStatus): Right plays a clip that is ready/paused-without-buzz/stopped; once playing, hold Right reveals; someone buzzed: Right = correct (unchanged). Left on an audio tile replays it from 0.
- Big screen: lib/tileAudio.js (`useTileAudio`, in BoardStage so a buzz hiding the question does not stop it), components/AudioCard.jsx. Browser autoplay: after the "Turn on sound" tap it works; otherwise a "Tap to turn the audio on" button appears. Host panel: AudioControls in host/HostBoard.jsx. Phone: one status line in PlayView.
- Tests: test/audio.test.js, 161 pass. Still no npm install / vite build / browser check in the build sandbox. nginx `client_max_body_size 15m` already matches the 15 MB audio limit.
