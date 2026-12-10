import { useEffect, useState } from 'react';

export function Field({ label, hint, children, className = '' }) {
  return (
    <label className={`block space-y-1 ${className}`}>
      <span className="text-sm font-semibold">{label}</span>
      {children}
      {hint && <span className="block text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Text({ value, onChange, rows, ...props }) {
  const Tag = rows ? 'textarea' : 'input';
  return <Tag className="field" rows={rows} value={value} onChange={(e) => onChange(e.target.value)} {...props} />;
}

/** Number input that can be emptied while typing. */
export function Num({ value, onChange, className = '', ...props }) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => {
    setDraft((d) => (Number(d) === value && d !== '' ? d : String(value)));
  }, [value]);
  return (
    <input
      type="number"
      className={`field ${className}`}
      value={draft}
      onChange={(e) => {
        setDraft(e.target.value);
        if (e.target.value !== '') onChange(Number(e.target.value));
      }}
      onBlur={() => setDraft(String(value))}
      {...props}
    />
  );
}

export function Check({ label, checked, onChange }) {
  return (
    <label className="flex cursor-pointer items-center gap-2">
      <input type="checkbox" className="size-5 accent-money" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}
