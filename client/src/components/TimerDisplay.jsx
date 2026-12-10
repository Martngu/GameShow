import { useRemaining } from '../lib/clock.js';

export default function TimerDisplay({ timer, receivedAt, className = '' }) {
  const remaining = useRemaining(timer, receivedAt);
  const urgent = remaining <= 5000;
  const fraction = timer.durationMs ? remaining / timer.durationMs : 0;
  return (
    <div className={`inline-flex min-w-[2.6em] flex-col items-center ${className}`} role="timer">
      <span className={`show-type tabular-nums leading-none ${urgent ? 'text-buzz' : 'text-chalk'}`}>
        {Math.ceil(remaining / 1000)}
      </span>
      <span className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-white/15">
        <span
          className={`block h-full origin-left ${urgent ? 'bg-buzz' : 'bg-money'}`}
          style={{ transform: `scaleX(${fraction})` }}
        />
      </span>
    </div>
  );
}
