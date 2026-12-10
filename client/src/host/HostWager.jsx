import HoldButton from '../components/HoldButton.jsx';
import { useFold } from '../components/Fold.jsx';
import { formatPoints } from '../lib/storage.js';

const PHASES = { idle: 'Not started', wagering: 'Wagers open', drawing: 'Drawing open', judging: 'Drawings locked' };

export default function HostWager({ state, round, act }) {
  const live = state.round;
  if (!live || live.type !== 'wager') return null;
  const { phase } = live;
  const people = state.players.map((p) => ({ player: p, live: live.players.find((x) => x.id === p.id) })).filter((x) => x.live);
  const [controlsOpen, toggleControls] = useFold('wager-controls');
  const everyoneRevealed = people.length > 0 && people.every(({ live: l }) => l.wager !== null);

  return (
    <section className="panel space-y-4 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="show-type text-2xl">{round.category || round.title}</h2>
        <span className="rounded-full bg-raise px-3 py-1 text-sm font-semibold" role="status">{PHASES[phase] ?? phase}</span>
      </div>

      <div className="rounded-lg border-2 border-dashed border-money p-3">
        <p className="whitespace-pre-line text-lg">{live.prompt || <em>No question text</em>}</p>
        <p className="mt-2 text-sm text-muted">Secret answer</p>
        <p className="show-type text-3xl text-money">{live.answer || 'Not set'}</p>
        {live.notes && <p className="mt-1 whitespace-pre-line text-sm">Host notes: {live.notes}</p>}
      </div>

      <div className="rounded-lg border-2 border-money bg-raise/60 p-3" aria-label="Step through the round">
        <p className="text-sm text-muted">Right arrow / remote Right = next step, Left = back one step (all the way back to open wagers). Going back to wagers takes back any points already awarded.</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
          <button className="btn" disabled={phase === 'idle' || phase === 'wagering'} onClick={() => act('wager.back')}>
            {phase === 'drawing' ? 'Back: reopen wagers' : 'Back'}
          </button>
          <button className="btn btn-gold sm:col-span-2 py-3 text-lg" disabled={!live.nextLabel} onClick={() => act('wager.next')}>
            {live.nextLabel ? `Next: ${live.nextLabel}` : 'Answer is showing. Award the points below.'}
          </button>
        </div>
      </div>

      <details className="rounded-lg border border-edge p-2">
        <summary className="cursor-pointer text-sm text-muted">Manual controls (jump to any step)</summary>
      <div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <button className={`btn ${phase === 'wagering' ? 'btn-on' : ''}`} onClick={() => act('wager.open')}>Open wagers (again)</button>
        <button className={`btn ${phase === 'drawing' ? 'btn-on' : ''}`} onClick={() => act('wager.draw')}>Show question and start drawing</button>
        <button className={`btn ${phase === 'judging' ? 'btn-on' : ''}`} disabled={phase !== 'drawing' && phase !== 'judging'} onClick={() => act('wager.lock')}>Lock drawings</button>
        <button className="btn btn-gold" onClick={() => act('wager.showAnswer', { show: true })}>Show answer</button>
      </div>
      </details>

      <div className="flex flex-wrap gap-2">
        <button className="btn" disabled={everyoneRevealed} onClick={() => act('wager.revealNext')}>Reveal next wager</button>
        <button className="btn btn-gold" disabled={everyoneRevealed} onClick={() => act('wager.revealAll')}>Reveal all wagers</button>
        <button className="btn btn-sm" onClick={() => act('wager.hideWagers')}>Hide wagers</button>
        <button className="btn btn-sm" onClick={() => act('wager.showDrawing', { show: true })}>Show all drawings on big screen</button>
        <button className="btn btn-sm" onClick={() => act('wager.showDrawing', { show: false })}>Hide all drawings from big screen</button>
        <button className="btn btn-sm" onClick={() => act('wager.showAnswer', { show: false })}>Hide answer</button>
        <button className="btn btn-sm" onClick={() => act('wager.question', { show: live.questionShown === false })}>
          {live.questionShown === false ? 'Show question on big screen' : 'Hide question from big screen'}
        </button>
        <button className="btn btn-sm" disabled={!live.focus} onClick={() => act('wager.spotlight', { playerId: null })}>End spotlight</button>
        <span className="grow" />
        <HoldButton className="btn-sm" onConfirm={() => act('wager.reset')} title="Hold to clear every wager, drawing and verdict for this round">
          Hold to reset round
        </HoldButton>
      </div>

      <button type="button" className="btn btn-sm w-full" aria-expanded={controlsOpen} onClick={toggleControls}>
        Contestants {controlsOpen ? '▲ hide' : '▼ show'}
      </button>
      {controlsOpen && <ul className="grid gap-2 md:grid-cols-2" aria-label="Contestants">
        {people.map(({ player, live: l }) => {
          const done = Boolean(l.verdict);
          return (
            <li key={player.id} className={`space-y-2 rounded-lg border-2 p-3 ${done ? (l.verdict === 'correct' ? 'border-go' : 'border-buzz') : 'border-edge'}`}>
              <div className="flex items-center justify-between gap-2">
                <b className="truncate">{player.name}</b>
                <span className="text-sm text-muted">Score {formatPoints(player.score)}{l.total !== undefined && l.total !== player.score ? ` (was ${formatPoints(l.total)})` : ''} · max {formatPoints(l.max ?? 0)}</span>
              </div>
              <p className="show-type text-2xl text-money">
                {phase === 'wagering' && l.draft !== undefined && l.draft !== l.wager ? (
                  <>Typing {formatPoints(l.draft)} <span className="text-sm font-normal text-muted">(locks in when you move on)</span></>
                ) : l.submitted || l.wager ? `Wager ${formatPoints(l.wager ?? 0)}` : <span className="text-muted">No wager yet</span>}
              </p>
              {l.drawing ? (
                <div className="relative">
                  <img src={l.drawing} alt={`${player.name}'s drawing`} className="h-64 w-full rounded-lg bg-black/45 object-contain" />
                  {l.locked && <span className="absolute right-1 top-1 rounded-full bg-go px-2 text-xs font-bold text-black">Locked in</span>}
                <span className={`absolute left-1 top-1 rounded-full px-2 text-xs font-bold ${l.shown ? 'bg-money text-black' : 'bg-black/70 text-muted'}`}>
                    {l.shown ? (live.focus === player.id ? 'On big screen, spotlight' : 'On big screen') : 'Private, only you can see this'}
                  </span>
                </div>
              ) : (
                round.drawing !== false && <p className="text-sm text-muted">{l.locked ? 'Locked in (blank)' : l.drawn ? 'Drawing received' : 'Waiting for them to draw'}</p>
              )}
              {l.locked && phase === 'drawing' && (
                <button className="btn btn-sm w-full" onClick={() => act('wager.unlockDrawing', { playerId: player.id })}>Let them edit again</button>
              )}
              <div className="grid grid-cols-2 gap-2">
                <button className={`btn btn-sm btn-gold ${live.focus === player.id ? 'ring-2 ring-white' : ''}`} onClick={() => act('wager.spotlight', { playerId: player.id })}>Reveal this drawing</button>
                <button className="btn btn-sm" onClick={() => act('wager.showDrawing', { playerId: player.id, show: false })}>Hide it again</button>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button className={`btn btn-sm btn-go ${l.verdict === 'correct' ? 'ring-2 ring-white' : ''}`} onClick={() => act('wager.judge', { playerId: player.id, verdict: 'correct' })}>Correct{l.verdict === 'correct' ? ' ✓' : ''}</button>
                <button className={`btn btn-sm btn-red ${l.verdict === 'wrong' ? 'ring-2 ring-white' : ''}`} onClick={() => act('wager.judge', { playerId: player.id, verdict: 'wrong' })}>Wrong{l.verdict === 'wrong' ? ' ✓' : ''}</button>
              </div>
            </li>
          );
        })}
        {!people.length && <li className="text-muted">No contestants have joined yet.</li>}
      </ul>}
    </section>
  );
}
