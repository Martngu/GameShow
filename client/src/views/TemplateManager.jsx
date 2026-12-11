import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../lib/api.js';
import { useApi } from '../lib/useApi.js';
import { blankRound, ROUND_KINDS } from '../lib/templates.js';
import LoginGate from '../components/LoginGate.jsx';
import SiteNav from '../components/SiteNav.jsx';
import { ExportPanel, ExporterList } from '../components/ExportPanel.jsx';

export default function TemplateManager() {
  const { run, error, needsPin, submitPin, version } = useApi();
  const [shows, setShows] = useState(null);
  const [message, setMessage] = useState('');
  const [access, setAccess] = useState({ canExport: false, admin: false, exporters: [] });
  const [exporting, setExporting] = useState('');
  const fileInput = useRef(null);
  const refresh = useCallback(async () => {
    const list = await run(api.list);
    if (list) setShows(list);
  }, [run]);
  useEffect(() => {
    refresh();
    api.exportAccess().then((a) => setAccess({ exporters: [], ...a })).catch(() => {});
  }, [refresh, version]);

  if (needsPin) return <LoginGate onDone={submitPin} notice="Your login ran out. Log in again." />;

  const create = async () => {
    const made = await run(() => api.create({ name: 'New show', rounds: [blankRound('board')] }));
    if (made) window.location.href = `/templates/${made.id}`;
  };
  const duplicate = async (id) => {
    if (await run(() => api.duplicate(id))) refresh();
  };
  const togglePublic = async (show, shareable) => {
    const full = await run(() => api.get(show.id));
    if (!full) return;
    if (await run(() => api.save(show.id, { ...full, shareable }))) refresh();
  };
  const remove = async (show) => {
    if (!window.confirm(`Delete "${show.name}"? This cannot be undone.`)) return;
    await run(() => api.remove(show.id));
    refresh();
  };
  // Saves a show as a .json file (a backup you can import again later).
  const download = async (show) => {
    const full = await run(() => api.get(show.id));
    if (!full) return;
    const { readOnly, ...data } = full;
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `${show.id}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };
  // Reads a show .json file and saves it as a new show of yours.
  const importFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    let data;
    try {
      data = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
    } catch {
      setMessage('');
      window.alert('That file is not a show file (it could not be read as JSON).');
      return;
    }
    if (!data || typeof data !== 'object' || !Array.isArray(data.rounds)) {
      window.alert('That file is not a show file (no rounds found).');
      return;
    }
    const { id, ownerId, updatedAt, readOnly, ...rest } = data;
    const made = await run(() => api.create(rest));
    if (made) {
      setMessage(`Imported "${made.name}".`);
      refresh();
    }
  };
  const load = async (show) => {
    if (!window.confirm(`Put "${show.name}" on stage? Scores, history and used tiles are cleared.`)) return;
    if (await run(() => api.load(show.id, true))) setMessage(`"${show.name}" is on stage.`);
  };

  return (
    <main className="stage-lights min-h-dvh p-4">
      <div className="mx-auto max-w-4xl space-y-4">
        <SiteNav current="templates" />
        <header className="flex flex-wrap items-center gap-3">
          <h1 className="show-type money-text grow text-4xl">My shows</h1>
          <a className="btn" href="/host">Host a game</a>
          {access.admin && <ExporterList names={access.exporters} onChange={(exporters) => setAccess((a) => ({ ...a, exporters }))} />}
          <input ref={fileInput} type="file" accept=".json,application/json" className="hidden" onChange={importFile} />
          <button className="btn" onClick={() => fileInput.current?.click()}>Import show file</button>
          <button className="btn btn-gold" onClick={create}>Create new show</button>
        </header>
        {error && <p role="alert" className="rounded-lg bg-buzz p-2 font-bold">{error}</p>}
        {message && <p role="status" className="rounded-lg bg-go p-2 font-bold text-black">{message}</p>}
        {shows && !shows.length && <p className="panel p-5">No shows yet. Create your first one.</p>}
        {shows?.map((show) => (
          <article key={show.id} className="panel flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-48 grow">
              <h2 className="show-type text-2xl">{show.name}</h2>
              <p className="text-sm text-muted">
                {show.error ?? (show.rounds.map((r) => `${r.title} (${ROUND_KINDS[r.type]})`).join(', ') || 'No rounds yet')}
              </p>
            </div>
            {!show.error && (
              <>
                {show.canEdit && (
                  <label className="flex items-center gap-2 text-sm" title="Public: other hosts can see this board and duplicate it, but never edit your original. Private: only you can see it.">
                    <input type="checkbox" checked={show.shareable !== false} onChange={(e) => togglePublic(show, e.target.checked)} />
                    Public board
                  </label>
                )}
                {show.canEdit ? (
                  <a className="btn btn-sm btn-on" href={`/templates/${show.id}`}>Edit</a>
                ) : (
                  <span className="rounded-full bg-black/40 px-3 py-1 text-sm text-muted">Public board: duplicate it to edit your own copy</span>
                )}
                <button className="btn btn-sm" onClick={() => duplicate(show.id)}>Duplicate</button>
                <button className="btn btn-sm" onClick={() => load(show)}>Put on stage</button>
                <button className="btn btn-sm" onClick={() => download(show)}>Download</button>
                {access.canExport && <button className="btn btn-sm" onClick={() => setExporting(exporting === show.id ? '' : show.id)}>Export</button>}
              </>
            )}
            {exporting === show.id && access.canExport && <ExportPanel show={show} onClose={() => setExporting('')} />}
            {show.canEdit && <button className="btn btn-sm" onClick={() => remove(show)}>Delete</button>}
          </article>
        ))}
      </div>
    </main>
  );
}
