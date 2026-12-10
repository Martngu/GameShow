import { useEffect, useState } from 'react';
import { Field, Text, Num, Check } from './Fields.jsx';
import ImageUpload from '../components/ImageUpload.jsx';
import AudioUpload from '../components/AudioUpload.jsx';
import { CARD_INFO, CARD_KEYS, cardOf } from '../lib/cards.js';
import { blankCategory, blankClue, blankReveal, move, swapClues } from '../lib/templates.js';

const isPng = (url) => /\.png$/i.test(url ?? '');
const vanishes = (clue) => clue.disappearOnBuzz !== false;

/** Comma separated percentages, e.g. "10, 25, 50, 100". Applied when the field loses focus. */
function StepsField({ value, onChange }) {
  const [draft, setDraft] = useState(value.join(', '));
  useEffect(() => setDraft(value.join(', ')), [value]);
  const commit = () => {
    const steps = [...new Set(draft.split(/[\s,;]+/).map(Number).filter((n) => Number.isFinite(n) && n >= 1 && n <= 100).map(Math.round))].sort((a, b) => a - b);
    if (steps.length) onChange(steps);
    else setDraft(value.join(', '));
  };
  return <input className="field" value={draft} aria-label="Reveal steps in percent" onChange={(e) => setDraft(e.target.value)} onBlur={commit} />;
}

/** Picture settings for a tile: show it whole, fade it from faint to solid, or reveal it in steps. */
function RevealControls({ clue, setClue }) {
  const cfg = clue.imageReveal ?? blankReveal();
  const set = (key, value) => setClue('imageReveal', { ...cfg, [key]: value });
  if (!clue.image) return <p className="text-xs text-muted">Add a picture to get reveal options (faint to solid, or a black silhouette).</p>;
  const silhouette = cfg.style === 'silhouette';
  return (
    <fieldset className="space-y-2 rounded-lg border border-edge p-2">
      <legend className="px-1 text-sm font-semibold">Picture reveal</legend>
      <select className="field" aria-label="Picture reveal mode" value={cfg.mode} onChange={(e) => set('mode', e.target.value)}>
        <option value="none">Show the whole picture</option>
        <option value="fade">Fade in over time</option>
        <option value="steps">Reveal in steps</option>
      </select>
      {cfg.mode !== 'none' && (
        <>
          <Field label="Look">
            <select className="field" aria-label="Picture reveal look" value={cfg.style ?? 'opacity'} onChange={(e) => set('style', e.target.value)}>
              <option value="opacity">Faint to solid (any picture)</option>
              <option value="silhouette">Black silhouette to colour (transparent .png)</option>
            </select>
          </Field>
          {silhouette && !isPng(clue.image) && <p className="text-xs text-buzz">The silhouette look needs a .png with a transparent background. This picture will be shown whole.</p>}
        </>
      )}
      {cfg.mode === 'fade' && (
        <>
          <Field label="Fully visible after (seconds)">
            <Num min="1" max="600" value={cfg.durationSec} onChange={(v) => set('durationSec', v)} />
          </Field>
          <Field label={silhouette ? 'Starts this bright (0 = pure black)' : 'Starts this visible, % (0 = invisible)'} hint="0 to 95">
            <Num min="0" max="95" value={cfg.startPct ?? 0} onChange={(v) => set('startPct', v)} />
          </Field>
        </>
      )}
      {cfg.mode === 'steps' && (
        <>
          <Field label="Seconds per step">
            <Num min="1" max="120" value={cfg.stepSec} onChange={(v) => set('stepSec', v)} />
          </Field>
          <Field label="Percent visible at each step" hint="Separate with commas. Example: 10, 25, 50, 100">
            <StepsField value={cfg.steps} onChange={(v) => set('steps', v)} />
          </Field>
        </>
      )}
      {cfg.mode !== 'none' && <p className="text-xs text-muted">The picture freezes when someone buzzes, and is shown in full with the answer.</p>}
    </fieldset>
  );
}

export default function BoardEditor({ round, update }) {
  const [selected, setSelected] = useState(null); // clue id
  const [picked, setPicked] = useState([]); // clue ids ticked for bulk changes
  const [drag, setDrag] = useState(null); // { c, row } of the tile being dragged
  const [over, setOver] = useState(null); // "c:row" of the tile under the pointer
  const columns = round.categories;
  let current = null;
  columns.forEach((category, c) => {
    const row = category.clues.findIndex((q) => q.id === selected);
    if (row >= 0) current = { c, row, category, clue: category.clues[row] };
  });
  const setClue = (key, value) => update((r) => (r.categories[current.c].clues[current.row][key] = value));
  // Drag a tile onto another tile (or onto a row's points box) to swap them: everything moves together.
  const dropOn = (c, row) => {
    const from = drag;
    setDrag(null);
    setOver(null);
    if (from) update((r) => swapClues(r, from, { c, row }));
  };
  // Keyboard / button fallback: swap the open tile with its neighbour.
  const nudge = (dc, dr) => {
    const to = { c: current.c + dc, row: current.row + dr };
    update((r) => swapClues(r, { c: current.c, row: current.row }, to));
  };
  const allIds = columns.flatMap((c) => c.clues.map((q) => q.id));
  const togglePick = (id) => setPicked((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]));
  const bulkVanish = (on) =>
    update((r) =>
      r.categories.forEach((c) =>
        c.clues.forEach((q) => {
          if (picked.includes(q.id)) q.disappearOnBuzz = on;
        }),
      ),
    );
  // Card type of a clue. `doubleScore` is kept in step so older readers still see the 2x card.
  const applyCard = (q, card) => {
    q.card = card;
    q.doubleScore = card === 'double';
  };
  const bulkCard = (card) =>
    update((r) =>
      r.categories.forEach((c) =>
        c.clues.forEach((q) => {
          if (picked.includes(q.id)) applyCard(q, card);
        }),
      ),
    );
  // Copies the open tile's picture settings to every ticked tile (handy for a whole "What is this?" column).
  const copyReveal = () =>
    update((r) =>
      r.categories.forEach((c) =>
        c.clues.forEach((q) => {
          if (picked.includes(q.id) && q.id !== current.clue.id) q.imageReveal = structuredClone(current.clue.imageReveal ?? blankReveal());
        }),
      ),
    );
  const hasContent = (clues) => clues.some((q) => q.question || q.answer || q.image || q.notes);

  const addRow = () =>
    update((r) => {
      const n = r.values.length;
      const step = n > 1 ? r.values[n - 1] - r.values[n - 2] : r.values[0] || 100;
      r.values.push(Math.max(0, r.values[n - 1] + step));
      r.categories.forEach((c) => c.clues.push(blankClue()));
    });
  const removeRow = () => {
    if (hasContent(columns.map((c) => c.clues.at(-1))) && !window.confirm('Delete the bottom row and its questions?')) return;
    update((r) => {
      r.values.pop();
      r.categories.forEach((c) => c.clues.pop());
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <button className="btn btn-sm" disabled={columns.length >= 8} onClick={() => update((r) => r.categories.push(blankCategory(r.values.length, r.categories.length + 1)))}>Add column</button>
        <button className="btn btn-sm" disabled={round.values.length >= 10} onClick={addRow}>Add row</button>
        <button className="btn btn-sm" disabled={round.values.length <= 1} onClick={removeRow}>Delete bottom row</button>
        <span className="self-center text-sm text-muted">Click a tile to write its question.</span>
      </div>

      <div className="panel flex flex-wrap items-end gap-3 p-3">
        <Field label="Board timer (seconds)" hint="How long a buzz still hides the question. 0 = no limit." className="w-56">
          <Num min="0" max="600" value={round.disappearDelaySec ?? 6} onChange={(v) => update((r) => (r.disappearDelaySec = v))} />
        </Field>
        <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Bulk tile changes">
          <span className="text-sm font-semibold">{picked.length} selected</span>
          <button className="btn btn-sm" onClick={() => setPicked(allIds)}>Select all</button>
          <button className="btn btn-sm" disabled={!picked.length} onClick={() => setPicked([])}>Clear selection</button>
          <button className="btn btn-sm btn-go" disabled={!picked.length} onClick={() => bulkVanish(true)}>Disappear on buzz: ON</button>
          <button className="btn btn-sm btn-red" disabled={!picked.length} onClick={() => bulkVanish(false)}>Disappear on buzz: OFF</button>
          {CARD_KEYS.map((key) => (
            <button key={key} className="btn btn-sm btn-gold" disabled={!picked.length} title={CARD_INFO[key].help} onClick={() => bulkCard(key)}>{CARD_INFO[key].name}: ON</button>
          ))}
          <button className="btn btn-sm" disabled={!picked.length} onClick={() => bulkCard('none')}>Card: OFF</button>
        </div>
      </div>

      <div className="overflow-x-auto">
        <div className="grid gap-2" style={{ gridTemplateColumns: `6rem repeat(${columns.length}, minmax(10rem, 1fr))` }}>
          <span className="self-center text-sm text-muted">Points</span>
          {columns.map((category, c) => (
            <div key={category.id} className="space-y-1">
              <Text value={category.title} aria-label={`Category ${c + 1} title`} maxLength={60} onChange={(v) => update((r) => (r.categories[c].title = v))} />
              <div className="flex justify-center gap-1">
                <button className="btn btn-sm" aria-label="Move column left" disabled={c === 0} onClick={() => update((r) => move(r.categories, c, -1))}>&lt;</button>
                <button className="btn btn-sm" aria-label="Move column right" disabled={c === columns.length - 1} onClick={() => update((r) => move(r.categories, c, 1))}>&gt;</button>
                <button
                  className="btn btn-sm"
                  onClick={() => {
                    if (hasContent(category.clues) && !window.confirm(`Delete the column "${category.title}"?`)) return;
                    update((r) => r.categories.splice(c, 1));
                  }}
                >
                  Delete
                </button>
              </div>
            </div>
          ))}
          {round.values.map((value, row) => [
            <div
              key={`v${row}`}
              onDragOver={(e) => drag && e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); if (drag) dropOn(drag.c, row); }}
              title="Drop a tile here to move it to this row (same column)"
            >
              <Num value={value} min="0" aria-label={`Row ${row + 1} points`} onChange={(v) => update((r) => (r.values[row] = v))} />
            </div>,
            ...columns.map((category, c) => {
              const clue = category.clues[row];
              const ready = (clue.question || clue.image || clue.audio) && clue.answer;
              const ticked = picked.includes(clue.id);
              return (
                <div
                  key={clue.id}
                  className={`relative ${over === `${c}:${row}` && drag ? 'rounded-lg ring-2 ring-money' : ''} ${drag && drag.c === c && drag.row === row ? 'opacity-50' : ''}`}
                  draggable
                  onDragStart={(e) => { setDrag({ c, row }); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', clue.id); }}
                  onDragEnd={() => { setDrag(null); setOver(null); }}
                  onDragOver={(e) => { if (drag) { e.preventDefault(); setOver(`${c}:${row}`); } }}
                  onDragLeave={() => setOver((o) => (o === `${c}:${row}` ? null : o))}
                  onDrop={(e) => { e.preventDefault(); dropOn(c, row); }}
                >
                  <button
                    onClick={() => setSelected(clue.id)}
                    className={`min-h-20 w-full rounded-lg border-2 p-2 pl-8 text-left text-sm ${selected === clue.id ? 'border-money bg-[#3b2a00]' : ready ? 'border-edge bg-raise' : 'border-dashed border-edge'}`}
                  >
                    <span className="line-clamp-2">{clue.question || (clue.audio ? 'Audio question' : clue.image ? 'Picture question' : <span className="text-muted">Empty</span>)}</span>
                    <span className="block truncate text-money">{clue.answer}</span>
                    {clue.audio && <span className="block text-xs text-money">🔊 Audio clip</span>}
                    {!vanishes(clue) && <span className="block text-xs text-muted">Stays visible on buzz</span>}
                    {cardOf(clue) !== 'none' && <span className="block text-xs font-bold text-money">{CARD_INFO[cardOf(clue)].short === '2x' ? '2x DOUBLE SCORE' : CARD_INFO[cardOf(clue)].name.toUpperCase()}</span>}
                    {clue.image && clue.imageReveal?.mode !== 'none' && clue.imageReveal && <span className="block text-xs text-muted">Picture reveals ({clue.imageReveal.style === 'silhouette' ? 'silhouette' : 'faint to solid'})</span>}
                  </button>
                  <input
                    type="checkbox"
                    className="absolute left-2 top-2 size-5 accent-money"
                    aria-label={`Select tile ${category.title} row ${row + 1}`}
                    checked={ticked}
                    onChange={() => togglePick(clue.id)}
                  />
                </div>
              );
            }),
          ])}
        </div>
      </div>

      {current && (
        <div className="panel sticky bottom-2 max-h-[60dvh] space-y-3 overflow-y-auto !border-money p-4 shadow-2xl">
          <div className="flex items-center justify-between">
            <h3 className="show-type text-xl">{current.category.title} for {round.values[current.row]}</h3>
            <button className="btn btn-sm btn-gold" onClick={() => setSelected(null)}>Close tile</button>
          </div>
          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Move this tile">
            <span className="mr-1 text-sm text-muted">Move tile (swaps with the one there):</span>
            <button className="btn btn-sm" disabled={current.row === 0} onClick={() => nudge(0, -1)}>Up</button>
            <button className="btn btn-sm" disabled={current.row >= round.values.length - 1} onClick={() => nudge(0, 1)}>Down</button>
            <button className="btn btn-sm" disabled={current.c === 0} onClick={() => nudge(-1, 0)}>Left</button>
            <button className="btn btn-sm" disabled={current.c >= columns.length - 1} onClick={() => nudge(1, 0)}>Right</button>
          </div>
          <div className="grid gap-3 md:grid-cols-[1fr_18rem]">
            <div className="space-y-2">
              <Field label="Question"><Text rows={3} maxLength={600} value={current.clue.question} onChange={(v) => setClue('question', v)} /></Field>
              <Field label="Answer (secret)"><Text maxLength={600} value={current.clue.answer} onChange={(v) => setClue('answer', v)} /></Field>
              <Field label="Host notes"><Text rows={2} maxLength={600} value={current.clue.notes} onChange={(v) => setClue('notes', v)} /></Field>
            </div>
            <div className="space-y-2">
              <ImageUpload value={current.clue.image} onChange={(v) => setClue('image', v)} />
              <RevealControls clue={current.clue} setClue={setClue} />
              <AudioUpload value={current.clue.audio ?? ''} onChange={(v) => setClue('audio', v)} />
            </div>
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-1">
            <Check label="Question disappears when someone buzzes" checked={vanishes(current.clue)} onChange={(v) => setClue('disappearOnBuzz', v)} />
            <label className="flex items-center gap-2 text-sm">
              <span>Card on this tile</span>
              <select
                className="field !min-h-9 !w-auto"
                value={cardOf(current.clue)}
                onChange={(e) => update((r) => applyCard(r.categories[current.c].clues[current.row], e.target.value))}
              >
                <option value="none">None (normal tile)</option>
                {CARD_KEYS.map((key) => (
                  <option key={key} value={key}>{CARD_INFO[key].name}{key === 'double' ? ` (worth ${(round.values[current.row] ?? 0) * 2})` : ''}</option>
                ))}
              </select>
              {cardOf(current.clue) !== 'none' && <span className="text-xs text-muted">{CARD_INFO[cardOf(current.clue)].help}</span>}
            </label>
            {current.clue.image && current.clue.imageReveal?.mode !== 'none' && (
              <button type="button" className="btn btn-sm" disabled={!picked.some((id) => id !== current.clue.id)} onClick={copyReveal} title="Tick other tiles in the grid first">
                Copy picture reveal to ticked tiles
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
