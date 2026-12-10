import { useState } from 'react';
import { Field, Text, Num } from './Fields.jsx';
import ImageUpload from '../components/ImageUpload.jsx';
import Silhouette from '../components/Silhouette.jsx';
import { blankItem, move } from '../lib/templates.js';

function Item({ item, index, count, mode, update }) {
  const [preview, setPreview] = useState(0);
  const set = (key, value) => update((r) => (r.items[index][key] = value));
  return (
    <div className="panel space-y-3 p-4">
      <div className="flex items-center gap-2">
        <h3 className="show-type grow text-xl">Picture {index + 1}</h3>
        <button className="btn btn-sm" disabled={index === 0} onClick={() => update((r) => move(r.items, index, -1))}>Move up</button>
        <button className="btn btn-sm" disabled={index === count - 1} onClick={() => update((r) => move(r.items, index, 1))}>Move down</button>
        <button className="btn btn-sm" onClick={() => window.confirm('Delete this picture?') && update((r) => r.items.splice(index, 1))}>Delete</button>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <div className="space-y-2">
          <Field label="Prompt shown to everyone"><Text maxLength={200} value={item.prompt} onChange={(v) => set('prompt', v)} /></Field>
          <Field label="Answer (secret)"><Text maxLength={200} value={item.answer} onChange={(v) => set('answer', v)} /></Field>
          <Field label="Host notes"><Text rows={2} maxLength={600} value={item.notes} onChange={(v) => set('notes', v)} /></Field>
          <ImageUpload value={item.image} onChange={(v) => set('image', v)} />
        </div>
        {item.image && (
          <div className="space-y-2">
            <div className="h-64"><Silhouette image={item.image} mode={mode} progress={preview / 100} /></div>
            <Field label={`Preview the reveal: ${preview}%`}>
              <input type="range" className="w-full accent-money" min="0" max="100" value={preview} onChange={(e) => setPreview(Number(e.target.value))} />
            </Field>
          </div>
        )}
      </div>
    </div>
  );
}

export default function SilhouetteEditor({ round, update }) {
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Reveal lasts (seconds)"><Num min="3" max="600" value={round.durationSec} onChange={(v) => update((r) => (r.durationSec = v))} /></Field>
        <Field label="Points per picture"><Num min="0" value={round.points} onChange={(v) => update((r) => (r.points = v))} /></Field>
        <Field label="Reveal style" hint="Black silhouette needs a PNG or WebP with a transparent background. Fade works with any picture.">
          <select className="field" value={round.mode} onChange={(e) => update((r) => (r.mode = e.target.value))}>
            <option value="silhouette">Black silhouette lights up</option>
            <option value="opacity">Fade in from invisible</option>
          </select>
        </Field>
      </div>
      {round.items.map((item, i) => (
        <Item key={item.id} item={item} index={i} count={round.items.length} mode={round.mode} update={update} />
      ))}
      <button className="btn" disabled={round.items.length >= 50} onClick={() => update((r) => r.items.push(blankItem()))}>Add picture</button>
    </div>
  );
}
