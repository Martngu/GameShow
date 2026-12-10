import { useState } from 'react';
import HoldButton from '../components/HoldButton.jsx';
import TimerDisplay from '../components/TimerDisplay.jsx';

function CustomAnswer({ act, promptIndex, who }) {
  const [text, setText] = useState('');
  const [points, setPoints] = useState('0');
  const add = async () => {
    if (await act('fast.custom', { text, points: Number(points) || 0, promptIndex })) {
      setText('');
      setPoints('0');
    }
  };
  return (
    <div className="flex flex-wrap items-end gap-2 rounded-lg border border-edge p-2">
      <label className="min-w-48 grow text-sm">
        Custom answer from {who}
        <input className="field" maxLength={80} value={text} placeholder="Type what they said" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} />
      </label>
      <label className="w-24 text-sm">
        Points
        <input className="field" inputMode="numeric" value={points} onChange={(e) => setPoints(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && add()} />
      </label>
      <button className="btn btn-gold" disabled={!text.trim()} onClick={add}>Add custom answer</button>
    </div>
  );
}

/** Clock length: 25 s by default (the round's setting); the host can change it any time before starting. */
function Duration({ f, act, running }) {
  const [v, setV] = useState('');
  const apply = (sec) => act('fast.setDuration', { seconds: sec });
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="text-muted">Clock length: <b className="text-white">{f.timerSec}s</b></span>
      {[15, 25, 30, 45, 60].map((n) => (
        <button key={n} className={`btn btn-sm ${f.timerSec === n ? 'btn-on' : ''}`} disabled={running} onClick={() => apply(n)}>{n}s</button>
      ))}
      <input className="field !min-h-8 !w-20" inputMode="numeric" aria-label="Custom clock seconds" placeholder="secs" value={v} disabled={running}
        onChange={(e) => setV(e.target.value.replace(/\D/g, ''))} onKeyDown={(e) => e.key === 'Enter' && v && apply(Number(v)) && setV('')} />
      <button className="btn btn-sm" disabled={running || !v} onClick={() => { apply(Number(v)); setV(''); }}>Set</button>
    </div>
  );
}

/** Final score: private to the host (tap to peek), shown on the big screen only when the host clicks. */
function FinalScore({ f, name, total, team, act }) {
  const [peek, setPeek] = useState(false);
  const t = [total(0), total(1)];
  const lead = t[0] === t[1] ? 'Tied' : `${name(t[0] > t[1] ? 0 : 1)} leads`;
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg bg-raise p-2">
      <span className="text-sm font-semibold">Final score (only you)</span>
      {peek ? (
        <span className="show-type text-xl text-money">
          {team ? `Team ${t[0] + t[1]}` : `${name(0)} ${t[0]} : ${t[1]} ${name(1)} (${lead})`}
        </span>
      ) : (
        <span className="text-muted">hidden</span>
      )}
      <button className="btn btn-sm" onClick={() => setPeek(!peek)}>{peek ? 'Hide from me' : 'Peek'}</button>
      <button className={`btn btn-sm ${f.finalShown ? 'btn-on' : 'btn-gold'}`} onClick={() => act('fast.finalScore', { show: !f.finalShown })}>
        {f.finalShown ? 'Hide final score on big screen' : 'Show final score on big screen'}
      </button>
    </div>
  );
}

export default function HostFastMoney({ state, round, act }) {
  const f = state.fastData;
  const live = state.round;
  if (!f || !live) return null;
  const prompt = round.prompts[f.promptIndex];
  const total = (slot) => Object.values(f.entries[slot]).reduce((s, e) => s + e.points, 0);
  const name = (slot) => state.players.find((p) => p.id === f.finalists[slot])?.name ?? `Finalist ${slot + 1}`;
  const boardOn = f.board.index === f.promptIndex;
  const unbanked = [0, 1].some((s) => f.finalists[s] && total(s) !== f.banked[s]);
  const finaleOf = (slot) => state.finale?.[f.finalists[slot]] ?? 0;
  const count = round.prompts.length;
  const isLast = f.promptIndex === count - 1;
  const answered = Object.keys(f.entries[f.active]).length;
  const allIn = count > 0 && answered >= count;
  const seconds = f.timerSec ?? round.timerSec ?? 25;
  const curEntry = f.entries[f.active][f.promptIndex];
  const nextPrompt = () => act('fast.next');

  return (
    <section className="panel space-y-4 p-4">
      <div className="grid gap-3 md:grid-cols-2">
        {[0, 1].map((slot) => (
          <div key={slot} className={`space-y-2 rounded-lg border-2 p-3 ${f.active === slot ? 'border-money' : 'border-edge'}`}>
            <select className="field" aria-label={`Finalist ${slot + 1}`} value={f.finalists[slot] ?? ''} onChange={(e) => act('fast.finalist', { slot, playerId: e.target.value })}>
              <option value="">Choose finalist {slot + 1}</option>
              {state.players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
            {f.finalists[slot] && (
              <label className="flex items-center gap-2 text-sm text-muted">
                Finale tally (separate)
                <input className="field !w-24 !py-1" inputMode="numeric" aria-label={`Finale tally for ${name(slot)}`} defaultValue={finaleOf(slot)} key={`${f.finalists[slot]}-${finaleOf(slot)}`}
                  onBlur={(ev) => Number(ev.target.value) !== finaleOf(slot) && act('finale.set', { playerId: f.finalists[slot], points: Number(ev.target.value) || 0 })} />
              </label>
            )}
            <div className="flex items-center justify-between gap-2">
              <span className="show-type text-3xl text-money">{total(slot)}</span>
              <button className="btn btn-sm" onClick={() => act('fast.cover', { slot, covered: !f.covered[slot] })}>
                {f.covered[slot] ? 'Uncover on screen' : 'Cover on screen'}
              </button>
              <button className={`btn btn-sm ${f.active === slot ? 'btn-on' : ''}`} disabled={f.active === slot} onClick={() => act('fast.active', { slot })}>
                {f.active === slot ? 'Playing now' : 'Switch to this player'}
              </button>
            </div>
          </div>
        ))}
      </div>
      <p className="text-center text-sm text-muted">
        Finalists start as 1st and 2nd place by score. Finale points are counted separately and never change the regular scores.{' '}
        <button className="btn btn-sm" disabled={f.banked.some(Boolean)} onClick={() => act('fast.prefill')}>Use 1st and 2nd place</button>
      </p>
      <p className="text-center">
        {round.scoring === 'team' ? `Team total ${total(0) + total(1)}` : 'The finalist with the most points wins.'}
      </p>

      <div className="flex flex-wrap items-center gap-3">
        <TimerDisplay timer={state.timer} receivedAt={state.receivedAt} className="text-5xl" />
        {state.timer.running ? (
          <button className="btn" onClick={() => act('fast.pause')}>Pause clock</button>
        ) : (
          <button className="btn btn-go" onClick={() => act('fast.start')}>
            {state.timer.expired || state.timer.remainingMs === state.timer.durationMs ? 'Start clock' : 'Resume clock'}
          </button>
        )}
        <button className="btn" onClick={() => act('fast.resetTimer')}>Reset clock</button>
        <button className="btn" onClick={() => act('fast.showPrompt', { show: !f.showPrompt })}>{f.showPrompt ? 'Hide prompt' : 'Show prompt'}</button>
      </div>
      <Duration f={{ timerSec: seconds }} act={act} running={state.timer.running} />

      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`rounded-lg px-3 py-1 text-lg font-bold ${isLast ? 'animate-pulse bg-buzz text-white' : 'bg-raise'}`}>
            {isLast ? `LAST PROMPT (${f.promptIndex + 1} of ${count})` : `Prompt ${f.promptIndex + 1} of ${count}`}
          </span>
          <button className="btn btn-gold btn-sm" disabled={isLast} onClick={nextPrompt}>Next prompt &raquo;</button>
          <span className="text-sm text-muted">{answered} of {count} answered by {name(f.active)}</span>
          {allIn && <span className="rounded-lg bg-go px-3 py-1 text-sm font-bold text-black">All answers are in. Next: switch finalist or start the grand reveal.</span>}
        </div>
        <div className="flex flex-wrap gap-2">
          {round.prompts.map((p, i) => {
            const entry = f.entries[f.active][i];
            const last = i === count - 1;
            return (
              <button key={p.id} title={p.prompt} className={`btn !h-auto !min-h-12 flex-col !gap-0 !px-3 !py-1 ${i === f.promptIndex ? 'btn-on' : ''}`} onClick={() => act('fast.prompt', { index: i })}>
                <span className="text-xs font-normal">{last ? `${i + 1} (last)` : `Prompt ${i + 1}`}</span>
                <span className={`show-type text-lg ${entry ? 'text-money' : 'text-muted'}`}>{entry ? `${entry.points} pts` : 'open'}</span>
              </button>
            );
          })}
        </div>
      </div>

      {!prompt ? <p>This round has no prompts yet.</p> : (
        <>
          <div>
            <div className="flex flex-wrap items-start justify-between gap-2">
              <h2 className="show-type min-w-0 flex-1 text-2xl">{prompt.prompt}</h2>
              <button className="btn btn-gold" disabled={isLast} onClick={nextPrompt}>Next &raquo;</button>
            </div>
            {[0, 1].some((sl) => f.entries[sl][f.promptIndex]) && (
              <p className="rounded-lg bg-raise p-2 text-sm">
                The question was &ldquo;{prompt.prompt}&rdquo;{' '}
                {[0, 1].filter((sl) => f.entries[sl][f.promptIndex]).map((sl) => {
                  const e = f.entries[sl][f.promptIndex];
                  return <span key={sl}>{name(sl)} said <b>{e.text}</b> &mdash; survey says <b className="text-money">{e.points}</b>. </span>;
                })}
              </p>
            )}
            {prompt.notes && <p className="text-sm text-muted">Host notes: {prompt.notes}</p>}
            <p className="text-sm text-muted">Tap the answer when {name(f.active)} says it. It stays hidden on the big screen until the grand reveal.</p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            {prompt.answers.map((a, i) => {
              const takenBy = [0, 1].filter((s) => f.entries[s][f.promptIndex]?.answerIndex === i);
              return (
                <button
                  key={`${prompt.id}-${i}`}
                  className={`btn !min-h-14 !justify-start text-left ${takenBy.includes(f.active) ? 'btn-on' : ''}`}
                  onClick={() => act('fast.mark', { answerIndex: i, promptIndex: f.promptIndex })}
                >
                  <span className="flex w-full items-center justify-between gap-3">
                    <span>
                      {a.text}
                      {takenBy.length > 0 && <span className="block text-xs font-normal">Given by {takenBy.map(name).join(' and ')}</span>}
                    </span>
                    <span className="show-type text-2xl text-money">{a.points}</span>
                  </span>
                </button>
              );
            })}
            <button className="btn !min-h-14 btn-red" onClick={() => act('fast.mark', { answerIndex: null, promptIndex: f.promptIndex })}>
              No match (0)
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-sm" disabled={!f.entries[f.active][f.promptIndex]} onClick={() => act('fast.clear', { slot: f.active, promptIndex: f.promptIndex })}>
              Remove {name(f.active)}&rsquo;s answer here
            </button>
            <button className="btn btn-sm" disabled={f.promptIndex >= round.prompts.length - 1} onClick={() => act('fast.prompt', { index: f.promptIndex + 1 })}>Skip to next prompt</button>
            {boardOn ? (
              <button className="btn btn-sm btn-on" onClick={() => act('fast.board', { promptIndex: f.promptIndex, show: false })}>Hide survey board</button>
            ) : (
              <HoldButton className="btn-sm" onConfirm={() => act('fast.board', { promptIndex: f.promptIndex, show: true })}>Hold: show all answers on screen</HoldButton>
            )}
          </div>
          <CustomAnswer act={act} promptIndex={f.promptIndex} who={name(f.active)} />
          <div className="space-y-2 rounded-lg border border-edge p-2">
            <p className="text-sm text-muted">Answers entered so far (only you see these until the grand reveal). Change points here.</p>
            {[0, 1].map((slot) => (
              <div key={slot} className={`space-y-1 rounded-lg p-2 ${f.active === slot ? 'bg-spot/40' : 'bg-raise'}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold">{name(slot)}</span>
                  <span className="text-sm">
                    <span className="text-muted">Total </span>
                    <span className="show-type text-2xl text-money">{total(slot)}</span>
                   
                  </span>
                </div>
                {Object.keys(f.entries[slot]).length === 0 && <p className="text-sm text-muted">No answers yet.</p>}
                {Object.keys(f.entries[slot]).sort((x, y) => x - y).map((pi) => {
                  const e = f.entries[slot][pi];
                  const lastRow = Number(pi) === count - 1;
                  return (
                    <div key={`${slot}-${pi}`} className="flex items-center gap-2 text-sm">
                      <span className={`w-20 shrink-0 rounded px-1 text-center text-xs font-bold ${lastRow ? 'bg-buzz text-white' : 'bg-black/30 text-muted'}`}>{lastRow ? `#${Number(pi) + 1} LAST` : `#${Number(pi) + 1}`}</span>
                      <span className="min-w-0 grow truncate">{e.text}{e.custom ? ' (custom)' : ''}</span>
                      <input className="field !w-20 !py-1" inputMode="numeric" aria-label={`Points for ${name(slot)} answer ${Number(pi) + 1}`} defaultValue={e.points} key={`${e.text}-${e.points}`}
                        onBlur={(ev) => Number(ev.target.value) !== e.points && act('fast.setPoints', { slot, promptIndex: Number(pi), points: Number(ev.target.value) || 0 })} />
                      <span className="text-muted">pts</span>
                      <button className="btn btn-sm" onClick={() => act('fast.clear', { slot, promptIndex: Number(pi) })}>Remove</button>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </>
      )}

      <div className="space-y-2 rounded-lg border-2 border-money p-3">
        <h3 className="show-type text-xl">Grand reveal on the big screen</h3>
        <FinalScore f={f} name={name} total={total} team={round.scoring === 'team'} act={act} />
        {!f.grand ? (
          <button className="btn btn-gold !min-h-14 text-lg" onClick={() => act('fast.grand', { mode: 'start' })}>Start grand reveal</button>
        ) : (
          <>
            <p className="text-sm text-muted">
              {live.revealStep >= live.stepCount
                ? 'Everything is revealed.'
                : `Next: ${name(live.revealStep % 2)}, answer ${Math.floor(live.revealStep / 2) + 1}.`} ({live.revealStep} of {live.stepCount})
            </p>
            {live.revealPrompt && (
              <p className="rounded-lg bg-raise p-2 text-sm">The question was &ldquo;{live.revealPrompt}&rdquo;</p>
            )}
            <div className="flex flex-wrap gap-2">
              <button className="btn btn-gold !min-h-14 grow text-xl" disabled={live.revealStep >= live.stepCount} onClick={() => act('fast.grand', { mode: 'next' })}>Next &raquo; (reveal)</button>
              <button className="btn !min-h-14" disabled={live.revealStep >= live.stepCount} onClick={() => act('fast.grand', { mode: 'all' })}>Reveal all at once</button>
              <button className="btn !min-h-14" disabled={live.revealStep === 0} onClick={() => act('fast.grand', { mode: 'back' })}>Back one</button>
              <button className="btn !min-h-14" onClick={() => act('fast.grand', { mode: 'off' })}>Stop reveal</button>
            </div>
          </>
        )}
      </div>

      <div className="flex flex-wrap gap-2 border-t border-edge pt-3">
        <button className="btn btn-gold" disabled={!unbanked} onClick={() => act('fast.bank')}>Add to the finale tally</button>
        <button className="btn" onClick={() => window.confirm('Clear all finale answers? Points already in the finale tally stay.') && act('fast.reset')}>Reset fast money</button>
      </div>
    </section>
  );
}
