import { useCallback, useEffect, useState } from 'react';
import { useGame } from '../lib/socket.js';
import { api } from '../lib/api.js';
import { enableSound, playSound } from '../lib/sound.js';
import { hostSession, storage } from '../lib/storage.js';
import BuzzPanel from '../host/BuzzPanel.jsx';
import TimerPanel from '../host/TimerPanel.jsx';
import PlayersPanel from '../host/PlayersPanel.jsx';
import Ledger from '../host/Ledger.jsx';
import HostBoard from '../host/HostBoard.jsx';
import HostSilhouette from '../host/HostSilhouette.jsx';
import HostFastMoney from '../host/HostFastMoney.jsx';
import HostWager from '../host/HostWager.jsx';
import StageControls from '../host/StageControls.jsx';
import RemoteIndicator from '../host/RemoteIndicator.jsx';
import WinnerPanel, { standingsKey } from '../host/WinnerPanel.jsx';
import { inviteText } from '../lib/share.js';
import { useRemote } from '../lib/useRemote.js';
import IdleWarning from '../host/IdleWarning.jsx';
import CatCoin from '../components/CatCoin.jsx';
import SiteNav from '../components/SiteNav.jsx';
import { isPacked } from '../lib/pack.js';
import { useFold } from '../components/Fold.jsx';

const IDLE_CHOICES = [[15, '15 minutes'], [30, '30 minutes'], [60, '1 hour'], [120, '2 hours'], [240, '4 hours'], [480, '8 hours']];

/** Setting: how long the room may sit with no activity before it closes. Remembered in this browser. */
function IdleSetting({ send, online, notify }) {
  const [minutes, setMinutes] = useState(() => Number(storage.get('idleMinutes')) || 60);
  // A reconnect (or a new room) gets this browser's saved choice; the server default is 1 hour.
  useEffect(() => {
    if (online && storage.get('idleMinutes')) send('host:set-idle', { minutes });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [online]);
  const change = async (value) => {
    setMinutes(value);
    storage.set('idleMinutes', String(value));
    const reply = await send('host:set-idle', { minutes: value });
    notify(reply.ok ? `Game closes after ${IDLE_CHOICES.find(([m]) => m === value)?.[1] ?? `${value} minutes`} with no activity.` : reply.error);
  };
  return (
    <label className="flex items-center gap-1.5 text-sm" title="The game ends and the room closes after this long with no activity. You get a warning 2 minutes before.">
      Auto-close when idle
      <select className="field !w-auto !py-1 text-sm" value={minutes} onChange={(e) => change(Number(e.target.value))}>
        {IDLE_CHOICES.map(([m, label]) => <option key={m} value={m}>{label}</option>)}
      </select>
    </label>
  );
}

function ShowPicker({ current, notify }) {
  const [shows, setShows] = useState([]);
  const [chosen, setChosen] = useState('');
  const refresh = useCallback(() => api.list().then(setShows).catch((e) => notify(e.message)), [notify]);
  useEffect(() => {
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [refresh]);
  const selected = chosen || current?.id || '';

  const load = async (resetScores) => {
    if (resetScores && !window.confirm('Start this show fresh? Scores, history and used tiles are cleared. Players stay.')) return;
    try {
      await api.load(selected, resetScores);
      notify(resetScores ? 'Show loaded.' : 'Show updated. Scores kept.');
    } catch (e) {
      notify(e.message);
    }
  };

  // First-time guidance: nothing loaded yet -> step 1 is the show list, step 2 is "Load fresh".
  const noShow = !current;
  const needPick = noShow && !selected;
  const needLoad = noShow && Boolean(selected);
  const glow = 'ring-4 ring-money animate-pulse shadow-[0_0_24px_6px_rgba(255,198,41,.55)]';
  return (
    <div className={`flex flex-wrap items-center gap-2 ${noShow ? 'rounded-xl border-2 border-money bg-money/10 p-2' : ''}`}>
      {noShow && <span className="text-sm font-bold text-money">{needPick ? 'Step 1: choose a show →' : 'Step 2: click Load fresh →'}</span>}
      <select className={`field !w-auto max-w-64 ${needPick ? glow : ''}`} aria-label="Show" value={selected} onChange={(e) => setChosen(e.target.value)}>
        <option value="" disabled>Choose a show</option>
        {shows.filter((s) => !s.error).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      <button className={`btn btn-sm ${needLoad ? `btn-gold ${glow}` : ''}`} disabled={!selected} onClick={() => load(true)}>Load fresh</button>
      <button className="btn btn-sm" disabled={!selected || selected !== current?.id} title="Apply saved edits without losing scores" onClick={() => load(false)}>
        Apply edits
      </button>
    </div>
  );
}

/** Finds this browser's running room, or opens a new one with a fresh 4-digit code. */
export default function HostView() {
  const [session, setSession] = useState(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const saved = hostSession.get();
        const resumed = saved.hostKey ? await api.resumeRoom(saved) : { ok: false };
        const next = resumed.ok ? resumed : await api.createRoom();
        hostSession.set(next);
        if (!cancelled) setSession(next);
      } catch (problem) {
        if (!cancelled) setError(problem.message);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt]);
  if (error) {
    return (
      <main className="stage-lights flex min-h-dvh items-center justify-center p-4">
        <div className="panel space-y-3 p-6 text-center">
          <p className="font-bold text-buzz">{error}</p>
          <button className="btn" onClick={() => { setError(''); setAttempt((n) => n + 1); }}>Try again</button>
        </div>
      </main>
    );
  }
  if (!session) return <main className="flex min-h-dvh items-center justify-center text-xl">Opening your room</main>;
  return (
    <HostRoom
      key={session.code}
      session={session}
      onEnded={() => {
        hostSession.clear();
        setSession(null);
        setAttempt((n) => n + 1);
      }}
    />
  );
}

function HostRoom({ session, onEnded }) {
  const [sound, setSound] = useState(false);
  const { state, status, closed, send, idleWarning, dismissIdleWarning } = useGame('host', {
    onFx: (cue) => sound && playSound(cue),
    auth: { code: session.code, hostKey: session.hostKey },
  });
  const [toast, setToast] = useState('');
  const [saved, setSaved] = useState(null);
  const online = status === 'online';
  const screenUrl = `${window.location.origin}/screen/${session.code}?k=${session.screenKey}`;

  const notify = useCallback((message) => setToast(message), []);
  useEffect(() => {
    if (!toast) return undefined;
    const t = setTimeout(() => setToast(''), 4000);
    return () => clearTimeout(t);
  }, [toast]);
  // The room can disappear under us: host ended it elsewhere, or it sat idle too long.
  useEffect(() => {
    if (status === 'closed' || status === 'no-room') onEnded();
  }, [status, onEnded]);

  // The last save: { record, key }. `key` records the standings it holds, to spot later changes.
  const saveGame = async () => {
    try {
      const record = await api.saveGame(session.code);
      const next = { record, key: standingsKey(state?.standings?.length ? state.standings : []) };
      setSaved(next);
      notify('Game saved to your history.');
      return next;
    } catch (problem) {
      notify(problem.message);
      return null;
    }
  };
  const endGame = async () => {
    if (!window.confirm('End this game for everyone? The room code stops working and contestants are sent back to the join screen.')) return;
    if (!saved && window.confirm('Save final scores and point history first?')) await saveGame();
    await send('host:close');
  };

  /** Sends a host action and surfaces any problem. */
  const act = useCallback(
    async (type, payload) => {
      const reply = await send('host:action', { type, payload });
      if (!reply.ok) notify(reply.error);
      else if (reply.notice) notify(reply.notice);
      return reply.ok;
    },
    [send, notify],
  );

  // Two button remote: hold "next" to reveal, "back" to re-show and reopen.
  const remoteCtx = {
    hasQuestion: Boolean(state?.question) && !state?.testCard,
    winnerId: state?.testCard ? null : state?.buzz?.winnerId ?? null,
    hasItem: Boolean(state?.activeItem) && !state?.testCard,
    resolved: Boolean(state?.activeItem && state?.resolved?.[state.activeItem.key]),
    revealed: Boolean(state?.question?.answerRevealed),
    isBoard: state?.show?.rounds[state.roundIndex]?.type === 'board',
    riskPending: !state?.testCard && Boolean(state?.question?.risk) && state.question.risk.phase !== 'locked' && !state.question.answerRevealed,
    audioStatus: !state?.testCard ? state?.question?.audio?.status ?? null : null,
    isWager: !state?.testCard && state?.show?.rounds[state.roundIndex]?.type === 'wager',
  };
  const remote = useRemote({ act, ctx: remoteCtx, enabled: Boolean(state) });
  // The secondary header buttons fold away on short screens; the choice is remembered.
  const [toolsOpen, toggleTools] = useFold('tools');

  if (!state) return <main className="flex min-h-dvh items-center justify-center text-xl">Connecting to the server</main>;

  const round = state.show?.rounds[state.roundIndex];
  const Controls = { board: HostBoard, silhouette: HostSilhouette, fastmoney: HostFastMoney, wager: HostWager }[round?.type];

  return (
    <main className="min-h-dvh space-y-3 p-3">
      {!isPacked() && <SiteNav current="host" />}
      <header className="panel flex flex-wrap items-center gap-3 p-3">
        <CatCoin size={40} title="Meowney Money" />
        <h1 className="show-type text-2xl">Meowney Money <span className="text-muted">host</span></h1>
        {isPacked() ? <span className="text-muted">{state.show?.name}</span> : <ShowPicker current={state.show} notify={notify} />}
        <span className="grow" />
        <RemoteIndicator {...remote} />
        <span className="text-sm">
          Room <b className="show-type text-xl text-money">{state.roomCode}</b>
        </span>
        <button
          className={`btn btn-sm ${state.showQr ? 'btn-on' : ''}`}
          title="Show or hide a QR code on the big screen so players can scan to join (optional)"
          aria-pressed={Boolean(state.showQr)}
          onClick={() => act(state.showQr ? 'qr.hide' : 'qr.show')}
        >
          {state.showQr ? 'Hide QR code' : 'QR code'}
        </button>
        <button
          className={`btn btn-sm ${state.testCard ? 'btn-on' : 'btn-gold'}`}
          title="Show a test card on the big screen to check picture, sound and buzzers"
          onClick={() => act(state.testCard ? 'testcard.hide' : 'testcard.show')}
        >
          {state.testCard ? 'Hide test card' : 'Test card'}
        </button>
        <button type="button" className="btn btn-sm" aria-expanded={toolsOpen} onClick={toggleTools}>
          More {toolsOpen ? '▲' : '▼'}
        </button>
        {toolsOpen && (
          <div className="flex w-full flex-wrap items-center gap-2 border-t border-edge pt-2">
        <IdleSetting send={send} online={online} notify={notify} />
        <a className="btn btn-sm" href={screenUrl} target="_blank" rel="noreferrer">Open big screen</a>
        <button className="btn btn-sm" onClick={() => navigator.clipboard?.writeText(screenUrl).then(() => notify('Big screen link copied.'))}>Copy screen link</button>
        <button className="btn btn-sm" title="Copy a message that tells people where to join and the room code" onClick={() => navigator.clipboard?.writeText(inviteText({ code: state.roomCode })).then(() => notify('Invite copied.'))}>Copy invite</button>
        {!isPacked() && <a className="btn btn-sm" href="/templates" target="_blank" rel="noreferrer">My shows</a>}
        {!isPacked() && <a className="btn btn-sm" href="/history" target="_blank" rel="noreferrer">History</a>}
        {!isPacked() && <button className="btn btn-sm" onClick={saveGame}>Save scores</button>}
        <button className="btn btn-sm" onClick={endGame}>End game</button>
        <button className={`btn btn-sm ${sound ? 'btn-on' : ''}`} onClick={() => setSound(!sound && enableSound())}>
          Sound here: {sound ? 'on' : 'off'}
        </button>
        <button
          className="btn btn-sm"
          onClick={() => window.confirm('Reset scores, history and used tiles? Players stay.') && act('game.reset')}
        >
          New game
        </button>
          </div>
        )}
      </header>

      <nav className="flex flex-wrap gap-2" aria-label="Rounds">
        <button className={`btn ${state.roundIndex === -1 ? 'btn-on' : ''}`} onClick={() => act('round.goto', { index: -1 })}>
          Lobby
        </button>
        {state.rounds.map((r, i) => (
          <button key={r.id} className={`btn ${state.roundIndex === i ? 'btn-on' : ''}`} onClick={() => state.roundIndex !== i && act('round.goto', { index: i })}>
            {i + 1}. {r.title}
          </button>
        ))}
        <span className="grow" />
        {!state.finished && (
          <button
            className="btn btn-gold"
            disabled={!state.players.length}
            title={state.players.length ? 'Show the winner on the big screen' : 'Nobody has joined yet'}
            onClick={() => window.confirm('Finish the game and show the winner on the big screen? You can go back to the game afterwards.') && act('game.finish')}
          >
            Finish game
          </button>
        )}
      </nav>

      <IdleWarning
        warning={idleWarning}
        onKeepOpen={async () => {
          const reply = await send('host:keep-open');
          if (reply.ok) dismissIdleWarning();
          else notify(reply.error);
        }}
      />

      {!online && <p className="rounded-lg bg-buzz p-2 text-center font-bold">Connection lost. Reconnecting.</p>}

      {state.finished && (
        <WinnerPanel state={state} saved={saved} onSave={saveGame} onBack={() => act('game.resume')} onEnd={endGame} notify={notify} />
      )}

      <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,1fr)_28rem]">
        <div className="order-2 space-y-3 xl:order-1">
          {Controls ? (
            <Controls key={round.id} state={state} round={round} act={act} />
          ) : (
            <section className="panel space-y-2 p-5">
              <h2 className="show-type flex items-center gap-2 text-2xl"><CatCoin size={32} /> Lobby <span className="text-base text-muted">· Meowey Time awaits</span></h2>
              <p>{state.players.length} {state.players.length === 1 ? 'contestant has' : 'contestants have'} joined. Open the buzzers to test phones, then pick a round above.</p>
              {!state.show && (
                <p className="animate-pulse rounded-lg border-2 border-money bg-money/10 p-3 text-lg font-bold text-money">
                  No show is loaded yet. Step 1: choose a show at the top. Step 2: click “Load fresh”.
                </p>
              )}
            </section>
          )}
          <Ledger state={state} act={act} />
        </div>
        <aside className="order-1 space-y-3 xl:order-2">
          <BuzzPanel state={state} act={act} />
          <StageControls state={state} act={act} />
          {round?.type !== 'fastmoney' && <TimerPanel state={state} act={act} />}
          <PlayersPanel state={state} act={act} />
        </aside>
      </div>

      {toast && (
        <div role="status" className="fixed bottom-4 left-1/2 z-50 -translate-x-1/2 rounded-xl bg-money px-5 py-3 font-bold text-black shadow-2xl">
          {toast}
        </div>
      )}
    </main>
  );
}
