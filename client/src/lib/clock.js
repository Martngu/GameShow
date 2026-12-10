import { useEffect, useRef, useState } from 'react';
import { revealPct } from './reveal.js';

/** Re-renders every frame while `running`. */
function useFrame(running) {
  const [, setFrame] = useState(0);
  useEffect(() => {
    if (!running) return undefined;
    let handle = requestAnimationFrame(function step() {
      setFrame((n) => n + 1);
      handle = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(handle);
  }, [running]);
}

// The server sends "time left" or "time elapsed" at the moment of sending, and
// the browser counts on from there. Device clocks never need to agree.
export function useRemaining(timer, receivedAt) {
  useFrame(timer?.running);
  if (!timer) return 0;
  if (!timer.running) return timer.remainingMs;
  return Math.max(0, timer.remainingMs - (performance.now() - receivedAt));
}

export function useRevealProgress(round, receivedAt) {
  const running = round?.status === 'running';
  useFrame(running);
  if (!round) return 0;
  if (round.status === 'revealed') return 1;
  if (round.status === 'idle') return 0;
  const extra = running ? performance.now() - receivedAt : 0;
  return Math.min(1, (round.elapsedMs + extra) / round.durationMs);
}

/** True while a double-score tile's banner is still showing (question.introMs, counted from receipt). */
export function useDoubleIntro(question, receivedAt) {
  const ms = question?.introMs ?? 0;
  const [over, setOver] = useState(ms <= 0);
  useEffect(() => {
    if (ms <= 0) return undefined;
    const left = ms - (performance.now() - receivedAt);
    if (left <= 0) { setOver(true); return undefined; }
    setOver(false);
    const t = setTimeout(() => setOver(true), left);
    return () => clearTimeout(t);
  }, [ms, receivedAt, question?.clueId]);
  return ms > 0 && !over;
}

/** Rolls a number towards its new value. */
export function useCountUp(value, ms = 700) {
  const [shown, setShown] = useState(value);
  const current = useRef(value);
  useEffect(() => {
    const from = current.current;
    const start = performance.now();
    let handle = requestAnimationFrame(function step(at) {
      const t = Math.min(1, Math.max(0, (at - start) / ms));
      current.current = Math.round(from + (value - from) * (1 - (1 - t) ** 3));
      setShown(current.current);
      if (t < 1) handle = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(handle);
  }, [value, ms]);
  return shown;
}

export function useRevealPct(reveal, receivedAt, answerRevealed) {
  const pct = revealPct(reveal, receivedAt, answerRevealed);
  // Stop redrawing every frame once the picture is complete or frozen.
  useFrame(Boolean(reveal) && reveal.mode !== 'none' && !reveal.frozen && !answerRevealed && pct < 100);
  return pct;
}
