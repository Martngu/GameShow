import { useState } from 'react';
import { storage } from '../lib/storage.js';

/**
 * A panel the host can fold away to save vertical space. The choice is remembered in this browser
 * (`meowney.fold.<id>`), so a small screen stays tidy between rounds and reloads.
 */
export function useFold(id, defaultOpen = true) {
  const [open, setOpen] = useState(() => {
    const saved = storage.get(`fold.${id}`);
    return saved ? saved === 'open' : defaultOpen;
  });
  const toggle = () =>
    setOpen((value) => {
      storage.set(`fold.${id}`, value ? 'closed' : 'open');
      return !value;
    });
  return [open, toggle];
}

export default function Fold({ id, title, defaultOpen = true, className = '', children }) {
  const [open, toggle] = useFold(id, defaultOpen);
  return (
    <section className={`panel p-3 ${className}`}>
      <button
        type="button"
        className="flex w-full items-center justify-between gap-2 text-left"
        aria-expanded={open}
        onClick={toggle}
      >
        <h2 className="show-type text-xl">{title}</h2>
        <span className="rounded-full bg-raise px-2 text-sm text-muted" aria-hidden="true">{open ? 'Hide ▲' : 'Show ▼'}</span>
      </button>
      {open && <div className="space-y-2 pt-2">{children}</div>}
    </section>
  );
}
