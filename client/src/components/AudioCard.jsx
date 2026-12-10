import { motion } from 'framer-motion';

const LABEL = {
  ready: ['AUDIO READY', 'Get your buzzers ready. The host will play the clip.'],
  playing: ['LISTEN…', 'Buzz in when you know it!'],
  paused: ['PAUSED', 'Somebody buzzed in.'],
  stopped: ['AUDIO STOPPED', ''],
};

/** Big-screen panel for an audio tile: says what the clip is doing, with a little equaliser while it plays. */
export default function AudioCard({ audio, blocked, onEnable, compact = false }) {
  const [title, sub] = LABEL[audio.status] ?? LABEL.ready;
  const live = audio.status === 'playing';
  return (
    <div className={`flex min-h-0 flex-col items-center justify-center gap-[1.5vh] overflow-hidden rounded-3xl border-4 border-edge bg-black/30 text-center ${compact ? 'py-[1vh]' : 'py-[3vh]'}`}>
      <div className="flex h-[min(14vh,10vw)] items-end gap-[1vh]" aria-hidden="true">
        {[0.5, 0.9, 0.65, 1, 0.55, 0.8, 0.45].map((h, i) => (
          <motion.span
            key={i}
            className={`w-[1.4vh] rounded-full ${live ? 'bg-money' : audio.status === 'paused' ? 'bg-buzz' : 'bg-white/40'}`}
            style={{ height: '100%', originY: 1 }}
            animate={live ? { scaleY: [h * 0.3, h, h * 0.4, h * 0.9, h * 0.3] } : { scaleY: audio.status === 'ready' ? [0.25, 0.4, 0.25] : 0.25 }}
            transition={live ? { duration: 0.9 + i * 0.07, repeat: Infinity, ease: 'easeInOut' } : { duration: 2, repeat: audio.status === 'ready' ? Infinity : 0 }}
          />
        ))}
      </div>
      <p className={`show-type money-text leading-none ${compact ? 'text-[5vh]' : 'text-[min(8vw,11vh)]'}`}>🔊 {title}</p>
      {sub && !compact && <p className="text-[3vh] text-chalk">{sub}</p>}
      {blocked && (
        <button className="btn btn-gold !min-h-12 text-[2.6vh]" onClick={onEnable}>Tap to turn the audio on</button>
      )}
    </div>
  );
}
