import { useEffect, useRef, useState } from 'react';

/**
 * Fires only on purpose: hold for half a second, or double-click.
 * A single click or an accidental key press does nothing.
 */
export default function HoldButton({ onConfirm, children, className = '', ms = 500, disabled, title }) {
  const [holding, setHolding] = useState(false);
  const timer = useRef(null);
  const lastFired = useRef(0);

  const cancel = () => {
    clearTimeout(timer.current);
    setHolding(false);
  };
  const fire = () => {
    cancel();
    if (performance.now() - lastFired.current < 800) return;
    lastFired.current = performance.now();
    onConfirm();
  };
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <button
      type="button"
      className={`btn tap relative overflow-hidden ${className}`}
      disabled={disabled}
      title={title ?? 'Hold for half a second, or double-click'}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        cancel();
        setHolding(true);
        timer.current = setTimeout(fire, ms);
      }}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onDoubleClick={fire}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 origin-left bg-white/35"
        style={{
          transform: `scaleX(${holding ? 1 : 0})`,
          transition: holding ? `transform ${ms}ms linear` : 'none',
        }}
      />
      <span className="relative w-full">{children}</span>
    </button>
  );
}
