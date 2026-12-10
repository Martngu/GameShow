// Lobby music: one looping track with smooth fades. No React or DOM at import time, so it can be unit tested.
// The audio element and the timer are injected; the browser defaults are used when nothing is passed.

export const LOBBY_TRACK = '/audio/lobby-loop.wav';
export const MUSIC_VOLUME = 0.45;
export const FADE_IN_MS = 1200;
export const FADE_OUT_MS = 1800;

/** Volume `elapsed` ms into a fade from `from` to `to`, with soft start and end. */
export function fadeVolume(from, to, elapsed, duration) {
  if (!(duration > 0) || elapsed >= duration) return to;
  if (elapsed <= 0) return from;
  const t = elapsed / duration;
  return from + (to - from) * (t * t * (3 - 2 * t));
}

const clamp01 = (v) => Math.max(0, Math.min(1, v));

/**
 * play()    starts (or resumes) the loop and fades it in. Resolves true when audio is running,
 *           false when the browser blocked autoplay (show a "Tap to enable music" button).
 * fadeOut() lowers the volume smoothly, then pauses and rewinds. Resolves when finished.
 * A newer call always cancels an older fade, so quick lobby/board switches never fight.
 */
export function createMusicPlayer({
  src = LOBBY_TRACK,
  volume = MUSIC_VOLUME,
  createAudio = (url) => new Audio(url),
  now = () => performance.now(),
  every = (fn, ms) => {
    const id = setInterval(fn, ms);
    return () => clearInterval(id);
  },
  stepMs = 40,
} = {}) {
  let audio = null;
  let stopTimer = null;
  let wanted = false; // what the latest call asked for
  let intent = 0; // bumped by every play()/fadeOut(), so stale async work can tell it was replaced

  const element = () => {
    if (!audio) {
      audio = createAudio(src);
      audio.loop = true;
      audio.preload = 'auto';
      audio.volume = 0;
    }
    return audio;
  };

  let settle = null; // resolves the ramp in progress
  const cancelRamp = () => {
    stopTimer?.();
    stopTimer = null;
    settle?.(); // a replaced fade must not leave its caller waiting forever
    settle = null;
  };

  /** Moves the volume to `target` over `ms`; resolves when it gets there or is replaced. */
  function ramp(target, ms) {
    cancelRamp();
    const el = element();
    const from = el.volume;
    const began = now();
    return new Promise((resolve) => {
      const finish = () => cancelRamp();
      if (!(ms > 0) || from === target) {
        el.volume = clamp01(target);
        return resolve();
      }
      settle = resolve;
      stopTimer = every(() => {
        const elapsed = now() - began;
        el.volume = clamp01(fadeVolume(from, target, elapsed, ms));
        if (elapsed >= ms) finish();
      }, stepMs);
    });
  }

  return {
    async play({ fadeMs = FADE_IN_MS } = {}) {
      const mine = ++intent;
      wanted = true;
      const el = element();
      try {
        await el.play();
      } catch {
        return false; // autoplay blocked, or no audio support
      }
      if (!wanted) {
        // fadeOut() was called while the browser was still starting playback
        el.pause();
        return true;
      }
      if (mine !== intent) return true; // replaced by a newer play(); that call fades in
      await ramp(volume, fadeMs);
      return true;
    },
    async fadeOut({ fadeMs = FADE_OUT_MS } = {}) {
      const mine = ++intent;
      wanted = false;
      if (!audio || audio.paused) return;
      await ramp(0, fadeMs);
      if (mine !== intent) return; // music was asked for again during the fade
      audio.pause();
      audio.currentTime = 0;
    },
    get playing() {
      return Boolean(audio) && !audio.paused;
    },
    dispose() {
      intent += 1;
      cancelRamp();
      if (audio) {
        audio.pause();
        audio.removeAttribute?.('src');
      }
      audio = null;
    },
  };
}
