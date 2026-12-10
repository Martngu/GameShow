import { Field, Text, Num } from './Fields.jsx';

/**
 * One Fast Money prompt with its survey answers. Used inside a show's Fast Money round
 * and inside the custom prompt-set editor, so both edit prompts the same way.
 * `onChange(fn)` runs fn on a draft of this prompt; the parent applies it.
 */
export default function PromptCard({ prompt: p, index: i, count, onChange, onMove, onDelete, onRandomize, onSaveToLibrary }) {
  const sum = p.answers.reduce((s, a) => s + a.points, 0);
  return (
    <div className="panel space-y-3 p-4">
      <div className="flex items-center gap-2">
        <h3 className="show-type grow text-xl">Prompt {i + 1}</h3>
        {onRandomize && <button className="btn btn-sm btn-gold" title="Swap this prompt and its answers for a random one from the preset list" onClick={onRandomize}>Randomize</button>}
        {onSaveToLibrary && <button className="btn btn-sm" title="Keep this prompt in your own list so you can use it in any show" onClick={() => onSaveToLibrary(p)}>Save to my prompts</button>}
        <button className="btn btn-sm" disabled={i === 0} onClick={() => onMove(-1)}>Move up</button>
        <button className="btn btn-sm" disabled={i === count - 1} onClick={() => onMove(1)}>Move down</button>
        <button className="btn btn-sm" onClick={() => window.confirm('Delete this prompt?') && onDelete()}>Delete</button>
      </div>
      <Field label="Prompt"><Text maxLength={300} value={p.prompt} onChange={(v) => onChange((d) => (d.prompt = v))} /></Field>
      <Field label="Host notes"><Text maxLength={600} value={p.notes} onChange={(v) => onChange((d) => (d.notes = v))} /></Field>
      <div className="space-y-2">
        <p className="text-sm font-semibold">Survey answers ({sum} points in total)</p>
        {p.answers.map((a, j) => (
          <div key={j} className="flex gap-2">
            <Text maxLength={80} value={a.text} aria-label={`Answer ${j + 1}`} placeholder="Answer" onChange={(v) => onChange((d) => (d.answers[j].text = v))} />
            <Num className="!w-24" min="0" max="100" value={a.points} aria-label={`Points for answer ${j + 1}`} onChange={(v) => onChange((d) => (d.answers[j].points = v))} />
            <button className="btn btn-sm" onClick={() => onChange((d) => d.answers.splice(j, 1))}>Delete</button>
          </div>
        ))}
        <button className="btn btn-sm" disabled={p.answers.length >= 12} onClick={() => onChange((d) => d.answers.push({ text: '', points: 0 }))}>Add answer</button>
        {sum > 100 && <p className="text-sm text-money">Surveys are usually out of 100. This one adds up to more.</p>}
      </div>
    </div>
  );
}
