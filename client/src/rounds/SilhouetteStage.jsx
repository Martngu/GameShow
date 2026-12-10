import { motion } from 'framer-motion';
import AutoFitText from '../components/AutoFitText.jsx';
import Silhouette from '../components/Silhouette.jsx';
import BuzzTakeover from '../components/BuzzTakeover.jsx';
import { useRevealProgress } from '../lib/clock.js';
import { formatPoints } from '../lib/storage.js';

export default function SilhouetteStage({ state }) {
  const round = state.round;
  const progress = useRevealProgress(round, state.receivedAt);

  if (round.status === 'idle' && !round.answerRevealed) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
        <p className="show-type money-text text-[min(10vw,16vh)]">Who&rsquo;s that?</p>
        <p className="text-[3.5vh] text-muted">
          Picture {round.index + 1} of {round.count} is worth {formatPoints(round.points)}. Get ready to buzz.
        </p>
      </div>
    );
  }
  if (state.hidden && !round.answerRevealed) return <BuzzTakeover state={state} />;

  return (
    <div className="mx-auto flex h-full max-w-6xl flex-col items-center gap-[1.5vh]">
      <p className="show-type text-[4vh]">{round.prompt || 'Who’s that?'}</p>
      <div className="min-h-0 w-full flex-1">
        {round.image && (
          <Silhouette image={round.image} mode={round.mode} progress={progress} done={round.status === 'revealed'} />
        )}
      </div>
      {round.answerRevealed ? (
        <motion.div
          initial={{ scale: 0.3, opacity: 0 }}
          animate={{ scale: 1, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 300, damping: 18 }}
          className="h-[13%] min-h-16 w-full rounded-2xl bg-money px-6 py-1 text-black"
        >
          <AutoFitText className="show-type" max={100}>{round.answer}</AutoFitText>
        </motion.div>
      ) : (
        <div className="h-3 w-full overflow-hidden rounded-full bg-white/15">
          <div className="h-full origin-left bg-money" style={{ transform: `scaleX(${progress})` }} />
        </div>
      )}
    </div>
  );
}
