import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useGame } from '../lib/socket.js';
import { api } from '../lib/api.js';
import { enableSound, playSound } from '../lib/sound.js';
import { useRemaining } from '../lib/clock.js';
import Scoreboard from '../components/Scoreboard.jsx';
import TimerDisplay from '../components/TimerDisplay.jsx';
import BoardStage from '../rounds/BoardStage.jsx';
import SilhouetteStage from '../rounds/SilhouetteStage.jsx';
import FastMoneyStage from '../rounds/FastMoneyStage.jsx';
import WagerStage from '../rounds/WagerStage.jsx';
import TestCard from '../components/TestCard.jsx';
import WinnerScreen from '../components/WinnerScreen.jsx';
import CatCoin from '../components/CatCoin.jsx';
import LobbyParticles from '../components/LobbyParticles.jsx';
import { useLobbyMusic } from '../lib/useLobbyMusic.js';
import { makeQr } from '../lib/qr.js';

/** Where players go to join: the public domain, from the server's JOIN_HOST setting. */
function useJoinAddress() {
  const [host, setHost] = useState('meowney.maevede.cc');
  useEffect(() => {
    api.info().then((info) => info.joinHost && setHost(info.joinHost)).catch(() => {});
  }, []);
  return host;
}

/** Join link for the QR code: the server's address plus this room's code, so a scan lands in the room. */
function useJoinUrl() {
  const [base, setBase] = useState('');
  useEffect(() => {
    api.info().then((info) => info.joinUrl && setBase(info.joinUrl)).catch(() => {});
  }, []);
  return base;
}

/** Optional QR code (host turns it on). White card with a quiet border so phones scan it from across a room. */
function JoinQr({ base, code }) {
  const matrix = base ? makeQr(`${base}?room=${code}`) : null;
  if (!matrix) return null;
  const n = matrix.length;
  const quiet = 3;
  const total = n + quiet * 2;
  const path = matrix.flatMap((row, y) => row.map((dark, x) => (dark ? `M${x + quiet} ${y + quiet}h1v1h-1z` : ''))).join('');
  return (
    <div className="aspect-square h-[min(26vh,22vw)] rounded-2xl bg-white p-[1vh] shadow-2xl">
      <svg viewBox={`0 0 ${total} ${total}`} className="h-full w-full" shapeRendering="crispEdges" role="img" aria-label={`Scan to join room ${code}`}>
        <path d={path} fill="#000" />
      </svg>
    </div>
  );
}

function Lobby({ state, address }) {
  return (
    <div className="relative flex h-full flex-col items-center justify-center gap-[2.5vh] text-center">
      <LobbyParticles />
      <div className="cat-bob relative">
        <CatCoin size={Math.round(window.innerHeight * 0.17)} crown title="Meowney Money" />
      </div>
      <h1 className="show-type money-text relative text-[min(11vw,15vh)] leading-none">{state.showName ?? 'Meowney Money'}</h1>
      <p className="show-type relative text-[3vh] tracking-wide text-chalk">It’s Meowey Time!</p>
      <p className="relative text-[2.6vh] text-muted">On your phone, go to</p>
      <p className="show-type relative text-[min(6vw,9vh)] leading-none">{address}</p>
      <p className="relative flex items-center gap-4 text-[3vh]">
        and enter the room code
        <span className="show-type rounded-2xl bg-money px-6 py-1 text-[8vh] tracking-[.15em] text-black">
          {state.roomCode}
        </span>
      </p>
      {!state.players.length && <p className="relative text-muted">Contestants appear below as they join.</p>}
    </div>
  );
}

/** Top-right control for the lobby music: a prompt while the browser blocks autoplay, else a mute switch. */
function MusicControl({ music }) {
  const base = 'btn btn-sm fixed right-3 top-3 z-40';
  if (music.blocked) {
    return (
      <button className={`${base} btn-gold animate-pulse`} onClick={music.enable}>
        ♪ Tap to enable music
      </button>
    );
  }
  return (
    <button className={`${base} opacity-70 hover:opacity-100`} aria-pressed={music.muted} onClick={music.toggleMute}>
      {music.muted ? '♪ Music off' : '♪ Music on'}
    </button>
  );
}

function RoundBanner({ state }) {
  const [shown, setShown] = useState(null);
  const previous = useRef(state.roundIndex);
  const rounds = useRef(state.rounds);
  rounds.current = state.rounds;
  // Depends on the index only: score updates must not restart the countdown.
  useEffect(() => {
    if (previous.current === state.roundIndex) return undefined;
    previous.current = state.roundIndex;
    const round = rounds.current[state.roundIndex];
    setShown(round ? { ...round, number: state.roundIndex + 1 } : null);
    const timer = setTimeout(() => setShown(null), 2600);
    return () => clearTimeout(timer);
  }, [state.roundIndex]);

  return (
    <AnimatePresence>
      {shown && (
        <motion.div
          key={shown.id}
          className="pointer-events-none fixed inset-0 z-30 flex items-center justify-center bg-stage/90"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
        >
          <motion.div
            className="w-full border-y-4 border-money bg-gradient-to-r from-panel via-spot to-panel py-[5vh] text-center"
            initial={{ scaleY: 0 }}
            animate={{ scaleY: 1 }}
            transition={{ type: 'spring', stiffness: 220, damping: 20 }}
          >
            <motion.div initial={{ x: -200, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ delay: 0.15 }}>
              <p className="flex items-center justify-center gap-3 text-[3.5vh]">
                <CatCoin size={48} /> Round {shown.number} · <span className="show-type text-money">Meowey Time!</span>
              </p>
              <h2 className="show-type text-[min(10vw,14vh)] leading-none">{shown.title}</h2>
            </motion.div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function useCountdownTicks(state) {
  const timer = state?.timer;
  const remaining = useRemaining(timer, state?.receivedAt);
  const second = timer?.running ? Math.ceil(remaining / 1000) : null;
  const fast = state?.round?.type === 'fastmoney';
  useEffect(() => {
    if (second > 0 && (fast || second <= 5)) playSound('tick');
  }, [second, fast]);
}

export default function ScreenView() {
  const [, , pathCode] = window.location.pathname.split('/');
  const key = new URLSearchParams(window.location.search).get('k') ?? '';
  const { state, status, closed } = useGame('screen', { onFx: playSound, auth: { code: pathCode, screenKey: key } });
  const [sound, setSound] = useState(false);
  const address = useJoinAddress();
  const joinBase = useJoinUrl();
  useCountdownTicks(state);
  const inLobby =
    Boolean(state) && !state.finished && !state.testCard && !['board', 'silhouette', 'fastmoney', 'wager'].includes(state.round?.type);
  // Plays in the lobby and fades out smoothly the moment a round starts.
  const music = useLobbyMusic(inLobby && status !== 'closed' && status !== 'no-room');

  if (status === 'closed' || status === 'no-room') {
    return (
      <main className="stage-lights flex h-dvh items-center justify-center p-6 text-center">
        <div className="space-y-4">
          <h1 className="show-type money-text text-5xl">{status === 'closed' ? 'Game over' : 'Screen not linked'}</h1>
          <p className="text-xl">{status === 'closed' ? closed : 'Open the big screen from the host page so it links to your room.'}</p>
        </div>
      </main>
    );
  }
  if (!state) return <main className="stage-lights flex h-dvh items-center justify-center text-2xl">Connecting to the show</main>;

  const round = state.round;
  const winner = state.players.find((p) => p.id === state.buzz.winnerId);
  const Stage = { board: BoardStage, silhouette: SilhouetteStage, fastmoney: FastMoneyStage, wager: WagerStage }[round?.type];

  return (
    <main className="stage-lights flex h-dvh flex-col overflow-hidden">
      {!state.finished && <header className="flex min-h-[9vh] items-center gap-4 px-5 pt-2">
        {round ? (
          <div className="flex min-w-0 items-center gap-3">
            <CatCoin size={44} className="shrink-0" />
            <span className="show-type shrink-0 rounded-lg bg-money px-3 py-1 text-[2.6vh] text-black">
              Round {state.roundIndex + 1} of {state.rounds.length}
            </span>
            <h1 className="show-type truncate text-[4.2vh]">{round.title}</h1>
          </div>
        ) : (
          <h1 className="show-type flex items-center gap-3 text-[3.4vh] text-muted"><CatCoin size={40} /> Waiting to start</h1>
        )}
        <span className="grow" />
        {winner && !state.hidden && (
          <span className="show-type animate-pulse rounded-lg bg-money px-3 py-1 text-[3vh] text-black">
            {winner.name} buzzed in
          </span>
        )}
        {!winner && state.buzz.open && <span className="rounded-full bg-go px-3 py-1 font-bold text-black">Buzzers open</span>}
        {state.timer.visible && round?.type !== 'fastmoney' && (
          <TimerDisplay timer={state.timer} receivedAt={state.receivedAt} className="text-[6vh]" />
        )}
        {round && <span className="text-sm text-muted">{address}<br />Code {state.roomCode}</span>}
      </header>}

      {state.showQr && !state.finished && (
        <div className="fixed bottom-4 right-4 z-30 flex flex-col items-center gap-1 text-center">
          <JoinQr base={joinBase} code={state.roomCode} />
          <span className="rounded bg-black/70 px-2 text-[2vh] font-semibold">Scan to join</span>
        </div>
      )}

      <section className="min-h-0 flex-1 px-5 py-2">
        {state.finished ? <WinnerScreen state={state} /> : state.testCard ? <TestCard state={state} /> : Stage ? <Stage key={round.id} state={state} /> : <Lobby state={state} address={address} />}
      </section>

      {!state.finished && (
        <footer>
          <Scoreboard players={state.players} buzz={state.buzz} size="large" />
        </footer>
      )}

      <RoundBanner state={state} />
      {inLobby && <MusicControl music={music} />}
      {status !== 'online' && (
        <div className="fixed inset-x-0 top-0 z-40 bg-buzz py-1 text-center font-bold">Connection lost. Reconnecting.</div>
      )}
      {!sound && (
        <button
          className="btn btn-gold fixed bottom-3 right-3 z-40"
          onClick={() => {
            setSound(enableSound());
            playSound('reveal');
            music.enable();
            document.documentElement.requestFullscreen?.().catch(() => {});
          }}
        >
          Turn on sound and go full screen
        </button>
      )}
    </main>
  );
}
