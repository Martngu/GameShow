import { Field, Text, Check } from './Fields.jsx';
import ImageUpload from '../components/ImageUpload.jsx';

/** One wager question: contestants risk points, then (optionally) draw their answer. */
export default function WagerEditor({ round, update }) {
  const set = (key, value) => update((r) => (r[key] = value));
  return (
    <div className="panel grid gap-3 p-4 md:grid-cols-[1fr_18rem]">
      <div className="space-y-2">
        <Field label="Category shown while players wager" hint="Players see this before the question appears.">
          <Text maxLength={60} value={round.category ?? ''} onChange={(v) => set('category', v)} />
        </Field>
        <Field label="Question">
          <Text rows={3} maxLength={600} value={round.prompt ?? ''} onChange={(v) => set('prompt', v)} />
        </Field>
        <Field label="Answer (secret)">
          <Text maxLength={200} value={round.answer ?? ''} onChange={(v) => set('answer', v)} />
        </Field>
        <Field label="Host notes">
          <Text rows={2} maxLength={600} value={round.notes ?? ''} onChange={(v) => set('notes', v)} />
        </Field>
        <Check label="Contestants draw their answer on their phone" checked={round.drawing !== false} onChange={(v) => set('drawing', v)} />
        <p className="text-sm text-muted">
          A contestant can wager up to the size of their score (or their debt, if they are below zero). A correct answer adds the wager; a wrong one subtracts it.
        </p>
      </div>
      <ImageUpload value={round.image ?? ''} onChange={(v) => set('image', v)} />
    </div>
  );
}
