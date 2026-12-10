import { useState } from 'react';
import Fold from '../components/Fold.jsx';
import { Signature } from '../components/Scoreboard.jsx';
import { formatPoints } from '../lib/storage.js';

function PlayerEditor({ player, state, act }) {
  const [amount, setAmount] = useState('100');
  const [reason, setReason] = useState('');
  const playerId = player.id;
  const value = Math.abs(Number(amount));
  const locked = state.buzz.lockedOut.includes(playerId);
  const adjust = (delta) => act('score.adjust', { playerId, delta, label: reason });

  return (
    <div className="space-y-3 border-t border-edge p-2">
      <div className="flex flex-wrap gap-2">
        <input className="field !w-24" type="number" aria-label="Points" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <button className="btn btn-sm btn-go" onClick={() => adjust(value)}>Add</button>
        <button className="btn btn-sm btn-red" onClick={() => adjust(-value)}>Deduct</button>
        <button className="btn btn-sm" onClick={() => act('score.set', { playerId, score: amount, label: reason })}>Set score to this</button>
        <input className="field" placeholder="Reason (optional, saved in history)" value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-sm" onClick={() => act('buzz.lockout', { playerId, locked: !locked })}>{locked ? 'Unlock buzzer' : 'Lock out buzzer'}</button>
        <button className="btn btn-sm" onClick={() => { const name = window.prompt('New name', player.name); if (name !== null) act('player.rename', { playerId, name }); }}>Rename</button>
        <button className="btn btn-sm" onClick={() => window.confirm(`Remove ${player.name} from the game?`) && act('player.remove', { playerId })}>Remove</button>
      </div>
    </div>
  );
}

/** Host-only: a phone that joined as a new account takes over an existing player. */
function MergePanel({ state, act }) {
  const [open, setOpen] = useState(false);
  const [fromId, setFromId] = useState('');
  const [intoId, setIntoId] = useState('');
  const from = state.players.find((p) => p.id === fromId);
  const into = state.players.find((p) => p.id === intoId);
  const ready = from && into && from.id !== into.id;
  const merge = async () => {
    if (!ready) return;
    if (await act('player.mergeInto', { fromId: from.id, intoId: into.id })) {
      setFromId('');
      setIntoId('');
      setOpen(false);
    }
  };
  if (state.players.length < 2) return null;
  if (!open) return <button className="btn btn-sm w-full" onClick={() => setOpen(true)}>Merge: new account takes a player's place</button>;
  return (
    <div className="space-y-2 rounded-lg border-2 border-money p-2">
      <p className="text-sm font-semibold">Merge a new account into an existing player</p>
      <label className="block text-sm">
        1. The NEW account (the phone that joined by mistake)
        <select className="field" value={fromId} onChange={(e) => setFromId(e.target.value)}>
          <option value="">Choose the new account</option>
          {state.players.filter((p) => p.id !== intoId).map((p) => <option key={p.id} value={p.id}>{p.name} ({formatPoints(p.score)})</option>)}
        </select>
      </label>
      <label className="block text-sm">
        2. The EXISTING player it takes the place of (keeps score and drawing)
        <select className="field" value={intoId} onChange={(e) => setIntoId(e.target.value)}>
          <option value="">Choose the existing player</option>
          {state.players.filter((p) => p.id !== fromId).map((p) => <option key={p.id} value={p.id}>{p.name} ({formatPoints(p.score)})</option>)}
        </select>
      </label>
      {ready && (
        <p className="rounded-lg bg-raise p-2 text-sm">
          <b>{from.name}</b>&rsquo;s phone will take the place of <b>{into.name}</b>. {into.name} keeps {formatPoints(into.score)} points. {from.name} becomes inactive: gone from the big screen and scoreboard, but still listed below for you.
        </p>
      )}
      <div className="flex gap-2">
        <button className="btn btn-gold btn-sm" disabled={!ready} onClick={merge}>
          {ready ? `${from.name} takes the place of ${into.name}` : 'Pick both players'}
        </button>
        <button className="btn btn-sm" onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}

function MergedList({ state, act }) {
  const merged = state.merged ?? [];
  if (!merged.length) return null;
  return (
    <div className="space-y-1 rounded-lg border border-edge p-2">
      <p className="text-sm font-semibold">Merged accounts (inactive, only you see this)</p>
      {merged.map((m) => (
        <div key={m.id} className="flex items-center gap-2 text-sm">
          <span className="min-w-0 grow truncate text-muted">
            <b className="text-chalk">{m.name}</b> now plays as <b className="text-chalk">{state.players.find((p) => p.id === m.intoId)?.name ?? m.intoName}</b>
          </span>
          <button className="btn btn-sm" onClick={() => window.confirm(`Clear ${m.name} from this list? The phone keeps playing as ${m.intoName}.`) && act('player.forgetMerged', { id: m.id })}>Clear from list</button>
        </div>
      ))}
    </div>
  );
}

export default function PlayersPanel({ state, act }) {
  const [open, setOpen] = useState(null);
  return (
    <Fold id="players" title="Players">
      <MergePanel state={state} act={act} />
      {!state.players.length && <p className="text-sm text-muted">Nobody yet. Share the room code.</p>}
      {state.players.map((p) => (
        <div key={p.id} className="rounded-lg bg-raise">
          <button className="flex w-full items-center gap-2 p-2 text-left" aria-expanded={open === p.id} onClick={() => setOpen(open === p.id ? null : p.id)}>
            <span className={`size-2 shrink-0 rounded-full ${p.connected ? 'bg-go' : 'bg-gray-500'}`} />
            <Signature player={p} className="h-7 w-16 shrink-0" />
            <span className="grow truncate">
              {p.name}
              {state.buzz.lockedOut.includes(p.id) && <span className="ml-2 text-xs text-buzz">locked out</span>}
            </span>
            <span className="show-type text-xl text-money">{formatPoints(p.score)}</span>
            <span className="text-xs text-muted">{open === p.id ? 'Close' : 'Edit'}</span>
          </button>
          {open === p.id && <PlayerEditor player={p} state={state} act={act} />}
        </div>
      ))}
      <MergedList state={state} act={act} />
    </Fold>
  );
}
