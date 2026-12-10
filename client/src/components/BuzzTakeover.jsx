import { motion } from 'framer-motion';
import { Signature } from './Scoreboard.jsx';

/** Replaces the question the instant somebody buzzes. */
export default function BuzzTakeover({ state }) {
  const winner = state.players.find((p) => p.id === state.buzz.winnerId);
  return (
    <div className="flex h-full flex-col items-center justify-center gap-[2vh] text-center">
      {winner ? (
        <motion.div
          key={winner.id}
          initial={{ scale: 0.4, rotate: -4 }}
          animate={{ scale: 1, rotate: 0 }}
          transition={{ type: 'spring', stiffness: 420, damping: 18 }}
          className="flex flex-col items-center rounded-3xl border-4 border-money bg-[#3b2a00] px-16 py-8 shadow-[0_0_90px_20px_rgba(255,198,41,.4)]"
        >
          <Signature player={winner} className="h-[18vh] max-w-[60vw]" />
          <p className="show-type money-text text-[8vh]">{winner.name} buzzed in</p>
        </motion.div>
      ) : (
        <p className="show-type text-[7vh] text-muted">Question hidden</p>
      )}
    </div>
  );
}
