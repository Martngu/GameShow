import { useState } from 'react';
import { formatPoints } from '../lib/storage.js';

export default function BuzzPanel({ state, act }) {
  const { buzz, players, activeItem } = state;
  const [manual, setManual] = useState('');
  const winner = players.find((p) => p.id === buzz.winnerId);
  const name = (id) => players.find((p) => p.id === id)?.name ?? 'Unknown';
  const targetId = winner?.id ?? (players.some((p) => p.id === manual) ? manual : '');
  const resolved = activeItem && state.resolved[activeItem.key];
  const canJudge = Boolean(activeItem && targetId && !resolved);
  const judge = (verdict) => act('judge', { verdict, playerId: targetId });
  const half = activeItem ? Math.round(activeItem.value / 2) : 0;

  return (
    <section className={`panel space-y-3 p-3 ${winner ? '!border-money shadow-[0_0_24px_rgba(255,198,41,.4)]' : ''}`}>
      <div className="flex items-center justify-between gap-2">
        <h2 className="show-type text-2xl" aria-live="assertive">
          {winner ? <span className="text-money">{winner.name} buzzed first</span> : buzz.open ? 'Buzzers open' : 'Buzzers closed'}
        </h2>
        <button className="btn btn-sm" disabled={Boolean(winner)} onClick={() => act(buzz.open ? 'buzz.close' : 'buzz.open')}>
          {buzz.open ? 'Close' : 'Open'}
        </button>
      </div>

      {buzz.order.length > 1 && (
        <ol className="text-sm text-muted">
          {buzz.order.slice(1).map((o, i) => <li key={o.playerId}>{i + 2}. {name(o.playerId)}, +{o.ms} ms</li>)}
        </ol>
      )}

      {activeItem ? (
        <p className="text-sm">
          In play: <b>{activeItem.label}</b>
          {resolved && <span className="text-go"> (awarded to {name(resolved)})</span>}
        </p>
      ) : <p className="text-sm text-muted">Nothing in play. Judging is available once a question is open.</p>}

      {!winner && activeItem && !resolved && (
        <select className="field" aria-label="Judge a player who did not buzz" value={manual} onChange={(e) => setManual(e.target.value)}>
          <option value="">Judge someone without a buzz</option>
          {players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      )}

      <div className="grid grid-cols-3 gap-2">
        <button className="btn btn-go" disabled={!canJudge} onClick={() => judge('correct')}>Correct{activeItem ? ` +${formatPoints(activeItem.value)}` : ''}</button>
        <button className="btn btn-gold" disabled={!canJudge} onClick={() => judge('half')}>Half{activeItem ? ` +${formatPoints(half)}` : ''}</button>
        <button className="btn btn-red" disabled={!canJudge} onClick={() => judge('wrong')}>
          Wrong{state.show?.settings.deductOnWrong && activeItem ? ` -${formatPoints(activeItem.value)}` : ''}
        </button>
      </div>
      <div className="grid grid-cols-3 gap-2">
        <button className="btn btn-sm" disabled={!winner} title="No penalty. Lock this player out and reopen." onClick={() => act('buzz.pass')}>Pass</button>
        <button className="btn btn-sm" title="Show the question again and reopen for everyone not locked out" onClick={() => act('buzz.reopen')}>Re-show &amp; reopen</button>
        <button className="btn btn-sm" title="Clear all lockouts and reopen" onClick={() => act('buzz.reset')}>Reset buzzers</button>
      </div>

      <label className="flex cursor-pointer items-center justify-between rounded-lg bg-raise px-3 py-2">
        <span className="font-semibold">Re-show question on screen and phones</span>
        <input type="checkbox" className="size-5 accent-money" checked={!state.hidden} onChange={(e) => act('question.visibility', { hidden: !e.target.checked })} />
      </label>
      {state.hidden && <p className="text-sm text-money">The question is hidden from contestants.</p>}
    </section>
  );
}
