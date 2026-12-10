import { useState } from 'react';
import { formatPoints } from '../lib/storage.js';
import { joinNames, resultsText, summaryLink } from '../lib/share.js';

/** Signature of the standings, so we can tell when saved scores are out of date. */
export const standingsKey = (standings) => JSON.stringify(standings.map((r) => [r.name, r.score, r.finale ?? 0]));

/**
 * Host controls once the game is finished: save the scores, make a share link, copy a results
 * message, go back to the game. Saving always adds a NEW saved game; earlier saves are never changed.
 */
export default function WinnerPanel({ state, saved, onSave, onBack, onEnd, notify }) {
  const [busy, setBusy] = useState(false);
  const winning = state.standings.filter((row) => state.winners.includes(row.id));
  const stale = saved && saved.key !== standingsKey(state.standings);
  const link = saved ? summaryLink(saved.record.shareToken, window.location.origin) : '';
  const message = resultsText({ showName: state.showName, standings: state.standings, link });

  const save = async () => {
    setBusy(true);
    const result = await onSave();
    setBusy(false);
    return result;
  };
  const copy = (text, done) => navigator.clipboard?.writeText(text).then(() => notify(done), () => notify('Copy failed. Select the text and copy it by hand.'));
  const share = async () => {
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Meowney Money results', text: message });
      } catch {
        /* closed without sharing */
      }
    } else copy(message, 'Results message copied.');
  };

  return (
    <section className="panel space-y-3 border-money p-4" aria-label="Game finished">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="show-type grow text-2xl">
          Game finished{winning.length ? <span className="text-money"> — {joinNames(winning.map((r) => r.name))} {winning.length > 1 ? 'tie' : 'won'}</span> : ' — no winner'}
        </h2>
        <button className="btn btn-sm" onClick={onBack}>Back to the game</button>
        <button className="btn btn-sm" onClick={onEnd}>End game</button>
      </div>
      <ol className="grid gap-1 sm:grid-cols-2">
        {state.standings.map((r) => (
          <li key={r.id} className="flex items-center gap-2 rounded-lg bg-black/30 px-3 py-1">
            <span className="show-type w-6 text-money">{r.rank}</span>
            <span className="grow truncate">{r.name}</span>
            <b className="show-type tabular-nums">{formatPoints(r.score)}</b>
            {r.finale > 0 && <span className="text-sm text-money" title="Fast Meowney Finale, counted separately">Finale +{formatPoints(r.finale)}</span>}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-gold" disabled={busy} onClick={save}>{saved ? 'Save again' : 'Save scores'}</button>
        <button
          className="btn btn-go"
          disabled={busy}
          onClick={async () => {
            // One tap: save if needed, then the link is shown below.
            if (!saved || stale) await save();
          }}
        >
          {saved && !stale ? 'Share link ready' : 'Create share link'}
        </button>
        <button className="btn" onClick={share}>Share results</button>
        <button className="btn" onClick={() => copy(message, 'Results message copied.')}>Copy results message</button>
      </div>
      {saved && (
        <div className="space-y-1">
          {stale && <p role="status" className="text-sm text-money">Scores changed since you saved. Press “Save again” to get a link with the new scores.</p>}
          <div className="flex flex-wrap items-center gap-2">
            <input readOnly className="field min-w-64 grow" aria-label="Share link" value={link} onFocus={(e) => e.target.select()} />
            <button className="btn btn-sm" onClick={() => copy(link, 'Share link copied.')}>Copy link</button>
            <a className="btn btn-sm" href={link} target="_blank" rel="noreferrer">Open summary</a>
          </div>
          <p className="text-sm text-muted">Anyone with this link can read the final scores and point history. It never shows who saved it.</p>
        </div>
      )}
    </section>
  );
}
