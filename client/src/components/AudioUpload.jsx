import { useState } from 'react';
import { api } from '../lib/api.js';

/** Upload (or replace / remove) the audio clip of a tile, with a private player to check it. */
export default function AudioUpload({ value, onChange }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pick = async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    setError('');
    try {
      onChange((await api.uploadAudio(file)).url);
    } catch (problem) {
      setError(problem.message);
    }
    setBusy(false);
  };
  return (
    <div className="space-y-1">
      {value && <audio src={value} controls preload="metadata" className="w-full" aria-label="Audio clip preview" />}
      <div className="flex flex-wrap items-center gap-2">
        <label className="btn btn-sm">
          {busy ? 'Uploading' : value ? 'Replace audio' : 'Upload audio'}
          <input type="file" className="sr-only" accept="audio/*,.mp3,.wav,.ogg,.m4a,.flac,.webm" disabled={busy} onChange={pick} />
        </label>
        {value && <button type="button" className="btn btn-sm" onClick={() => onChange('')}>Remove audio</button>}
      </div>
      <p className="text-xs text-muted">Plays on the big screen when you press Right (or Play). MP3, WAV, OGG, M4A, FLAC or WebM, up to 15 MB.</p>
      {error && <p className="text-sm text-buzz">{error}</p>}
    </div>
  );
}
