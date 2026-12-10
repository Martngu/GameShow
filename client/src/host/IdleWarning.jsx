import { useEffect, useState } from 'react';
import { formatCountdown, idleRemaining } from '../lib/idle.js';

/**
 * Shown on /host 2 minutes before an idle room closes (1 hour by default).
 * "Keep open" counts as activity, so the room's idle clock starts again.
 */
export default function IdleWarning({ warning, onKeepOpen }) {
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (!warning) return undefined;
    setNow(performance.now());
    const timer = setInterval(() => setNow(performance.now()), 500);
    return () => clearInterval(timer);
  }, [warning]);
  if (!warning) return null;
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-xl border-2 border-money bg-[#3b2a00] p-3">
      <span className="text-lg" aria-hidden="true">⏳</span>
      <p className="grow font-bold">
        Nothing has happened for a while. This room closes in{' '}
        <span className="show-type text-2xl text-money tabular-nums">{formatCountdown(idleRemaining(warning, now))}</span>.
      </p>
      <button className="btn btn-gold" onClick={onKeepOpen}>Keep open</button>
    </div>
  );
}
