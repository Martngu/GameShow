import { useState } from 'react';
import { api } from '../lib/api.js';

export default function ImageUpload({ value, onChange, label = 'Picture' }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pick = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      onChange((await api.upload(file)).url);
    } catch (problem) {
      setError(problem.message);
    }
    setBusy(false);
  };
  return (
    <div className="space-y-1">
      {value && <img src={value} alt="" className="h-32 w-full rounded-lg bg-black/40 object-contain" />}
      <div className="flex flex-wrap items-center gap-2">
        <label className="btn btn-sm">
          {busy ? 'Uploading' : value ? `Replace ${label.toLowerCase()}` : `Upload ${label.toLowerCase()}`}
          <input type="file" className="sr-only" accept="image/png,image/jpeg,image/gif,image/webp" disabled={busy} onChange={pick} />
        </label>
        {value && <button type="button" className="btn btn-sm" onClick={() => onChange('')}>Remove picture</button>}
      </div>
      {error && <p className="text-sm text-buzz">{error}</p>}
    </div>
  );
}
