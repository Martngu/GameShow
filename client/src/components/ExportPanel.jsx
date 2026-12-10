import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';

/**
 * "Export as play-only game": builds a zip with the game and this one show, with start files and
 * instructions for Windows and Mac. Shown only to people who may export (the admin, and anyone
 * the admin added).
 */
export function ExportPanel({ show, onClose }) {
  const [name, setName] = useState(show.name);
  const [code, setCode] = useState('');
  const [state, setState] = useState({ phase: 'idle', message: '', download: '', size: 0 });
  const timer = useRef(0);
  useEffect(() => () => clearTimeout(timer.current), []);

  const poll = (job) => {
    timer.current = setTimeout(async () => {
      try {
        const status = await api.exportJob(job);
        if (status.status === 'done') setState({ phase: 'done', message: '', download: status.download, size: status.bytes ?? 0, file: status.name });
        else if (status.status === 'error') setState({ phase: 'error', message: status.message });
        else {
          setState((s) => ({ ...s, message: status.message }));
          poll(job);
        }
      } catch (error) {
        setState({ phase: 'error', message: error.message });
      }
    }, 1500);
  };
  const start = async () => {
    setState({ phase: 'working', message: 'Starting...' });
    try {
      const { job } = await api.startExport(show.id, name, code);
      poll(job);
    } catch (error) {
      setState({ phase: 'error', message: error.message });
    }
  };

  return (
    <section className="panel w-full space-y-3 p-4" aria-label={`Export ${show.name}`}>
      <h3 className="show-type text-xl">Export "{show.name}" as a play-only game</h3>
      <p className="text-sm text-muted">
        Makes one zip for friends. It holds the game and this show only (nobody can edit it), has Node built in so nothing needs installing, and comes with a
        "READ ME FIRST" with step-by-step start instructions for Windows and Mac.
      </p>
      {state.phase !== 'done' && (
        <div className="flex flex-wrap items-end gap-3">
          <label className="text-sm">
            <span className="block text-muted">Name of the game</span>
            <input className="field" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} disabled={state.phase === 'working'} />
          </label>
          <label className="text-sm">
            <span className="block text-muted">Access code (optional)</span>
            <input className="field" value={code} onChange={(e) => setCode(e.target.value)} maxLength={40} disabled={state.phase === 'working'} />
          </label>
          <button className="btn btn-gold" onClick={start} disabled={state.phase === 'working'}>
            {state.phase === 'working' ? 'Building...' : 'Build the zip'}
          </button>
        </div>
      )}
      {state.phase === 'working' && <p role="status" className="text-sm">{state.message} The first export can take a few minutes. Keep this page open.</p>}
      {state.phase === 'error' && <p role="alert" className="rounded-lg bg-buzz p-2 font-bold">{state.message}</p>}
      {state.phase === 'done' && (
        <div className="flex flex-wrap items-center gap-3">
          <a className="btn btn-gold" href={state.download} download>Download {state.file} ({(state.size / 1048576).toFixed(0)} MB)</a>
          <span className="text-sm text-muted">The link works for one hour.</span>
        </div>
      )}
      <button className="btn btn-sm" onClick={onClose}>Close</button>
    </section>
  );
}

/** Admin only: a small button that opens a pop-up listing who besides the admin may export. */
export function ExporterList({ names, onChange }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);
  const save = async (next) => {
    try {
      setError('');
      const saved = await api.setExporters(next);
      onChange(saved.exporters);
      setText('');
    } catch (problem) {
      setError(problem.message);
    }
  };
  return (
    <>
      <button className="btn btn-sm" onClick={() => setOpen(true)}>Who can export ({names.length})</button>
      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={() => setOpen(false)}>
          <section role="dialog" aria-modal="true" aria-label="Who can export" className="panel w-full max-w-md space-y-3 p-4" onClick={(e) => e.stopPropagation()}>
            <h2 className="show-type text-xl">Who can export</h2>
            <p className="text-sm text-muted">Admins can always export. Add another person (they need an account) to give them the Export button too.</p>
            <div className="flex max-h-48 flex-wrap items-center gap-2 overflow-y-auto">
              {names.map((n) => (
                <span key={n} className="flex items-center gap-1 rounded-full bg-black/40 px-3 py-1 text-sm">
                  {n}
                  <button aria-label={`Remove ${n}`} className="font-bold" onClick={() => save(names.filter((x) => x !== n))}>x</button>
                </span>
              ))}
              {!names.length && <span className="text-sm text-muted">Nobody else yet.</span>}
            </div>
            <form
              className="flex flex-wrap items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                if (text.trim()) save([...names, text.trim().toLowerCase()]);
              }}
            >
              <input className="field" placeholder="username" autoCapitalize="none" autoFocus value={text} onChange={(e) => setText(e.target.value)} maxLength={24} />
              <button className="btn btn-sm" type="submit">Add</button>
            </form>
            {error && <p role="alert" className="rounded-lg bg-buzz p-2 text-sm font-bold">{error}</p>}
            <button className="btn btn-sm" onClick={() => setOpen(false)}>Close</button>
          </section>
        </div>
      )}
    </>
  );
}
