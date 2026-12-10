import { useState } from 'react';
import Fold from '../components/Fold.jsx';
import { signed, formatPoints } from '../lib/storage.js';

function Editor({ entry, worth, act, close }) {
  const [amount, setAmount] = useState('');
  const amend = async (mode) => {
    if (await act('ledger.amend', { entryId: entry.id, mode, amount })) close();
  };
  return (
    <div className="flex flex-wrap items-center gap-2 border-t border-edge p-2">
      <span className="text-sm">This entry now counts {signed(worth)}.</span>
      <button className="btn btn-sm btn-gold" onClick={() => amend('half')}>Award half ({signed(Math.round(entry.delta / 2))})</button>
      <button className="btn btn-sm" onClick={() => amend('void')}>Void</button>
      <button className="btn btn-sm" disabled={worth === entry.delta} onClick={() => amend('restore')}>Restore</button>
      <input className="field !min-h-8 !w-24" type="number" aria-label="Custom amount" placeholder="Amount" value={amount} onChange={(e) => setAmount(e.target.value)} />
      <button className="btn btn-sm" disabled={amount === ''} onClick={() => amend('deduct')}>Deduct this</button>
      <button className="btn btn-sm" disabled={amount === ''} onClick={() => amend('set')}>Make entry worth this</button>
    </div>
  );
}

export default function Ledger({ state, act }) {
  const [open, setOpen] = useState(null);
  const entries = [...state.ledger].reverse();
  const worth = (entry) =>
    entry.delta + state.ledger.filter((e) => e.refId === entry.id).reduce((sum, e) => sum + e.delta, 0);

  return (
    <Fold id="ledger" title="Point history">
      <p className="pb-2 text-sm text-muted">Newest first. Click an entry to halve, deduct or change it.</p>
      {!entries.length && <p className="text-sm">No points awarded yet.</p>}
      <ul className="max-h-[28rem] space-y-1 overflow-y-auto">
        {entries.map((e) => (
          <li key={e.id} className="rounded-lg bg-raise">
            <button
              className="grid w-full grid-cols-[4.5rem_minmax(0,8rem)_5rem_minmax(0,1fr)_5rem] items-center gap-2 p-2 text-left text-sm"
              aria-expanded={open === e.id}
              onClick={() => setOpen(open === e.id ? null : e.id)}
            >
              <span className="text-muted">{new Date(e.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
              <b className="truncate">{e.playerName}</b>
              <b className={`tabular-nums ${e.delta > 0 ? 'text-go' : e.delta < 0 ? 'text-buzz' : ''}`}>{signed(e.delta)}</b>
              <span className="break-words">{e.label}</span>
              <span className="text-right tabular-nums text-muted">{formatPoints(e.balance)}</span>
            </button>
            {open === e.id && (
              <Editor
                entry={state.ledger.find((x) => x.id === e.refId) ?? e}
                worth={worth(state.ledger.find((x) => x.id === e.refId) ?? e)}
                act={act}
                close={() => setOpen(null)}
              />
            )}
          </li>
        ))}
      </ul>
    </Fold>
  );
}
