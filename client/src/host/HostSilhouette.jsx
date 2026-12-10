import HoldButton from '../components/HoldButton.jsx';
import { useRevealProgress } from '../lib/clock.js';

export default function HostSilhouette({ state, round, act }) {
  const live = state.round;
  const progress = useRevealProgress(live, state.receivedAt);
  const item = round.items[live.index];
  if (!item) return <section className="panel p-4">This round has no pictures yet. Add some in the template manager, then choose Apply edits.</section>;
  const status = { idle: 'Not started', running: 'Revealing', paused: 'Paused', revealed: 'Fully shown' }[live.status];

  return (
    <section className="panel space-y-3 p-4">
      <div className="flex gap-2 overflow-x-auto pb-1">
        {round.items.map((it, i) => (
          <button
            key={it.id}
            onClick={() => i !== live.index && act('sil.select', { index: i })}
            className={`w-24 shrink-0 rounded-lg border-2 bg-black/40 p-1 text-xs ${i === live.index ? 'border-money' : 'border-edge'} ${state.resolved[it.id] ? 'opacity-50' : ''}`}
          >
            {it.image ? <img src={it.image} alt="" className="h-12 w-full object-contain" /> : <span className="block h-12">No picture</span>}
            <span className="block truncate">{i + 1}. {it.answer}</span>
          </button>
        ))}
      </div>

      <div className="grid gap-3 md:grid-cols-2">
        {item.image ? <img src={item.image} alt="" className="h-60 w-full rounded-lg bg-[#9aa5e8] object-contain p-2" /> : <p>No picture uploaded.</p>}
        <div className="rounded-lg border-2 border-dashed border-money p-3">
          <p className="text-sm text-muted">Secret answer</p>
          <p className="show-type text-3xl text-money">{item.answer || 'Not set'}</p>
          {item.prompt && <p className="mt-2">Prompt: {item.prompt}</p>}
          {item.notes && <p className="mt-2 whitespace-pre-line text-sm">Host notes: {item.notes}</p>}
        </div>
      </div>

      <div className="flex items-center gap-3">
        <span className="w-28 font-semibold">{status}</span>
        <div className="h-3 grow overflow-hidden rounded-full bg-white/15">
          <div className="h-full origin-left bg-money" style={{ transform: `scaleX(${progress})` }} />
        </div>
        <span className="w-24 text-right tabular-nums">{((progress * live.durationMs) / 1000).toFixed(1)} / {live.durationMs / 1000}s</span>
      </div>

      <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
        <button className="btn btn-go" onClick={() => act('sil.start')}>{live.status === 'idle' ? 'Start' : 'Restart'}</button>
        {live.status === 'running' ? (
          <button className="btn" onClick={() => act('sil.pause')}>Pause reveal</button>
        ) : (
          <button className="btn btn-on" disabled={live.status !== 'paused'} onClick={() => act('sil.resume')}>Resume reveal</button>
        )}
        <HoldButton onConfirm={() => act('sil.instant')} disabled={live.status === 'revealed'}>Hold: instant reveal</HoldButton>
        <button className="btn" disabled={live.index >= round.items.length - 1} onClick={() => act('sil.select', { index: live.index + 1 })}>Next picture</button>
      </div>

      {live.answerRevealed ? (
        <button className="btn w-full" onClick={() => act('answer.hide')}>Hide answer on the big screen</button>
      ) : (
        <HoldButton className="btn-gold w-full !min-h-14 text-lg" onConfirm={() => act('answer.reveal')}>Hold to reveal answer</HoldButton>
      )}
    </section>
  );
}
