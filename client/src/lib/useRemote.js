import { useEffect, useRef, useState } from 'react';
import { remoteDecision } from './remoteLogic.js';

/** How long the "next" button must be held before the answer is revealed. */
export const REMOTE_HOLD_MS = 700;
// Some presenter remotes never send a key release. If the key goes quiet for this long, treat it as let go.
const QUIET_MS = 1000;

const NEXT = ['ArrowRight', 'PageDown'];
const BACK = ['ArrowLeft', 'PageUp'];
const typing = (el) => Boolean(el?.closest?.('input, textarea, select, [contenteditable="true"]'));

/**
 * Logitech-style two button remote on the host page (see remoteLogic.js).
 *  Someone buzzed: Right = correct, Left = wrong.
 *  Nobody buzzed: hold Right to reveal the answer; Left re-shows and reopens.
 *  After the answer is shown or awarded: Right = back to the board.
 * Key auto-repeat is ignored: only the first keydown acts, keyup cancels a hold.
 */
export function useRemote({ act, ctx, enabled = true }) {
  const [charge, setCharge] = useState(0); // 0..1 while holding
  const [seen, setSeen] = useState(false); // a remote key has been pressed on this page
  const [flash, setFlash] = useState(''); // short confirmation text
  const live = useRef({ act, ctx });
  live.current = { act, ctx };
  const lastAct = useRef(0);

  useEffect(() => {
    if (!enabled) return undefined;
    let key = null; // the key currently being held
    let startedAt = 0;
    let frame = 0;
    let quiet = 0;
    let fired = false;
    let flashTimer = 0;

    const say = (text) => {
      setFlash(text);
      clearTimeout(flashTimer);
      flashTimer = setTimeout(() => setFlash(''), 1600);
    };
    const stop = () => {
      cancelAnimationFrame(frame);
      clearTimeout(quiet);
      key = null;
      fired = false;
      setCharge(0);
    };
    const step = () => {
      if (!key) return;
      const progress = Math.min(1, (performance.now() - startedAt) / REMOTE_HOLD_MS);
      setCharge(progress);
      if (progress >= 1) {
        // Fire exactly once per hold; keep `key` set so auto-repeat cannot start another.
        fired = true;
        lastAct.current = performance.now();
        setCharge(0);
        live.current.act('answer.reveal');
        say('Answer revealed');
        return;
      }
      frame = requestAnimationFrame(step);
    };
    const run = async (d) => {
      lastAct.current = performance.now();
      for (const [type, payload] of d.steps) {
        // eslint-disable-next-line no-await-in-loop
        if (!(await live.current.act(type, payload))) return;
      }
      say(d.say);
    };
    const armQuiet = () => {
      clearTimeout(quiet);
      quiet = setTimeout(stop, QUIET_MS);
    };

    const onDown = (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      if (NEXT.includes(e.code) || NEXT.includes(e.key)) {
        e.preventDefault(); // no page scrolling
        setSeen(true);
        if (key) {
          if (e.repeat) armQuiet(); // auto-repeat: still the same hold
          return;
        }
        // Auto-repeat after a hold ended (or never started) must not begin a new one.
        if (e.repeat) return;
        if (performance.now() - lastAct.current < 700) return; // ignore a double tap right after an action
        const d = remoteDecision('next', live.current.ctx);
        if (d.kind === 'say') return say(d.say);
        if (d.kind === 'act') return run(d);
        key = e.code || e.key;
        startedAt = performance.now();
        fired = false;
        armQuiet();
        frame = requestAnimationFrame(step);
      } else if (BACK.includes(e.code) || BACK.includes(e.key)) {
        e.preventDefault();
        setSeen(true);
        if (e.repeat) return;
        stop();
        if (performance.now() - lastAct.current < 700) return;
        const d = remoteDecision('back', live.current.ctx);
        if (d.kind === 'say') return say(d.say);
        run(d);
      }
    };
    const onUp = (e) => {
      if (key && (e.code === key || e.key === key || NEXT.includes(e.code) || NEXT.includes(e.key))) {
        if (!fired) say('Hold cancelled');
        stop();
      }
    };

    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);
    window.addEventListener('blur', stop);
    document.addEventListener('visibilitychange', stop);
    return () => {
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
      window.removeEventListener('blur', stop);
      document.removeEventListener('visibilitychange', stop);
      stop();
      clearTimeout(flashTimer);
    };
  }, [enabled]);

  return { charge, seen, flash };
}
