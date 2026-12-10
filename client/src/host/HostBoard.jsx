import { useEffect, useRef, useState } from 'react';
import HoldButton from '../components/HoldButton.jsx';
import { formatPoints } from '../lib/storage.js';
import { CARD_INFO, cardOf } from '../lib/cards.js';

/** High Roller: pick whose card it is, set the wager, lock it in. */
function RiskControls({ state, q, act }) {
  const risk = q.risk;
  const chosen = state.players.find((p) => p.id === risk.playerId);
  const max = chosen ? Math.max(0, chosen.score, ...(state.show?.rounds[state.roundIndex]?.values ?? [0])) : 0;
  const [amount, setAmount] = useState('');
  useEffect(() => setAmount(risk.draft ?? ''), [risk.draft, risk.playerId]);
  const set = (n) => { setAmount(n); act('risk.set', { amount: n }); };

  if (risk.phase === 'locked') {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-lg border-2 border-[#7c3aed] p-3">
        <p className="show-type grow text-xl">{chosen?.name} wagered {formatPoints(risk.wager)}. Only their buzzer is live.</p>
        <button className="btn btn-sm" onClick={() => window.confirm('Take the wager back and start over? Scores are not changed.') && act('risk.reset')}>Change player / wager</button>
      </div>
    );
  }
  return (
    <div className="space-y-2 rounded-lg border-2 border-[#7c3aed] p-3">
      <p className="show-type text-xl">1. Whose card is it?</p>
      <div className="flex flex-wrap gap-2">
        {state.players.map((p) => (
          <button key={p.id} className={`btn ${risk.playerId === p.id ? 'btn-on' : ''}`} onClick={() => act('risk.choose', { playerId: p.id })}>
            {p.name} <span className="text-muted">{formatPoints(p.score)}</span>
          </button>
        ))}
        {!state.players.length && <span className="text-muted">Nobody has joined yet.</span>}
      </div>
      {chosen && (
        <>
          <p className="show-type text-xl">2. {chosen.name} wagers (0 to {formatPoints(max)}). Their phone has a box and a slider too.</p>
          <p className={`rounded-lg p-2 font-bold ${risk.playerLocked ? 'bg-go text-black' : 'bg-black/40 text-muted'}`} role="status">
            {risk.playerLocked
              ? `${chosen.name} pressed Lock in: ${formatPoints(risk.draft ?? 0)}`
              : `${chosen.name} has not locked in yet${risk.draft !== null && risk.draft !== undefined ? ` (showing ${formatPoints(risk.draft)})` : ''}`}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <input className="field !w-32 text-lg" type="number" min={0} max={max} aria-label="Wager" value={amount} onChange={(e) => setAmount(e.target.value)} onBlur={() => amount !== '' && act('risk.set', { amount })} />
            <button className="btn btn-sm" onClick={() => set(0)}>0</button>
            <button className="btn btn-sm" onClick={() => set(Math.round(max / 2))}>Half</button>
            <button className="btn btn-sm" onClick={() => set(max)}>All in</button>
            <button className={`btn btn-gold grow !min-h-12 text-lg ${risk.playerLocked ? 'ring-2 ring-white' : ''}`} disabled={amount === ''} onClick={() => act('risk.lock', { amount })}>
              3. Next: reveal the question ({amount === '' ? 'no wager yet' : formatPoints(Number(amount))})
            </button>
          </div>
        </>
      )}
      <p className="text-xs text-muted">Everyone else's buzzer is locked. The question stays off the big screen until you press Next. Their Lock in only tells you the wager is final.</p>
    </div>
  );
}

/** Audio tile: the clip plays on the big screen. Right arrow (or Play) starts it, a buzz pauses it. */
function AudioControls({ q, winner, act }) {
  const status = q.audio.status;
  const buzzed = Boolean(winner);
  const say = {
    ready: 'Audio is ready to play on the big screen. Press Right arrow (or Play). Buzzers open when it starts.',
    playing: 'Playing on the big screen. If someone buzzes in it pauses; Right arrow then gives them the points.',
    paused: buzzed ? `${winner.name} buzzed in and the audio is paused. Right arrow = correct, Left = wrong (the clip carries on).` : 'Paused.',
    stopped: 'Audio stopped.',
  }[status];
  return (
    <div className={`space-y-2 rounded-lg border-2 p-3 ${status === 'ready' ? 'border-money bg-[#3b2a00]' : 'border-edge'}`} role="status">
      <p className="show-type text-xl">🔊 Audio clip: {status === 'ready' ? 'READY TO PLAY' : status.toUpperCase()}</p>
      <p className="text-sm">{say}</p>
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-gold !min-h-12" disabled={status === 'playing' || buzzed} onClick={() => act('audio.play')}>
          {status === 'ready' ? 'Play (→)' : 'Resume (→)'}
        </button>
        <button className="btn !min-h-12" disabled={buzzed || status === 'ready'} onClick={() => act('audio.replay')}>Replay from start (←)</button>
        <button className="btn !min-h-12" disabled={status !== 'playing'} onClick={() => act('audio.stop')}>Stop</button>
      </div>
    </div>
  );
}

/** Steal tile: who loses the points when the winner answers right. */
function StealControls({ state, q, act }) {
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border-2 border-buzz p-3">
      <span className="show-type text-lg">Steal from:</span>
      <button className={`btn btn-sm ${!q.stealFrom ? 'btn-on' : ''}`} onClick={() => act('board.stealFrom', { playerId: null })}>The leader</button>
      {state.players.map((p) => (
        <button key={p.id} className={`btn btn-sm ${q.stealFrom === p.id ? 'btn-on' : ''}`} onClick={() => act('board.stealFrom', { playerId: p.id })}>
          {p.name}
        </button>
      ))}
      <span className="w-full text-xs text-muted">If the winner is right, these points move from that player to the winner. The winner is never robbed of their own points.</span>
    </div>
  );
}

export default function HostBoard({ state, round, act }) {
  const q = state.question;
  const topRef = useRef(null);
  const [showTiles, setShowTiles] = useState(false);
  let open = null;
  round.categories.forEach((category) => {
    const row = category.clues.findIndex((c) => c.id === q?.clueId);
    if (row >= 0) {
      const clue = category.clues[row];
      const card = cardOf(clue);
      open = { category, clue, card, value: round.values[row] * (card === 'double' ? 2 : 1) };
    }
  });

  // The question panel and the tiles share one spot, so opening or closing a tile never moves the page.
  // Only if the spot is off screen (a long page on a phone) do we bring it back, and only just far enough.
  const openId = q?.clueId ?? null;
  useEffect(() => {
    setShowTiles(false);
    const el = topRef.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top;
    if (top < 0 || top > window.innerHeight * 0.6) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
  }, [openId]);

  const info = open && CARD_INFO[open.card];
  const showGrid = !open || showTiles;

  return (
    <div ref={topRef} className="scroll-mt-2 space-y-3">
      {open && (
        <section className="panel space-y-3 !border-money p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="show-type text-2xl">
              {open.category.title} for {formatPoints(q.risk?.phase === 'locked' ? q.risk.wager : open.value)}
              {info && <span className={`ml-2 rounded-lg px-2 py-0.5 text-base ${info.color}`}>{info.name.toUpperCase()}</span>}
            </h2>
          </div>
          {open.card === 'risk' && <RiskControls state={state} q={q} act={act} />}
          {open.card === 'steal' && <StealControls state={state} q={q} act={act} />}
          {q.audio && <AudioControls q={q} winner={state.players.find((p) => p.id === state.buzz.winnerId)} act={act} />}
          <div className="flex gap-3">
            {open.clue.image && <img src={open.clue.image} alt="" className="h-28 w-40 shrink-0 rounded-lg bg-black/40 object-contain" />}
            <p className="whitespace-pre-line text-lg">{open.clue.question || <em>{open.clue.audio ? 'Audio question (no text)' : 'No question text'}</em>}</p>
          </div>
          <div className="rounded-lg border-2 border-dashed border-money p-3">
            <p className="text-sm text-muted">Secret answer</p>
            <p className="show-type text-3xl text-money">{open.clue.answer || 'Not set'}</p>
            {open.clue.notes && <p className="mt-1 whitespace-pre-line text-sm">Host notes: {open.clue.notes}</p>}
          </div>
          {!q.answerRevealed && (
            <p className="text-xs text-muted">Remote: someone buzzed, Right = correct, Left = wrong. Nobody buzzed, hold Right to reveal. Right again = back to board.{q.audio ? ' Audio tile: Right plays the clip first, Left plays it again.' : ''}</p>
          )}
          {q.answerRevealed ? (
            <button className="btn w-full" onClick={() => act('answer.hide')}>Hide answer on the big screen</button>
          ) : (
            <HoldButton className="btn-gold w-full !min-h-14 text-lg" onConfirm={() => act('answer.reveal')}>
              Hold to reveal answer
            </HoldButton>
          )}
          {/* Always in reach, even on a long page. */}
          <div className="sticky bottom-2 z-20 grid grid-cols-[1fr_2fr] gap-2 rounded-xl bg-stage/90 p-1 backdrop-blur">
            <button className="btn !min-h-14 text-base" onClick={() => act('board.close', { markUsed: false })}>Back, keep tile</button>
            <button className="btn btn-gold !min-h-14 text-2xl" onClick={() => act('board.close', { markUsed: true })}>Done, back to board</button>
          </div>
          <button className="btn btn-sm w-full" onClick={() => setShowTiles((v) => !v)}>{showTiles ? 'Hide the tiles' : 'Peek at the other tiles'}</button>
        </section>
      )}

      {showGrid && (
        <section className="panel overflow-x-auto p-3">
          <div
            className="grid gap-2"
            style={{ gridTemplateColumns: `repeat(${round.categories.length || 1}, minmax(8.5rem, 1fr))` }}
          >
            {round.categories.map((category) => (
              <div key={category.id} className="space-y-2">
                <h3 className="show-type flex h-14 items-center justify-center rounded-lg bg-spot/70 p-1 text-center leading-tight">{category.title}</h3>
                {category.clues.map((clue, row) => {
                  const used = state.used[clue.id];
                  const active = q?.clueId === clue.id;
                  const card = cardOf(clue);
                  return (
                    <div key={clue.id} className={`rounded-lg border ${active ? 'border-money bg-[#3b2a00]' : 'border-edge bg-raise'} ${used && !active ? 'opacity-45' : ''}`}>
                      <button
                        className="block w-full p-2 text-left"
                        title={clue.question}
                        onClick={() => {
                          if (active) return;
                          if (used && !window.confirm('This tile was already played. Open it again?')) return;
                          if (open && !window.confirm('Switch to this tile? The open question is closed without being marked played.')) return;
                          act('board.open', { clueId: clue.id });
                        }}
                      >
                        <span className="show-type text-xl">{formatPoints(round.values[row])}{card !== 'none' && <span className={`ml-1 rounded px-1 text-xs ${CARD_INFO[card].color}`} title={CARD_INFO[card].help}>{CARD_INFO[card].short}</span>}</span>
                        <span className="block truncate text-xs text-money">{clue.answer || 'No answer set'}</span>
                      </button>
                      <button className="w-full border-t border-edge py-0.5 text-xs text-muted" onClick={() => act('board.setUsed', { clueId: clue.id, used: !used })}>
                        {used ? 'Mark unplayed' : 'Mark played'}
                      </button>
                    </div>
                  );
                })}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
