import { useState } from 'react';
import Fold from '../components/Fold.jsx';
import TimerDisplay from '../components/TimerDisplay.jsx';

export default function TimerPanel({ state, act }) {
  const [custom, setCustom] = useState('45');
  const { timer } = state;
  return (
    <Fold id="timer" title="Timer">
      <div className="flex items-center gap-3">
        <TimerDisplay timer={timer} receivedAt={state.receivedAt} className="text-4xl" />
        <button className="btn btn-sm btn-go" disabled={timer.running} onClick={() => act('timer.start')}>Start timer</button>
        <button className="btn btn-sm" disabled={!timer.running} onClick={() => act('timer.pause')}>Pause timer</button>
        <button className="btn btn-sm" onClick={() => act('timer.reset')}>Reset</button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {[10, 20, 30, 60].map((s) => (
          <button key={s} className="btn btn-sm" onClick={() => act('timer.set', { seconds: s, start: true })}>{s}s</button>
        ))}
        <input className="field !min-h-8 !w-20" type="number" min="1" aria-label="Custom seconds" value={custom} onChange={(e) => setCustom(e.target.value)} />
        <button className="btn btn-sm" onClick={() => act('timer.set', { seconds: custom })}>Set</button>
        <button className="btn btn-sm btn-go" onClick={() => act('timer.set', { seconds: custom, start: true })}>Set &amp; start</button>
      </div>
    </Fold>
  );
}
