import { useCallback, useEffect, useRef, useState } from 'react';
import { audioPositionMs } from './audioPosition.js';

/** Seeking is only worth it (and audible) when the clip has drifted this far from the server's clock. */
export const AUDIO_DRIFT_S = 0.7;

/**
 * Plays an audio tile's clip on the big screen, following the server: playing, paused by a buzz, stopped.
 * Returns { blocked, enable }: `blocked` is true when the browser refused to start the sound (nobody has tapped
 * the page yet); show a "Tap to hear it" button that calls `enable`.
 */
export function useTileAudio(audio, receivedAt, clueId) {
  const el = useRef(null);
  const [blocked, setBlocked] = useState(false);
  const src = audio?.src ?? null;

  useEffect(() => {
    if (!src) return undefined;
    const a = new Audio(src);
    a.preload = 'auto';
    el.current = a;
    return () => {
      a.pause();
      a.removeAttribute('src');
      a.load?.();
      el.current = null;
      setBlocked(false);
    };
  }, [src, clueId]);

  useEffect(() => {
    const a = el.current;
    if (!a || !audio) return;
    const want = audioPositionMs(audio, receivedAt) / 1000;
    if (audio.status !== 'playing') {
      a.pause();
      try {
        a.currentTime = audio.status === 'ready' ? 0 : want;
      } catch { /* metadata not loaded yet: the browser starts from the beginning, which is fine for "ready" */ }
      return;
    }
    // The clip already ran to its end: do not let a later state update start it over again.
    if (Number.isFinite(a.duration) && want >= a.duration) {
      a.pause();
      return;
    }
    if (Math.abs(a.currentTime - want) > AUDIO_DRIFT_S) {
      try {
        a.currentTime = want;
      } catch { /* see above */ }
    }
    if (a.paused) a.play().then(() => setBlocked(false)).catch(() => setBlocked(true));
  }, [audio?.status, audio?.positionMs, receivedAt, src, clueId]);

  const enable = useCallback(() => {
    el.current?.play().then(() => setBlocked(false)).catch(() => {});
  }, []);
  return { blocked, enable };
}
