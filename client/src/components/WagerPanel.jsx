import { useEffect, useRef, useState } from 'react';
import AutoFitText from './AutoFitText.jsx';
import SignaturePad from './SignaturePad.jsx';
import { formatPoints } from '../lib/storage.js';

/**
 * A contestant's side of the wager round. The wager is private: the server never
 * sends anyone else's amount until the host reveals it on the big screen.
 */
export default function WagerPanel({ state, send, onError }) {
  const { round, me } = state;
  const wager = me.wager ?? { phase: 'idle', max: 0, amount: null, drawn: false };
  const [amount, setAmount] = useState(wager.amount ?? 0);
  const [busy, setBusy] = useState(false);
  const max = Math.max(0, wager.max);

  // A new wagering phase starts from what the server holds for this player.
  useEffect(() => {
    if (wager.phase === 'wagering') setAmount((n) => Math.min(max, wager.amount ?? n));
  }, [wager.phase, wager.amount, max]);

  // Live feed of what is typed, so the host can lock it in for you when moving on.
  const sent = useRef(null);
  useEffect(() => {
    if (wager.phase !== 'wagering' || sent.current === amount) return undefined;
    const t = setTimeout(() => {
      sent.current = amount;
      send('player:wager-draft', { amount });
    }, 250);
    return () => clearTimeout(t);
  }, [amount, wager.phase, send]);

  const clamp = (n) => Math.max(0, Math.min(max, Math.round(Number(n) || 0)));
  const submit = async (event, payload) => {
    setBusy(true);
    const reply = await send(event, payload);
    setBusy(false);
    if (!reply.ok) onError(reply.error);
  };

  const lockDrawing = async (locked) => {
    setBusy(true);
    const reply = await send('player:drawing-lock', { locked });
    setBusy(false);
    if (!reply.ok) onError(reply.error);
  };

  // The action button stays stuck to the bottom of the screen, so a small phone never hides it.
  let action = null;
  let body;
  if (wager.phase === 'wagering') {
    body = (
      <div className="space-y-3">
        <p className="text-center text-muted">
          How many points will you risk? You have {formatPoints(max)} to wager. Only you can see this.
        </p>
        <input
          className="field show-type text-center text-5xl"
          inputMode="numeric"
          aria-label="Your wager"
          value={amount}
          disabled={max === 0}
          onChange={(e) => setAmount(clamp(e.target.value.replace(/\D/g, '')))}
        />
        <input type="range" className="w-full accent-money" min="0" max={max} step="1" value={amount} disabled={max === 0} aria-label="Wager slider" onChange={(e) => setAmount(clamp(e.target.value))} />
        <div className="grid grid-cols-3 gap-2">
          <button type="button" className="btn tap" onClick={() => setAmount(0)}>Zero</button>
          <button type="button" className="btn tap" onClick={() => setAmount(clamp(max / 2))}>Half</button>
          <button type="button" className="btn tap" onClick={() => setAmount(max)}>All in</button>
        </div>
        {wager.amount !== null && <p className="text-center font-bold text-go" role="status">Wager locked in: {formatPoints(wager.amount)}</p>}
      </div>
    );
    action = (
      <button type="button" className="btn btn-gold tap w-full !min-h-14 text-xl" disabled={busy} onClick={() => submit('player:wager', { amount: clamp(amount) })}>
        {wager.amount === null ? 'Lock in wager' : 'Change wager'}
      </button>
    );
  } else if (wager.phase === 'drawing') {
    body = (
      <div className="space-y-3">
        {round.prompt && <div className="h-28"><AutoFitText className="show-type" max={34} min={14}>{round.prompt}</AutoFitText></div>}
        <p className="text-center text-muted">
          {wager.locked ? 'Drawing locked in. The host decides when it is shown.' : 'Draw your answer. The host sees it as you draw. Tap Lock in when you are done.'}
        </p>
        {wager.amount !== null && <p className="text-center font-bold text-money">Your wager: {formatPoints(wager.amount)}</p>}
        <div className={wager.locked ? 'pointer-events-none opacity-50' : ''} aria-disabled={wager.locked}>
          <SignaturePad liveMs={400} onChange={(png) => send('player:drawing', { drawing: png })} />
        </div>
      </div>
    );
    action = wager.locked ? (
      <button type="button" className="btn tap w-full !min-h-14 text-xl" disabled={busy} onClick={() => lockDrawing(false)}>Change drawing</button>
    ) : (
      <button type="button" className="btn btn-gold tap w-full !min-h-14 text-xl" disabled={busy} onClick={() => lockDrawing(true)}>Lock in drawing</button>
    );
  } else if (wager.phase === 'judging') {
    body = (
      <div className="space-y-2 text-center">
        <p className="show-type text-3xl text-money">Drawings are locked</p>
        {wager.drawing ? (
          <img src={wager.drawing} alt="Your drawing" className="mx-auto max-h-[45dvh] w-full rounded-2xl bg-black/45 object-contain" />
        ) : (
          <p className="font-bold">No drawing from you was received.</p>
        )}
        {wager.amount !== null && <p>You wagered {formatPoints(wager.amount)}.</p>}
        <p className="text-muted">Eyes on the big screen.</p>
      </div>
    );
  } else {
    body = <p className="show-type m-auto text-center text-2xl text-muted">Wager round. Get ready.</p>;
  }

  return (
    <section className="panel space-y-3 p-3">
      <h2 className="show-type money-text text-center text-3xl">{round.category || round.title}</h2>
      {body}
      {action && <div className="sticky bottom-0 z-10 -mx-3 -mb-3 rounded-b-2xl bg-stage/95 px-3 py-2 backdrop-blur">{action}</div>}
    </section>
  );
}
