import { useCallback, useEffect, useRef, useState } from 'react';
import { useGame } from '../lib/socket.js';
import { api } from '../lib/api.js';
import { storage, formatPoints } from '../lib/storage.js';
import { enableSound, playSound } from '../lib/sound.js';
import { useDoubleIntro, useRevealProgress } from '../lib/clock.js';
import Scoreboard, { Signature } from '../components/Scoreboard.jsx';
import SignaturePad from '../components/SignaturePad.jsx';
import TimerDisplay from '../components/TimerDisplay.jsx';
import Silhouette from '../components/Silhouette.jsx';
import AutoFitText from '../components/AutoFitText.jsx';
import WagerPanel from '../components/WagerPanel.jsx';
import CatCoin from '../components/CatCoin.jsx';
import { CARD_INFO } from '../lib/cards.js';

function JoinForm({ send, code, onLeaveRoom }) {
  const [name, setName] = useState('');
  const [signature, setSignature] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const join = async (e) => {
    e.preventDefault();
    enableSound();
    setBusy(true);
    const reply = await send('player:join', { roomCode: code, name, signature });
    setBusy(false);
    if (reply.ok) storage.set('token', reply.token);
    else setError(reply.error);
  };

  return (
    <main className="stage-lights min-h-dvh p-4">
      <form onSubmit={join} className="mx-auto max-w-xl space-y-4 py-3">
        <a href="/" className="btn btn-sm">&larr; Home</a>
        <CatCoin size={72} className="mx-auto" title="Meowney Money" />
        <h1 className="show-type money-text text-center text-5xl">Meowney Money</h1>
        <p className="text-center text-muted">
          Room <b className="show-type text-2xl text-money">{code}</b>{' '}
          <button type="button" className="underline" onClick={onLeaveRoom}>wrong room?</button>
        </p>
        <label className="block space-y-1">
          <span>Your name</span>
          <input className="field text-lg" value={name} onChange={(e) => setName(e.target.value)} maxLength={20} required />
        </label>
        <div className="space-y-1">
          <p>Sign your nameplate</p>
          <SignaturePad onChange={setSignature} />
          <p className="text-sm text-muted">Skip it and your typed name is shown.</p>
        </div>
        {error && <p role="alert" className="font-bold text-buzz">{error}</p>}
        <button className="btn btn-red w-full !min-h-14 text-xl" disabled={busy}>Join game</button>
      </form>
    </main>
  );
}

/** High Roller: the chosen contestant sets a wager and locks it in. Only the host reveals the question. */
function RiskPanel({ me, send, onError }) {
  const max = me.risk.max;
  const locked = Boolean(me.risk.locked);
  const [amount, setAmount] = useState(me.risk.draft ?? Math.min(max, 100));
  const [busy, setBusy] = useState(false);
  const clamp = (n) => Math.max(0, Math.min(max, Math.round(Number(n) || 0)));
  const call = async (payload) => {
    setBusy(true);
    const reply = await send('player:risk', payload);
    setBusy(false);
    if (!reply.ok) onError(reply.error);
  };
  // The host sees the amount as it is typed or slid, before the wager is locked.
  const sent = useRef(null);
  useEffect(() => {
    if (locked || sent.current === clamp(amount)) return undefined;
    const t = setTimeout(() => {
      sent.current = clamp(amount);
      send('player:risk', { amount: sent.current });
    }, 250);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [amount, locked, send]);
  const frozen = locked || max === 0;
  return (
    <div className="panel space-y-3 p-3 text-center">
      <p className="show-type text-2xl text-money">HIGH ROLLER! Your wager</p>
      <p className="text-sm text-muted">Right wins it, wrong loses it. Up to {formatPoints(max)}.</p>
      <input className="field text-center text-3xl" type="number" inputMode="numeric" min={0} max={max} value={amount} disabled={locked} aria-label="Your wager" onChange={(e) => setAmount(e.target.value)} onBlur={() => setAmount(clamp(amount))} />
      <input type="range" className="w-full accent-money" min="0" max={max} step="1" value={clamp(amount)} disabled={frozen} aria-label="Wager slider" onChange={(e) => setAmount(clamp(e.target.value))} />
      <div className="grid grid-cols-3 gap-2">
        <button className="btn tap" disabled={locked} onClick={() => setAmount(0)}>0</button>
        <button className="btn tap" disabled={locked} onClick={() => setAmount(Math.round(max / 2))}>Half</button>
        <button className="btn tap" disabled={locked} onClick={() => setAmount(max)}>All in</button>
      </div>
      {locked && <p className="font-bold text-go" role="status">Locked in: {formatPoints(me.risk.draft ?? clamp(amount))}. Waiting for the host.</p>}
      <div className="sticky bottom-0 z-10 -mx-3 -mb-3 rounded-b-2xl bg-stage/95 px-3 py-2 backdrop-blur">
        {locked ? (
          <button className="btn tap w-full !min-h-14 text-xl" disabled={busy} onClick={() => call({ unlock: true })}>Change wager</button>
        ) : (
          <button className="btn btn-gold tap w-full !min-h-14 text-xl" disabled={busy} onClick={() => call({ amount: clamp(amount), lock: true })}>Lock in {formatPoints(clamp(amount))}</button>
        )}
      </div>
    </div>
  );
}

function Prompt({ state, send, onError }) {
  const round = state.round;
  const progress = useRevealProgress(round?.type === 'silhouette' ? round : null, state.receivedAt);
  const doubleIntro = useDoubleIntro(round?.type === 'board' ? round.question : null, state.receivedAt);
  const note = (text) => <p className="show-type m-auto max-w-full break-words text-center text-2xl text-muted">{text}</p>;
  if (!round) return note('You are in. Watch the big screen.');

  if (round.type === 'board') {
    const q = round.question;
    if (!q) return note('The host is picking a tile.');
    const info = CARD_INFO[q.card];
    if (doubleIntro) return note(`${info?.banner ?? 'GET READY!'} Get ready.`);
    if (q.risk && q.risk.phase !== 'locked') {
      if (q.risk.phase === 'wager' && state.me.risk) return <RiskPanel key={q.clueId} me={state.me} send={send} onError={onError} />;
      return note(q.risk.playerName ? `HIGH ROLLER! ${q.risk.playerName} is wagering.` : 'HIGH ROLLER! The host is picking who plays.');
    }
    return (
      <>
        <p className="show-type money-text text-center text-xl">{q.category} for {formatPoints(q.value)}{info ? ` · ${info.name.toUpperCase()}` : ''}{q.risk ? ` · ${q.risk.playerName}` : ''}</p>
        {q.text === undefined ? note('Question hidden') : (
          <>
            {q.audio && (
              <p className="show-type rounded-lg bg-black/40 p-3 text-center text-2xl" role="status">
                🔊 {{ ready: 'Audio coming up. Listen to the big screen.', playing: 'Listen to the big screen!', paused: 'Audio paused.', stopped: 'Audio stopped.' }[q.audio.status]}
              </p>
            )}
            {q.image && <img src={q.image} alt="" className="min-h-0 flex-[2] object-contain" />}
            {q.text && <div className="min-h-0 flex-1"><AutoFitText className="show-type" max={40} min={11}>{q.text}</AutoFitText></div>}
          </>
        )}
        {q.answer !== undefined && <p className="show-type rounded-lg bg-money p-2 text-center text-xl text-black">{q.answer}</p>}
      </>
    );
  }

  if (round.type === 'silhouette') {
    if (round.status === 'idle' && !round.answerRevealed) return note('Who’s that? Get ready.');
    return (
      <>
        {state.hidden && !round.answerRevealed ? note('Picture hidden') : (
          <>
            <p className="show-type text-center text-2xl">{round.prompt || 'Who’s that?'}</p>
            {round.image ? (
              <div className="min-h-0 flex-1"><Silhouette image={round.image} mode={round.mode} progress={1} done /></div>
            ) : (
              <div className="m-auto w-full space-y-2 text-center">
                <p className="text-muted">Eyes on the big screen</p>
                <div className="h-3 overflow-hidden rounded-full bg-white/15">
                  <div className="h-full origin-left bg-money" style={{ transform: `scaleX(${progress})` }} />
                </div>
              </div>
            )}
          </>
        )}
        {round.answer !== undefined && <p className="show-type rounded-lg bg-money p-2 text-center text-xl text-black">{round.answer}</p>}
      </>
    );
  }

  if (round.waiting) return note('No peeking! The other finalist is playing.');
  return (
    <>
      <TimerDisplay timer={state.timer} receivedAt={state.receivedAt} className="mx-auto text-5xl" />
      <div className="min-h-0 flex-1">
        <AutoFitText className="show-type" max={40} min={14}>
          {round.prompt ?? 'Fast money: the most points wins!'}
        </AutoFitText>
      </div>
    </>
  );
}

function BuzzButton({ state, send }) {
  const { buzz, players, me } = state;
  const [pressed, setPressed] = useState(false);
  const winner = players.find((p) => p.id === buzz.winnerId);
  const mine = buzz.order.find((o) => o.playerId === me.id);
  const locked = buzz.lockedOut.includes(me.id);

  let look = ['BUZZ', 'Meowey Time! Tap or press space', 'bg-buzz shadow-[0_10px_0_#8f0e2a,0_0_50px_rgba(255,46,85,.7)]'];
  if (winner?.id === me.id) look = ['You’re in!', 'Answer now', 'bg-money text-black shadow-[0_10px_0_#8a6800,0_0_60px_rgba(255,198,41,.8)]'];
  else if (locked) look = ['Locked out', 'Wait for the host', 'bg-gray-700 shadow-[0_10px_0_#222]'];
  else if (winner) look = [winner.name, mine ? `You were ${mine.ms} ms behind` : 'buzzed first', 'bg-gray-700 shadow-[0_10px_0_#222]'];
  else if (!buzz.open) look = ['Wait', 'Buzzers are closed', 'bg-[#5a1b3a] shadow-[0_10px_0_#2a0c1b]'];

  const press = useCallback(() => {
    setPressed(true);
    setTimeout(() => setPressed(false), 90);
    navigator.vibrate?.(40);
    send('player:buzz');
  }, [send]);

  useEffect(() => {
    const key = (e) => {
      if (e.code !== 'Space' && e.code !== 'Enter') return;
      if (e.target.closest?.('input, textarea, select, a, button:not([data-buzzer])')) return;
      e.preventDefault();
      if (!e.repeat) press();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [press]);

  // Sound confirms a win once the server agrees.
  const won = buzz.winnerId === me.id;
  useEffect(() => {
    if (won) playSound('buzz');
  }, [won]);

  return (
    <button
      type="button"
      data-buzzer
      // pointerdown fires the moment the finger lands; click waits for release.
      onPointerDown={(e) => {
        e.preventDefault();
        enableSound();
        press();
      }}
      onContextMenu={(e) => e.preventDefault()}
      className={`tap mb-2 flex h-[30dvh] min-h-32 w-full flex-col items-center justify-center rounded-[2.5rem] ${look[2]} ${pressed ? 'translate-y-2' : ''}`}
      style={{ touchAction: 'none' }}
    >
      <span className={`show-type max-w-full truncate px-4 leading-tight ${look[0].length > 10 ? 'text-[min(10vw,3.5rem)]' : 'text-[min(15vw,5.5rem)]'}`}>{look[0]}</span>
      <span className="text-lg">{look[1]}</span>
    </button>
  );
}

/** Phone view once the host finishes the game: your result, then the top of the table. */
export function FinalResult({ state }) {
  const mine = state.standings.find((r) => r.id === state.me.id);
  const won = state.winners.includes(state.me.id);
  const tie = won && state.winners.length > 1;
  const shown = state.standings.slice(0, 5);
  if (mine && !shown.includes(mine)) shown.push(mine);
  return (
    <main className="stage-lights mx-auto flex h-dvh max-w-md flex-col items-center justify-center gap-3 overflow-hidden px-4 text-center">
      <CatCoin size={110} crown={won} title="Meowney Money" />
      <h1 className="show-type money-text text-5xl leading-none">{won ? (tie ? 'You tied for the win!' : 'You won!') : 'Game over'}</h1>
      {mine && <p className="text-lg">You finished <b className="text-money">#{mine.rank}</b> with <b className="show-type text-2xl text-money">{formatPoints(mine.score)}</b></p>}
      {mine?.finale > 0 && <p className="text-sm text-muted">Fast Meowney Finale (separate): <b className="text-money">+{formatPoints(mine.finale)}</b></p>}
      <ol className="w-full space-y-1">
        {shown.map((r) => (
          <li key={r.id} className={`flex items-center gap-2 rounded-lg px-3 py-1 ${r.id === state.me.id ? 'bg-money text-black' : 'bg-panel'}`}>
            <span className="show-type w-6">{r.rank}</span>
            <span className="grow truncate text-left">{r.name}</span>
            <b className="show-type tabular-nums">{formatPoints(r.score)}</b>
            {r.finale > 0 && <span className="text-xs">Finale +{formatPoints(r.finale)}</span>}
          </li>
        ))}
      </ol>
      <p className="text-sm text-muted">Thanks for playing. Watch the big screen!</p>
    </main>
  );
}

function GameOver({ reason, onDone }) {
  return (
    <main className="stage-lights flex min-h-dvh items-center justify-center p-4">
      <div className="panel w-full max-w-sm space-y-4 p-6 text-center">
        <h1 className="show-type money-text text-4xl">Game over</h1>
        <p>{reason}</p>
        <button className="btn btn-red w-full" onClick={onDone}>Join another game</button>
      </div>
    </main>
  );
}

/** Step one: type the 4-digit room code shown on the big screen. */
function RoomCodeForm({ onJoin, notice }) {
  const [code, setCode] = useState(() => new URLSearchParams(window.location.search).get('room')?.replace(/\D/g, '').slice(0, 4) ?? '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { exists } = await api.roomExists(code);
      if (exists) onJoin(code);
      else setError('No game with that code. Check the big screen.');
    } catch (problem) {
      setError(problem.message);
    }
    setBusy(false);
  };
  return (
    <main className="stage-lights flex min-h-dvh items-center justify-center p-4">
      <form onSubmit={go} className="w-full max-w-sm space-y-4 text-center">
        <div className="text-left"><a href="/" className="btn btn-sm">&larr; Home</a></div>
        <CatCoin size={88} className="mx-auto" title="Meowney Money" />
        <h1 className="show-type money-text text-5xl">Meowney Money</h1>
        <p className="show-type text-xl text-muted">It’s Meowey Time!</p>
        {notice && <p role="status" className="rounded-lg bg-buzz p-2 font-bold">{notice}</p>}
        <label className="block space-y-1">
          <span>Room code (on the big screen)</span>
          <input
            className="field show-type text-center text-5xl tracking-[.3em]"
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 4))}
            inputMode="numeric"
            pattern="[0-9]{4}"
            maxLength={4}
            autoComplete="off"
            required
          />
        </label>
        {error && <p role="alert" className="font-bold text-buzz">{error}</p>}
        <button className="btn btn-red w-full !min-h-14 text-xl" disabled={busy || code.length !== 4}>Next</button>
      </form>
    </main>
  );
}

export default function PlayView() {
  const [code, setCode] = useState(() => storage.get('playCode'));
  const [notice, setNotice] = useState('');
  const choose = (value) => {
    storage.set('playCode', value);
    setNotice('');
    setCode(value);
  };
  if (!code) return <RoomCodeForm onJoin={choose} notice={notice} />;
  return (
    <PlayRoom
      key={code}
      code={code}
      onExit={(message) => {
        storage.set('token', '');
        storage.set('playCode', '');
        setNotice(message || '');
        setCode('');
      }}
      notice={notice}
    />
  );
}

function PlayRoom({ code, onExit }) {
  const { state, status, closed, resuming, send } = useGame('play', { auth: { code } });
  const [error, setError] = useState('');
  const [editing, setEditing] = useState(false);
  const [drawing, setDrawing] = useState('');
  useEffect(() => {
    if (!error) return undefined;
    const t = setTimeout(() => setError(''), 3500);
    return () => clearTimeout(t);
  }, [error]);

  if (status === 'closed') return <GameOver reason={closed} onDone={() => onExit(closed)} />;
  if (status === 'no-room') return <GameOver reason="That game is no longer running." onDone={() => onExit('That game is no longer running.')} />;
  if (!state || resuming) return <main className="stage-lights flex min-h-dvh items-center justify-center text-xl">Connecting to the show</main>;
  if (!state.me) return <JoinForm send={send} code={code} onLeaveRoom={() => onExit('')} />;
  if (state.finished) return <FinalResult state={state} />;
  const my = state.players.find((p) => p.id === state.me.id);
  const wagering = state.round?.type === 'wager' && !state.testCard;
  // The High Roller picked by the host sets their wager on a full panel of their own (never squeezed or clipped).
  const rq = state.round?.type === 'board' && !state.testCard ? state.round.question?.risk : null;
  const highRoller = Boolean(state.me.risk && rq && rq.phase === 'wager');

  return (
    <main className="stage-lights mx-auto flex h-dvh max-w-3xl flex-col gap-2 overflow-y-auto no-scrollbar px-3 pb-[max(1.25rem,env(safe-area-inset-bottom))] [&>*]:shrink-0">
      {status !== 'online' && <p className="-mx-3 bg-buzz py-1 text-center font-bold">Reconnecting</p>}
      <Scoreboard players={state.players} buzz={state.buzz} />
      <div className="flex items-center gap-2">
        <CatCoin size={32} className="shrink-0" />
        <Signature player={my} className="h-9 max-w-24" />
        <span className="show-type money-text text-3xl">{formatPoints(my.score)}</span>
        <span className="grow truncate text-right text-sm text-muted">
          {state.round ? `Round ${state.roundIndex + 1}: ${state.round.title}` : 'Lobby'}
        </span>
        <button className="btn btn-sm" onClick={() => setEditing((v) => !v)}>{editing ? 'Close' : 'Edit'}</button>
      </div>

      {editing ? (
        <div className="panel space-y-3 p-3">
          <SignaturePad onChange={setDrawing} />
          <div className="flex justify-between gap-2">
            <button
              className="btn btn-sm"
              onClick={() => {
                if (!window.confirm('Leave the game? Your score will be removed.')) return;
                storage.set('token', '');
                send('player:leave');
              }}
            >
              Leave game
            </button>
            <button
              className="btn btn-sm btn-gold"
              disabled={!drawing}
              onClick={async () => {
                const reply = await send('player:signature', { signature: drawing });
                if (reply.ok) setEditing(false);
                else setError(reply.error);
              }}
            >
              Save nameplate
            </button>
          </div>
        </div>
      ) : (
        wagering ? (
          <WagerPanel state={state} send={send} onError={setError} />
        ) : highRoller ? (
          <RiskPanel key={state.round.question.clueId} me={state.me} send={send} onError={setError} />
        ) : (
          <section className="panel flex min-h-28 !shrink grow basis-0 flex-col gap-2 overflow-hidden p-3 [&>p]:break-words">
            <Prompt state={state} send={send} onError={setError} />
          </section>
        )
      )}

      {error && <p role="alert" className="text-center font-bold text-money">{error}</p>}
      {!wagering && !highRoller && (
        <>
          <BuzzButton state={state} send={send} />
        </>
      )}
    </main>
  );
}
