import { motion } from 'framer-motion';

const BARS = ['#c8c8c8', '#c8c800', '#00c8c8', '#00c800', '#c800c8', '#c80000', '#0000c8'];

/** Big-screen check: picture, motion, sound and buzzers, repeatable from the host. */
export default function TestCard({ state }) {
  const { players, buzz } = state;
  const name = (id) => players.find((p) => p.id === id)?.name ?? '?';
  return (
    <div className="relative flex h-full min-h-0 flex-col overflow-hidden rounded-2xl border-4 border-money bg-stage" role="img" aria-label="Test card">
      <div className="flex min-h-0 flex-[3]" aria-hidden="true">
        {BARS.map((c) => <div key={c} className="flex-1" style={{ background: c }} />)}
      </div>
      <div className="flex min-h-0 flex-1" aria-hidden="true">
        {['#0000c8', '#131313', '#c800c8', '#131313', '#00c8c8', '#131313', '#c8c8c8'].map((c, i) => <div key={i} className="flex-1" style={{ background: c }} />)}
      </div>

      {/* Particle check: dots drift upward. */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
        {Array.from({ length: 18 }, (_, i) => (
          <motion.span
            key={i}
            className="absolute size-[1.6vmin] rounded-full bg-money/90"
            style={{ left: `${(i * 37) % 100}%`, bottom: '-3%' }}
            animate={{ y: ['0vh', '-110vh'], opacity: [0, 1, 0] }}
            transition={{ duration: 4 + (i % 5), repeat: Infinity, delay: (i % 7) * 0.5, ease: 'linear' }}
          />
        ))}
      </div>

      <div className="absolute inset-x-[6%] top-[12%] rounded-3xl bg-stage/90 p-[3vmin] text-center shadow-2xl">
        <p className="show-type money-text text-[min(8vw,10vh)] leading-none">Test card</p>
        <p className="show-type text-[3.4vh]">Room {state.roomCode}</p>
        <p className="text-[2.4vh] text-muted">Can you see every colour bar, hear the cues the host plays, and see your name when you buzz?</p>
      </div>

      <div className="absolute inset-x-[6%] bottom-[6%] flex flex-wrap items-center justify-center gap-[1.2vmin] rounded-2xl bg-stage/90 p-[2vmin]">
        {buzz.order.length === 0 ? (
          <span className="show-type text-[3.4vh] text-muted">Buzzers are open. Press your buzzer.</span>
        ) : (
          buzz.order.map((o, i) => (
            <motion.span
              key={o.playerId}
              initial={{ scale: 0.6, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              className={`show-type rounded-xl px-[2vmin] py-[0.8vmin] text-[3.6vh] ${i === 0 ? 'bg-money text-black' : 'bg-raise'}`}
            >
              {i + 1}. {name(o.playerId)}{i > 0 ? ` +${o.ms} ms` : ''}
            </motion.span>
          ))
        )}
      </div>
    </div>
  );
}
