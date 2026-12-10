import { useState } from 'react';
import { Field, Num, Check } from './Fields.jsx';
import PromptCard from './PromptCard.jsx';
import PromptPicker from './PromptPicker.jsx';
import { blankPrompt, move } from '../lib/templates.js';
import { api } from '../lib/api.js';
import { loadPresetPool, pickRandomPrompts } from '../lib/presetPool.js';

const MAX_PROMPTS = 15;

export default function FastMoneyEditor({ round, update, readOnly = false }) {
  const [picking, setPicking] = useState(false);
  const [note, setNote] = useState('');
  const withPool = async (fn) => {
    try {
      setNote('');
      fn(await loadPresetPool());
    } catch (error) {
      setNote(error.message);
    }
  };
  // Replace every prompt with random preset ones (same count, or 5 when the round is empty).
  const useAll = () => {
    const filled = round.prompts.some((p) => p.prompt.trim() || p.answers.some((a) => a.text.trim()));
    if (filled && !window.confirm('Replace every prompt in this round with random preset prompts? Your current prompts here are lost unless you saved them as a set.')) return;
    withPool((pool) => update((r) => { r.prompts = pickRandomPrompts(pool, Math.min(MAX_PROMPTS, Math.max(1, r.prompts.length || 5))); }));
  };
  const randomizeOne = (i) => withPool((pool) => update((r) => {
    const [fresh] = pickRandomPrompts(pool, 1, r.prompts.map((p) => p.prompt));
    Object.assign(r.prompts[i], { prompt: fresh.prompt, answers: fresh.answers }); // id and host notes stay
  }));
  // Saves one prompt into the person's own "My prompts" set. Same question already there:
  // OK overwrites it, Cancel keeps both (the new one is saved as an extra copy).
  const saveToLibrary = async (p) => {
    if (!p.prompt.trim() || !p.answers.some((a) => a.text.trim())) return setNote('Fill in the question and at least one answer first.');
    const mine = { prompt: p.prompt, notes: p.notes ?? '', answers: p.answers.filter((a) => a.text.trim()) };
    try {
      setNote('');
      const sets = await api.promptSets();
      const found = sets.find((x) => x.name === 'My prompts' && !x.error);
      if (!found) {
        await api.createPromptSet({ name: 'My prompts', prompts: [mine] });
        return setNote('Saved to a new list called "My prompts" (see My sets).');
      }
      const set = await api.promptSet(found.id);
      const at = set.prompts.findIndex((x) => x.prompt.trim().toLowerCase() === mine.prompt.trim().toLowerCase());
      if (at >= 0 && window.confirm('This question is already in "My prompts".\n\nOK = overwrite the saved one\nCancel = keep both (save as an extra copy)')) set.prompts[at] = { ...set.prompts[at], ...mine };
      else set.prompts.push(mine);
      await api.savePromptSet(set.id, set);
      return setNote(at >= 0 ? 'Saved to "My prompts".' : 'Added to "My prompts".');
    } catch (error) {
      return setNote(error.message);
    }
  };
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Clock per finalist (seconds)"><Num min="5" max="300" value={round.timerSec} onChange={(v) => update((r) => (r.timerSec = v))} /></Field>
        <Field label="How the target counts">
          <select className="field" value={round.scoring} onChange={(e) => update((r) => (r.scoring = e.target.value))}>
            <option value="versus">Each finalist separately (head to head)</option>
            <option value="team">Both finalists added together</option>
          </select>
        </Field>
      </div>
      <Check label="Let the second finalist score an answer the first already gave" checked={round.allowDuplicates} onChange={(v) => update((r) => (r.allowDuplicates = v))} />

      <div className="flex flex-wrap items-center gap-2">
        <button className={`btn ${picking ? 'btn-on' : ''}`} disabled={readOnly} onClick={() => setPicking((v) => !v)}>
          Pick or import prompts
        </button>
        <button className="btn btn-gold" disabled={readOnly} title="Fill this round with random prompts that each have 7 answers" onClick={useAll}>
          Use preset list (7 answers)
        </button>
        <span className="text-sm text-muted">Starter pack, your own sets, or pasted CSV, TSV and JSON. {round.prompts.length} of {MAX_PROMPTS} prompts used.</span>
      </div>
      {note && <p role="alert" className="font-bold text-buzz">{note}</p>}
      {picking && !readOnly && (
        <PromptPicker
          capacity={MAX_PROMPTS - round.prompts.length}
          onClose={() => setPicking(false)}
          onAdd={(prompts) => update((r) => void r.prompts.push(...prompts.slice(0, MAX_PROMPTS - r.prompts.length)))}
        />
      )}

      {round.prompts.map((p, i) => (
        <PromptCard
          key={p.id}
          prompt={p}
          index={i}
          count={round.prompts.length}
          onChange={(fn) => update((r) => fn(r.prompts[i]))}
          onMove={(by) => update((r) => move(r.prompts, i, by))}
          onDelete={() => update((r) => void r.prompts.splice(i, 1))}
          onRandomize={readOnly ? undefined : () => randomizeOne(i)}
          onSaveToLibrary={saveToLibrary}
        />
      ))}
      <button className="btn" disabled={round.prompts.length >= MAX_PROMPTS} onClick={() => update((r) => r.prompts.push(blankPrompt()))}>Add prompt</button>
    </div>
  );
}
