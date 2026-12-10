import { useLayoutEffect, useRef } from 'react';

/** Picks the largest font size at which the text fits its box. */
export default function AutoFitText({ children, min = 10, max = 140, className = '' }) {
  const box = useRef(null);
  const text = useRef(null);

  useLayoutEffect(() => {
    const outer = box.current;
    const inner = text.current;
    const fit = () => {
      if (!outer.clientWidth || !outer.clientHeight) return;
      const fits = () =>
        inner.scrollHeight <= outer.clientHeight && inner.scrollWidth <= outer.clientWidth;
      inner.style.overflowWrap = 'normal'; // shrink before breaking a word
      let low = min;
      let high = max;
      while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        inner.style.fontSize = `${middle}px`;
        if (fits()) low = middle;
        else high = middle - 1;
      }
      inner.style.fontSize = `${low}px`;
      if (!fits()) inner.style.overflowWrap = 'anywhere';
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(outer);
    document.fonts?.ready.then(() => box.current && fit());
    return () => observer.disconnect();
  }, [children, min, max]);

  return (
    // Very long text can still be scrolled by touch, but never shows a scrollbar.
    <div ref={box} className={`flex h-full w-full min-h-0 min-w-0 overflow-y-auto overflow-x-hidden no-scrollbar ${className}`}>
      <div ref={text} className="m-auto w-full whitespace-pre-line text-center leading-[1.12]">
        {children}
      </div>
    </div>
  );
}
