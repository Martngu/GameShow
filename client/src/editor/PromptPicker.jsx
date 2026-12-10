import { useEffect, useMemo, useState } from 'react';
import { api } from '../lib/api.js';
import { newId } from '../lib/storage.js';
import { blankPrompt, move } from '../lib/templates.js';
import { EXAMPLE_CSV, parsePromptText, promptsToCsv, toEditorPrompts } from '../lib/importPrompts.js';
import { Field, Text } from './Fields.jsx';
import PromptCard from './PromptCard.jsx';

const FORMAT_NAMES = { json: 'JSON', tab: 'tab-separated (spreadsheet paste)', semicolon: 'semicolon-separated CSV', comma: 'comma-separated CSV' };
const LAYOUT_NAMES = { wide: 'question, then answer and points pairs', answers: 'question, then answers (points filled in)', long: 'one answer per row', json: 'JSON' };

function downloadText(name, type, body) {
  const url = URL.createObjectURL(new Blob([body], { type }));
  Object.assign(document.createElement('a'), { href: url, download: name }).click();
  URL.revokeObjectURL(url);
}

/** Prompts as a checklist. Each row opens to show its answers. */
function PromptList({ prompts, selected, onToggle }) {
  const [limit, setLimit] = useState(100);
  return (
    <ul className="max-h-[22rem] space-y-1 overflow-auto pr-1">
      {prompts.slice(0, limit).map((p) => (
        <li key={p.key} className="rounded-lg bg-black/30 px-3 py-2">
          <div className="flex items-start gap-2">
            {onToggle && (
              <input type="checkbox" className="mt-1 size-5 shrink-0 accent-money" aria-label={`Select: ${p.prompt}`} checked={selected.has(p.key)} onChange={() => onToggle(p.key)} />
            )}
            <details className="min-w-0 grow">
              <summary className="cursor-pointer">
                {p.prompt}
                {p.category && <span className="ml-2 rounded bg-white/10 px-1.5 text-xs text-muted">{p.category}</span>}
              </summary>
              <ol className="mt-1 space-y-0.5 pl-1 text-sm text-muted">
                {p.answers.map((a, i) => (
                  <li key={i} className="flex justify-between gap-3"><span className="truncate">{i + 1}. {a.text}</span><b className="tabular-nums">{a.points}</b></li>
                ))}
              </ol>
            </details>
          </div>
        </li>
      ))}
      {prompts.length > limit && (
        <li><button className="btn btn-sm w-full" onClick={() => setLimit((n) => n + 200)}>Show more ({prompts.length - limit} left)</button></li>
      )}
    </ul>
  );
}

/** "Add to round" and "Save as a custom set" for whatever is chosen. */
function ActionBar({ chosen, capacity, addLabel, onAdd, onSaveSet, origin = '' }) {
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const count = chosen.length;
  return (
    <div className="flex flex-wrap items-end gap-2">
      <button className="btn btn-gold" disabled={!count || capacity <= 0} onClick={() => onAdd(chosen)}>
        {addLabel} {count ? `(${count})` : ''}
      </button>
      {onSaveSet && <button className="btn" disabled={!count} onClick={() => setNaming((v) => !v)}>Save as my own set</button>}
      {onSaveSet && naming && (
        <>
          <Field label="Set name" className="min-w-48 grow"><Text maxLength={80} value={name} onChange={setName} placeholder="My cat night prompts" /></Field>
          <button
            className="btn btn-go"
            disabled={busy || !name.trim()}
            onClick={async () => {
              setBusy(true);
              if (await onSaveSet(name.trim(), chosen, origin)) {
                setNaming(false);
                setName('');
              }
              setBusy(false);
            }}
          >
            Save set
          </button>
        </>
      )}
      {capacity <= 0 && <span className="text-sm text-money">This round already has the most prompts it can hold.</span>}
    </div>
  );
}

function PackTab({ capacity, addLabel, onAdd, onSaveSet, source = 'starter' }) {
  const [pack, setPack] = useState(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  useEffect(() => {
    (source === 'preset' ? api.presetPack() : api.starterPack()).then(setPack).catch((e) => setError(e.message));
  }, [source]);
  const prompts = useMemo(() => (pack?.prompts ?? []).map((p) => ({ ...p, key: p.id })), [pack]);
  const categories = useMemo(() => [...new Set(prompts.map((p) => p.category).filter(Boolean))], [prompts]);
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    return prompts.filter((p) => (!category || p.category === category) && (!q || `${p.prompt} ${p.answers.map((a) => a.text).join(' ')}`.toLowerCase().includes(q)));
  }, [prompts, query, category]);
  const toggle = (key) => setSelected((s) => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n; });

  if (error) return <p role="alert" className="font-bold text-buzz">{error}</p>;
  if (!pack) return <p>Loading the list</p>;
  return (
    <div className="space-y-3">
      <p className="rounded-lg border border-money/50 bg-money/10 p-3 text-sm">
        <b className="mr-2 rounded bg-money px-2 py-0.5 text-black">{pack.pack.label ?? 'Preset list'}</b>
        {pack.pack.notice ?? `${prompts.length} prompts with 7 survey answers each. Search to read through all of them, tick the ones you like, and add them. The list itself is read-only; you always get copies.`}
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Search questions and answers" className="min-w-48 grow"><Text value={query} onChange={setQuery} placeholder="cat, money, snack" /></Field>
        <Field label="Topic">
          <select className="field" value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All topics</option>
            {categories.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </Field>
        <button className="btn btn-sm" onClick={() => setSelected(new Set([...selected, ...shown.map((p) => p.key)]))}>Select shown ({shown.length})</button>
        <button className="btn btn-sm" disabled={!selected.size} onClick={() => setSelected(new Set())}>Clear</button>
      </div>
      <p className="text-sm text-muted">{shown.length} of {prompts.length} questions. Tap a question to read its answers.</p>
      <PromptList key={`${query}|${category}`} prompts={shown} selected={selected} onToggle={toggle} />
      {!shown.length && <p className="text-muted">No prompts match that search.</p>}
      <ActionBar chosen={prompts.filter((p) => selected.has(p.key))} capacity={capacity} addLabel={addLabel} onAdd={onAdd} onSaveSet={onSaveSet} origin={pack.pack.id ?? 'preset'} />
    </div>
  );
}

/** Edits a saved custom set with the same prompt cards as a show's Fast Money round. */
function SetEditor({ set, onClose, onSaved }) {
  const [draft, setDraft] = useState(set);
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState('');
  const change = (mutate) => {
    setDraft((previous) => {
      const next = structuredClone(previous);
      mutate(next);
      return next;
    });
    setDirty(true);
  };
  const save = async () => {
    try {
      const saved = await api.savePromptSet(draft.id, draft);
      setDraft(saved);
      setDirty(false);
      setError('');
      onSaved(saved);
    } catch (problem) {
      setError(problem.message);
    }
  };
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Set name" className="min-w-48 grow"><Text maxLength={80} value={draft.name} onChange={(v) => change((d) => (d.name = v))} /></Field>
        <button className="btn btn-gold" disabled={!dirty} title="Overwrite this set with your changes" onClick={save}>Save (overwrite)</button>
        <button
          className="btn"
          title="Keep the original as it is and save your version as a new set"
          onClick={async () => {
            try {
              const copy = await api.createPromptSet({ name: `${draft.name} (copy)`.slice(0, 80), origin: draft.origin, prompts: draft.prompts });
              setError('');
              onSaved(copy);
              setDraft(copy);
              setDirty(false);
            } catch (problem) {
              setError(problem.message);
            }
          }}
        >
          Save as new copy
        </button>
        <button className="btn" onClick={() => (!dirty || window.confirm('Close without saving your changes to this set?')) && onClose()}>Close</button>
      </div>
      {error && <p role="alert" className="font-bold text-buzz">{error}</p>}
      {dirty && <p className="text-sm text-money">Unsaved changes to this set.</p>}
      <div className="max-h-[32rem] space-y-3 overflow-auto pr-1">
        {draft.prompts.map((p, i) => (
          <PromptCard
            key={p.id}
            prompt={p}
            index={i}
            count={draft.prompts.length}
            onChange={(fn) => change((d) => fn(d.prompts[i]))}
            onMove={(by) => change((d) => move(d.prompts, i, by))}
            onDelete={() => change((d) => void d.prompts.splice(i, 1))}
          />
        ))}
      </div>
      <button className="btn" disabled={draft.prompts.length >= 300} onClick={() => change((d) => void d.prompts.push(blankPrompt()))}>Add a prompt from scratch</button>
    </div>
  );
}

function SetsTab({ capacity, addLabel, onAdd, version, onChanged }) {
  const [sets, setSets] = useState(null);
  const [error, setError] = useState('');
  const [active, setActive] = useState(null); // { mode: 'use' | 'edit', set }
  const [selected, setSelected] = useState(() => new Set());
  const [newName, setNewName] = useState('');
  useEffect(() => {
    api.promptSets().then(setSets).catch((e) => setError(e.message));
  }, [version]);

  const attempt = async (job) => {
    try {
      setError('');
      return await job();
    } catch (problem) {
      setError(problem.message);
      return undefined;
    }
  };
  const open = (mode) => async (item) => {
    const set = await attempt(() => api.promptSet(item.id));
    if (set) {
      setSelected(new Set());
      setActive({ mode, set });
    }
  };

  if (active?.mode === 'edit') {
    return <SetEditor key={active.set.id} set={active.set} onClose={() => setActive(null)} onSaved={onChanged} />;
  }
  if (active?.mode === 'use') {
    const prompts = active.set.prompts.map((p) => ({ ...p, key: p.id }));
    return (
      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <h3 className="show-type grow text-xl">{active.set.name}</h3>
          <button className="btn btn-sm" onClick={() => setSelected(new Set(prompts.map((p) => p.key)))}>Select all</button>
          <button className="btn btn-sm" onClick={() => setActive(null)}>Back to my sets</button>
        </div>
        <PromptList prompts={prompts} selected={selected} onToggle={(key) => setSelected((s) => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n; })} />
        <ActionBar chosen={prompts.filter((p) => selected.has(p.key))} capacity={capacity} addLabel={addLabel} onAdd={onAdd} />
      </div>
    );
  }
  return (
    <div className="space-y-3">
      {error && <p role="alert" className="font-bold text-buzz">{error}</p>}
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Start a new set from scratch" className="min-w-48 grow"><Text maxLength={80} value={newName} onChange={setNewName} placeholder="Set name" /></Field>
        <button
          className="btn btn-go"
          disabled={!newName.trim()}
          onClick={async () => {
            const made = await attempt(() => api.createPromptSet({ name: newName.trim(), prompts: [blankPrompt()] }));
            if (made) {
              setNewName('');
              onChanged();
              setActive({ mode: 'edit', set: made });
            }
          }}
        >
          Create and edit
        </button>
      </div>
      {!sets && !error && <p>Loading your sets</p>}
      {sets && !sets.length && <p className="text-muted">You have no custom sets yet. Save prompts from the starter pack or from pasted rows, or start one from scratch above.</p>}
      <ul className="space-y-2">
        {sets?.map((s) => (
          <li key={s.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-black/30 px-3 py-2">
            <div className="min-w-40 grow">
              <b>{s.name}</b>
              <span className="ml-2 text-sm text-muted">{s.error ? 'Could not be read' : `${s.count} prompts`}{s.origin ? ' · started from the starter pack' : ''}</span>
            </div>
            {!s.error && (
              <>
                <button className="btn btn-sm btn-on" onClick={() => open('use')(s)}>Pick prompts</button>
                <button className="btn btn-sm" onClick={() => open('edit')(s)}>Edit</button>
                <button className="btn btn-sm" onClick={async () => { if (await attempt(() => api.duplicatePromptSet(s.id))) onChanged(); }}>Duplicate</button>
                <button className="btn btn-sm" onClick={async () => { const full = await attempt(() => api.promptSet(s.id)); if (full) downloadText(`${s.id}.csv`, 'text/csv', promptsToCsv(full.prompts)); }}>Export CSV</button>
              </>
            )}
            <button className="btn btn-sm" onClick={async () => { if (window.confirm(`Delete the set "${s.name}" forever? Shows that already use its prompts keep their copies.`) && await attempt(() => api.removePromptSet(s.id))) onChanged(); }}>Delete</button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function PasteTab({ capacity, addLabel, onAdd, onSaveSet }) {
  const [text, setText] = useState('');
  const result = useMemo(() => parsePromptText(text), [text]);
  const prompts = useMemo(() => result.prompts.map((p, i) => ({ ...p, key: i })), [result]);
  const [fileError, setFileError] = useState('');
  return (
    <div className="space-y-3">
      <Field label="Paste rows from a spreadsheet, or CSV, TSV or JSON text" hint="Starts with a question. Answers and points follow. Nothing is saved until you add or save it below.">
        <Text rows={8} value={text} onChange={setText} spellCheck={false} placeholder={EXAMPLE_CSV} />
      </Field>
      <div className="flex flex-wrap items-center gap-2">
        <label className="btn btn-sm cursor-pointer">
          Choose a file
          <input
            type="file"
            className="sr-only"
            accept=".csv,.tsv,.txt,.json,text/csv,text/tab-separated-values,text/plain,application/json"
            onChange={async (e) => {
              const file = e.target.files?.[0];
              e.target.value = '';
              if (!file) return;
              if (file.size > 2_000_000) return setFileError('That file is too large (2 MB at most).');
              setFileError('');
              setText(await file.text());
            }}
          />
        </label>
        <button className="btn btn-sm" onClick={() => setText(EXAMPLE_CSV)}>Paste an example</button>
        <button className="btn btn-sm" disabled={!text} onClick={() => setText('')}>Clear</button>
        {fileError && <span role="alert" className="text-sm font-bold text-buzz">{fileError}</span>}
      </div>
      <details className="text-sm text-muted">
        <summary className="cursor-pointer">Which layouts work?</summary>
        <ul className="mt-1 list-disc space-y-1 pl-5">
          <li>Question, Answer 1, Points 1, Answer 2, Points 2 ... (the header row is optional)</li>
          <li>Question, Answer 1, Answer 2 ... (points are filled in for you, highest first)</li>
          <li>Question, Answer, Points on one row per answer (leave the question blank to keep the same prompt)</li>
          <li>JSON: a list of prompts, <code>{'{ "prompts": [...] }'}</code>, or a whole show (its Fast Money rounds are read)</li>
          <li>Up to 12 answers per prompt, answers 80 characters, points 0 to 100.</li>
        </ul>
      </details>
      {text.trim() && (
        <p className="text-sm">
          {prompts.length
            ? <>Read as <b>{FORMAT_NAMES[result.format]}</b>{LAYOUT_NAMES[result.layout] && result.layout !== 'json' ? <>, {LAYOUT_NAMES[result.layout]}</> : null}: <b>{prompts.length}</b> {prompts.length === 1 ? 'prompt' : 'prompts'} found.</>
            : 'No prompts found yet.'}
        </p>
      )}
      {result.warnings.length > 0 && (
        <ul role="status" className="space-y-0.5 rounded-lg bg-money/15 p-2 text-sm text-money">
          {result.warnings.slice(0, 5).map((w, i) => <li key={i}>{w}</li>)}
          {result.warnings.length > 5 && <li>and {result.warnings.length - 5} more notes.</li>}
        </ul>
      )}
      {prompts.length > 0 && (
        <>
          <PromptList prompts={prompts} selected={new Set()} />
          <ActionBar chosen={prompts} capacity={capacity} addLabel={addLabel} onAdd={onAdd} onSaveSet={onSaveSet} origin="" />
        </>
      )}
    </div>
  );
}

const TABS = [['preset', 'All questions (7 answers)'], ['pack', 'Starter pack'], ['sets', 'My sets'], ['paste', 'Paste or import']];

/**
 * Picks, imports or writes Fast Money prompts and hands copies to `onAdd`.
 * Shared by a show's Fast Money round and the "new Fast Money round" button.
 * It never changes the starter pack: prompts are copied, and custom sets live in the person's own files.
 */
export default function PromptPicker({ capacity, onAdd, onClose, addLabel = 'Add to this round' }) {
  const [tab, setTab] = useState('preset');
  const [message, setMessage] = useState('');
  const [setsVersion, setSetsVersion] = useState(0);
  const [saved, setSaved] = useState(false);

  const add = (plain) => {
    const take = plain.slice(0, Math.max(0, capacity));
    if (!take.length) return setMessage('This round is full. A Fast Money round holds 15 prompts.');
    onAdd(toEditorPrompts(take, () => newId('f')));
    return setMessage(take.length < plain.length ? `Added ${take.length}. ${plain.length - take.length} did not fit (15 prompts per round).` : `Added ${take.length} ${take.length === 1 ? 'prompt' : 'prompts'}.`);
  };
  const saveSet = async (name, plain, origin) => {
    try {
      await api.createPromptSet({ name, origin, prompts: plain.map(({ prompt, notes, answers }) => ({ prompt, notes: notes ?? '', answers })) });
      setSetsVersion((v) => v + 1);
      setSaved(true);
      setMessage(`Saved "${name}" to My sets.`);
      return true;
    } catch (problem) {
      setMessage(problem.message);
      return false;
    }
  };
  const shared = { capacity, addLabel, onAdd: add, onSaveSet: saveSet };

  return (
    <section className="panel space-y-3 p-4" aria-label="Pick or import prompts">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="show-type grow text-2xl">Pick or import prompts</h3>
        <span className="text-sm text-muted">Room for {Math.max(0, capacity)} more in this round</span>
        <button className="btn btn-sm" onClick={onClose}>Close</button>
      </div>
      <div className="flex flex-wrap gap-2" role="tablist">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" aria-selected={tab === id} className={`btn btn-sm ${tab === id ? 'btn-on' : ''}`} onClick={() => setTab(id)}>
            {label}{id === 'sets' && saved ? ' •' : ''}
          </button>
        ))}
      </div>
      {message && <p role="status" className="rounded-lg bg-go/20 p-2 text-sm font-semibold">{message}</p>}
      {tab === 'preset' && <PackTab {...shared} source="preset" />}
      {tab === 'pack' && <PackTab {...shared} />}
      {tab === 'sets' && <SetsTab {...shared} version={setsVersion} onChanged={() => setSetsVersion((v) => v + 1)} />}
      {tab === 'paste' && <PasteTab {...shared} />}
    </section>
  );
}
