import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { ADDABLE_ROUNDS, addRound, blankRound, canMove, copyRound, move, ROUND_KINDS } from '../lib/templates.js';
import SiteNav from '../components/SiteNav.jsx';
import LoginGate from '../components/LoginGate.jsx';
import { Field, Text, Num, Check } from '../editor/Fields.jsx';
import BoardEditor from '../editor/BoardEditor.jsx';
import SilhouetteEditor from '../editor/SilhouetteEditor.jsx';
import FastMoneyEditor from '../editor/FastMoneyEditor.jsx';
import WagerEditor from '../editor/WagerEditor.jsx';
import PromptPicker from '../editor/PromptPicker.jsx';

const EDITORS = { board: BoardEditor, silhouette: SilhouetteEditor, fastmoney: FastMoneyEditor, wager: WagerEditor };

export default function TemplateEditor({ id }) {
  const { run, error, needsPin, submitPin, version } = useApi();
  const [show, setShow] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [status, setStatus] = useState('');
  const [index, setIndex] = useState(0);
  const [importing, setImporting] = useState(false);
  const readOnlyRef = useRef(false);
  readOnlyRef.current = Boolean(show?.readOnly);

  useEffect(() => {
    // A PIN prompt must not overwrite edits already on screen.
    if (!show) run(() => api.get(id)).then((t) => t && setShow(t));
  }, [id, run, version]);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  /** Applies a change to a copy of the show. */
  const change = useCallback((mutate) => {
    // Shows made by someone else are read-only: duplicate them to edit your own copy.
    if (readOnlyRef.current) return;
    setShow((previous) => {
      const next = structuredClone(previous);
      mutate(next);
      return next;
    });
    setDirty(true);
    setStatus('');
  }, []);

  const save = async () => {
    const sent = show;
    const saved = await run(() => api.save(id, sent));
    if (!saved) return false;
    // Keep anything typed while the request was in flight.
    setShow((latest) => {
      if (latest !== sent) return latest;
      setDirty(false);
      return saved;
    });
    setStatus('Saved');
    return true;
  };

  useEffect(() => {
    const key = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (show) save();
      }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  if (needsPin) return <LoginGate onDone={submitPin} notice="Your login ran out. Log in again." />;
  if (!show) {
    return (
      <main className="stage-lights flex min-h-dvh flex-col items-center justify-center gap-4">
        <p>{error || 'Opening the show'}</p>
        <a className="btn" href="/templates">Back to templates</a>
      </main>
    );
  }

  const at = Math.min(index, show.rounds.length - 1);
  const round = show.rounds[at];
  const Editor = round && EDITORS[round.type];
  const updateRound = (mutate) => change((t) => void mutate(t.rounds[at]));
  const setting = (key, value) => change((t) => void (t.settings[key] = value));
  const shift = (by) => {
    if (!canMove(show.rounds, at, by)) return;
    change((t) => move(t.rounds, at, by));
    setIndex(at + by);
  };

  return (
    <main className="stage-lights min-h-dvh p-3">
      <div className="mx-auto max-w-6xl space-y-3">
        <SiteNav current="templates" />
        <header className="panel sticky top-2 z-20 flex flex-wrap items-center gap-3 p-3">
          <a className="btn btn-sm" href="/templates">All templates</a>
          <input className="field show-type !w-auto grow text-xl" aria-label="Show name" maxLength={80} value={show.name} onChange={(e) => change((t) => void (t.name = e.target.value))} />
          <span role="status" className={`text-sm ${dirty ? 'text-money' : 'text-go'}`}>{dirty ? 'Unsaved changes' : status}</span>
          {!show.readOnly && (
            <label className="flex items-center gap-2 text-sm" title="Public: other hosts can see this board and duplicate it, but never edit your original. Private: only you can see it.">
              <input type="checkbox" checked={show.shareable !== false} onChange={(e) => change((t) => void (t.shareable = e.target.checked))} />
              Public board (others can only duplicate)
            </label>
          )}
          <button className="btn btn-gold" disabled={!dirty || show.readOnly} onClick={save}>Save show</button>
          <button
            className="btn"
            onClick={async () => {
              if (dirty && !(await save())) return;
              const copy = await run(() => api.duplicate(id));
              if (copy) window.location.href = `/templates/${copy.id}`;
            }}
          >
            Duplicate
          </button>
        </header>
        {show.readOnly && (
          <p role="status" className="rounded-lg bg-money p-3 font-bold text-black">
            This show belongs to someone else, so it is read-only. Press Duplicate to get your own copy to edit.
          </p>
        )}
        {error && <p role="alert" className="rounded-lg bg-buzz p-2 font-bold">{error}</p>}

        <details className="panel p-3">
          <summary className="cursor-pointer font-semibold">Game rules</summary>
          <div className="space-y-2 pt-3">
            <Check label="Wrong answers lose points" checked={show.settings.deductOnWrong} onChange={(v) => setting('deductOnWrong', v)} />
            <Check label="Open buzzers as soon as a board question opens" checked={show.settings.autoOpenBuzzers} onChange={(v) => setting('autoOpenBuzzers', v)} />
          </div>
        </details>

        <nav className="flex flex-wrap items-center gap-2" aria-label="Rounds">
          {show.rounds.map((r, i) => (
            <button key={r.id} className={`btn ${i === at ? 'btn-on' : ''}`} onClick={() => setIndex(i)}>{i + 1}. {r.title}</button>
          ))}
          <select
            className="field !w-auto"
            aria-label="Add a round"
            value=""
            disabled={show.rounds.length >= 20}
            onChange={(e) => {
              const type = e.target.value;
              const made = blankRound(type);
              const placed = addRound([...show.rounds], made); // where it lands (the finale stays last)
              change((t) => void t.rounds.splice(placed, 0, made));
              setIndex(placed);
            }}
          >
            <option value="" disabled>Add a round</option>
            {ADDABLE_ROUNDS.map((type) => <option key={type} value={type}>{ROUND_KINDS[type]}</option>)}
          </select>
          <button
            className={`btn ${importing ? 'btn-on' : ''}`}
            disabled={show.readOnly || show.rounds.length >= 20}
            title="Make a Fast money round from the starter pack, your own sets, or pasted rows"
            onClick={() => setImporting((v) => !v)}
          >
            Fast money from prompts
          </button>
        </nav>
        {importing && !show.readOnly && (
          <PromptPicker
            capacity={15}
            addLabel="Make a Fast money round with"
            onClose={() => setImporting(false)}
            onAdd={(prompts) => {
              const made = blankRound('fastmoney');
              made.prompts = prompts.slice(0, 15);
              const placed = addRound([...show.rounds], made);
              change((t) => void t.rounds.splice(placed, 0, made));
              setIndex(placed);
              setImporting(false);
            }}
          />
        )}

        {round ? (
          <section className="space-y-3">
            <div className="panel flex flex-wrap items-end gap-3 p-3">
              <Field label={`Round title (${ROUND_KINDS[round.type]})`} className="min-w-56 grow">
                <Text maxLength={60} value={round.title} onChange={(v) => updateRound((r) => (r.title = v))} />
              </Field>
              <button className="btn btn-sm" disabled={!canMove(show.rounds, at, -1)} onClick={() => shift(-1)}>Move earlier</button>
              <button className="btn btn-sm" disabled={!canMove(show.rounds, at, 1)} onClick={() => shift(1)}>Move later</button>
              {round.type === 'fastmoney' && <p className="w-full text-sm text-muted">The Fast Meowney Finale always plays last, and its points are counted separately from the regular scores.</p>}
              <button className="btn btn-sm" onClick={() => { change((t) => void t.rounds.splice(at + 1, 0, copyRound(round))); setIndex(at + 1); }}>Duplicate round</button>
              <button className="btn btn-sm" onClick={() => window.confirm(`Delete the round "${round.title}"?`) && change((t) => void t.rounds.splice(at, 1))}>Delete round</button>
              <div className="w-full">
                <Check label="Hide the question the moment someone buzzes" checked={round.hideOnBuzz} onChange={(v) => updateRound((r) => (r.hideOnBuzz = v))} />
              </div>
            </div>
            <Editor key={round.id} round={round} update={updateRound} readOnly={Boolean(show.readOnly)} />
          </section>
        ) : (
          <p className="panel p-5">This show has no rounds. Add one above.</p>
        )}
      </div>
    </main>
  );
}
