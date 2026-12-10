import { useCallback, useEffect, useRef, useState } from 'react';
import { createMusicPlayer } from './music.js';
import { storage } from './storage.js';

/**
 * Plays the lobby loop while `active`, and fades it out smoothly when it turns false (a board starts).
 * Browsers often refuse audio before a tap: `blocked` is then true, show "Tap to enable music".
 * The first tap or key press anywhere also starts it, so the host rarely needs the button.
 */
export function useLobbyMusic(active) {
  const player = useRef(null);
  const [muted, setMuted] = useState(() => storage.get('musicMuted') === '1');
  const [blocked, setBlocked] = useState(false);
  const wanted = active && !muted;
  const wantedRef = useRef(wanted);
  wantedRef.current = wanted;

  useEffect(() => {
    player.current = createMusicPlayer();
    return () => player.current?.dispose();
  }, []);

  const start = useCallback(() => {
    if (!wantedRef.current) return; // not in the lobby, or muted: nothing to start
    player.current?.play().then((ok) => {
      if (wantedRef.current) setBlocked(!ok);
    });
  }, []);

  useEffect(() => {
    if (wanted) start();
    else {
      setBlocked(false);
      player.current?.fadeOut();
    }
  }, [wanted, start]);

  // While autoplay is blocked, the first real gesture starts the music.
  useEffect(() => {
    if (!blocked || !wanted) return undefined;
    const retry = () => start();
    window.addEventListener('pointerdown', retry, { once: true });
    window.addEventListener('keydown', retry, { once: true });
    return () => {
      window.removeEventListener('pointerdown', retry);
      window.removeEventListener('keydown', retry);
    };
  }, [blocked, wanted, start]);

  const toggleMute = useCallback(() => {
    setMuted((value) => {
      storage.set('musicMuted', value ? '' : '1');
      return !value;
    });
  }, []);

  return { blocked: blocked && wanted, muted, enable: start, toggleMute };
}
