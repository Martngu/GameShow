import { motion } from 'framer-motion';
import AutoFitText from '../components/AutoFitText.jsx';
import { Signature } from '../components/Scoreboard.jsx';
import { formatPoints } from '../lib/storage.js';

const HEADLINE = {
  idle: 'Get ready to wager',
  wagering: 'Place your wagers',
  drawing: 'Draw your answer',
  judging: 'Drawings locked',
};

/*
 * Layout rule: the stage is one column and every block owns its own slot. Blocks that have a fixed
 * share of the screen are `shrink-0` with a vh height; the rest are `flex-1 min-h-0 overflow-hidden`.
 * Pictures are `absolute inset-0 object-contain` inside a `relative` box, so a picture can never
 * push its neighbours around or overflow into the text below it.
 */

function Picture({ src, alt, className = '' }) {
  return (
    <div className={`relative min-h-[8vh] w-full flex-1 overflow-hidden ${className}`}>
      <img src={src} alt={alt} className="absolute inset-0 h-full w-full object-contain" />
    </div>
  );
}

function statusOf(live, phase) {
  if (live.verdict) return live.verdict === 'correct' ? 'Correct' : 'Wrong';
  if (phase === 'drawing') return 'Drawing';
  if (phase === 'judging') return 'Locked';
  if (live.submitted) return 'Wager locked in';
  return 'Thinking';
}

/** Full card (used while no drawing is spotlighted): name, big drawing or wager, status. */
function PlayerCard({ player, live, phase }) {
  const shown = live.wager !== null && live.wager !== undefined;
  const verdict = live.verdict;
  const tone = verdict === 'correct' ? 'border-go' : verdict === 'wrong' ? 'border-buzz' : live.submitted ? 'border-money' : 'border-edge';
  return (
    <motion.div
      layout
      className={`flex min-h-0 min-w-0 flex-col items-center gap-[0.6vh] overflow-hidden rounded-2xl border-4 bg-panel/80 p-[1vmin] ${tone}`}
    >
      <Signature player={player} className="h-[5.5vh] max-w-full shrink-0 text-[3.4vh]" />
      {live.drawing ? (
        <Picture src={live.drawing} alt={`${player.name}'s drawing`} />
      ) : (
        <div className="flex min-h-0 flex-1 items-center">
          {shown ? (
            <motion.span
              key="amount"
              initial={{ rotateX: 90, opacity: 0 }}
              animate={{ rotateX: 0, opacity: 1 }}
              className="show-type money-text text-[6vh] leading-none"
            >
              {formatPoints(live.wager)}
            </motion.span>
          ) : (
            <span className="show-type text-[4vh] leading-none text-muted">{live.submitted ? '???' : '...'}</span>
          )}
        </div>
      )}
      <span className={`shrink-0 text-[2vh] font-bold leading-none ${verdict === 'correct' ? 'text-go' : verdict === 'wrong' ? 'text-buzz' : 'text-muted'}`}>
        {statusOf(live, phase)}
      </span>
      {shown && live.total !== undefined && (
        <span className="show-type shrink-0 text-[2.2vh] leading-tight text-money">
          Wagered {formatPoints(live.wager)} <span className="text-muted">of {formatPoints(live.total)}</span>
        </span>
      )}
    </motion.div>
  );
}

/** Slim card for the strip under a spotlighted drawing: text only, one line each, never a picture. */
function StripCard({ player, live, phase, active }) {
  const shown = live.wager !== null && live.wager !== undefined;
  const verdict = live.verdict;
  const tone = active ? 'border-money' : verdict === 'correct' ? 'border-go' : verdict === 'wrong' ? 'border-buzz' : 'border-edge';
  return (
    <div className={`flex min-h-0 min-w-0 flex-col items-center justify-center gap-[0.3vh] overflow-hidden rounded-xl border-4 bg-panel/80 px-[0.8vmin] ${tone} ${active ? 'bg-money/15' : ''}`}>
      <Signature player={player} className="h-[4.2vh] max-w-full shrink-0 text-[2.6vh]" />
      <span className="show-type truncate text-[2.8vh] leading-none text-money">{shown ? formatPoints(live.wager) : '???'}</span>
      <span className={`truncate text-[1.8vh] font-bold leading-none ${verdict === 'correct' ? 'text-go' : verdict === 'wrong' ? 'text-buzz' : 'text-muted'}`}>
        {statusOf(live, phase)}
      </span>
    </div>
  );
}

/** One drawing, as large as the screen allows. Name + wager + verdict sit in a row above it. */
function Spotlight({ player, live }) {
  const shown = live.wager !== null && live.wager !== undefined;
  const verdict = live.verdict;
  return (
    <motion.div
      key={player.id}
      initial={{ scale: 0.92, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      transition={{ type: 'spring', stiffness: 220, damping: 24 }}
      className="money-tile flex min-h-[30vh] flex-1 flex-col gap-[1vh] overflow-hidden p-[1.2vmin]"
    >
      <div className="flex shrink-0 items-center justify-center gap-[2vw]">
        <Signature player={player} className="h-[7vh] max-w-[40%] text-[4.6vh]" />
        {shown && <span className="show-type money-text whitespace-nowrap text-[4.6vh] leading-none">Wagered {formatPoints(live.wager)}</span>}
        {verdict && <span className={`show-type whitespace-nowrap text-[4.6vh] leading-none ${verdict === 'correct' ? 'text-go' : 'text-buzz'}`}>{verdict === 'correct' ? 'Correct' : 'Wrong'}</span>}
      </div>
      <Picture src={live.drawing} alt={`${player.name}'s drawing`} className="rounded-2xl bg-black/50" />
    </motion.div>
  );
}

export default function WagerStage({ state }) {
  const round = state.round;
  const { phase = 'idle' } = round;
  const people = state.players.map((p) => ({ player: p, live: round.players.find((x) => x.id === p.id) })).filter((x) => x.live);
  const spot = people.find((x) => x.player.id === round.focus && x.live.drawing);
  const anyDrawing = people.some((x) => x.live.drawing);
  const hasQuestion = Boolean(round.prompt || round.image);
  const hasAnswer = round.answer !== undefined;
  // While a drawing is spotlighted the question shrinks to a one-line banner so the drawing gets the screen.
  const compactQuestion = Boolean(spot);
  const cols = Math.max(1, Math.min(people.length, 6));

  return (
    <div className="flex h-full min-h-0 flex-col gap-[1.2vh] overflow-hidden">
      <div className={`money-tile shrink-0 px-[3vw] text-center ${spot ? 'py-[0.6vh]' : 'py-[1.4vh]'}`}>
        <p className={`show-type money-text leading-none ${spot ? 'text-[min(4.5vw,5.5vh)]' : 'text-[min(7vw,8vh)]'}`}>{round.category || round.title}</p>
        {!spot && <p className="show-type text-[3.2vh] leading-tight">{HEADLINE[phase]}</p>}
      </div>

      {hasQuestion && (
        <div
          className={`money-tile flex min-h-0 gap-[2vw] overflow-hidden p-[1.2vmin] ${compactQuestion ? 'h-[11vh] shrink-0' : 'flex-[3]'}`}
        >
          {round.image && !compactQuestion && (
            <div className="relative min-h-0 w-[35%] shrink-0">
              <img src={round.image} alt="" className="absolute inset-0 h-full w-full object-contain" />
            </div>
          )}
          <div className="min-h-0 min-w-0 flex-1">
            <AutoFitText className="show-type" max={compactQuestion ? 56 : 110}>{round.prompt}</AutoFitText>
          </div>
        </div>
      )}

      {spot && <Spotlight player={spot.player} live={spot.live} />}

      {hasAnswer && (
        <motion.div
          initial={{ rotateX: 90, opacity: 0 }}
          animate={{ rotateX: 0, opacity: 1 }}
          className={`shrink-0 overflow-hidden rounded-2xl bg-money px-6 py-2 text-black ${spot ? 'h-[10vh]' : 'h-[14vh]'}`}
        >
          <AutoFitText className="show-type" max={90}>{round.answer}</AutoFitText>
        </motion.div>
      )}

      <div
        className={`grid min-h-0 gap-[1vmin] overflow-hidden ${spot ? 'h-[13vh] shrink-0' : anyDrawing ? 'flex-[5]' : 'flex-[2]'}`}
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
      >
        {people.map(({ player, live }) =>
          spot ? (
            <StripCard key={player.id} player={player} live={live} phase={phase} active={player.id === spot.player.id} />
          ) : (
            <PlayerCard key={player.id} player={player} live={live} phase={phase} />
          ),
        )}
        {!people.length && <p className="col-span-full m-auto text-[3vh] text-muted">Contestants appear here as they join.</p>}
      </div>
    </div>
  );
}
