import { useCallback, useEffect, useRef, useState } from 'react';
import { io as socketIo } from 'socket.io-client';
import { storage } from './storage.js';
import { io as plainIo } from './wsio.js';

// The Cloudflare build (vite build --mode cloudflare) talks plain WebSockets to worker/mini-io.js.
// The Node build keeps socket.io. The flag is replaced at build time, so the unused client is dropped.
const CLOUDFLARE = typeof __CLOUDFLARE__ !== 'undefined' && __CLOUDFLARE__;

function connect(auth) {
  if (CLOUDFLARE) return plainIo({ auth, reconnectionDelayMax: 2000 });
  return socketIo({ auth, transports: ['websocket', 'polling'], tryAllTransports: true, reconnectionDelayMax: 2000 });
}

/**
 * Live connection for one view of one room.
 * auth: { code, hostKey } for the host, { code, screenKey } for the big screen, { code } for phones.
 * status: connecting | online | offline | no-room | closed
 * `closed` carries the reason when the host ended the game or it timed out.
 * `idleWarning` is { remainingMs, receivedAt } on the host's page when the room is about to close for
 * inactivity, otherwise null. `dismissIdleWarning` hides it after the host acts.
 */
export function useGame(role, { onFx, auth = {} } = {}) {
  const [state, setState] = useState(null);
  const [status, setStatus] = useState('connecting');
  const [closed, setClosed] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [idleWarning, setIdleWarning] = useState(null);
  const authKey = JSON.stringify(auth);
  // True while a returning phone is being matched to its player.
  const [resuming, setResuming] = useState(role === 'play' && Boolean(storage.get('token')));
  const socketRef = useRef(null);
  const fxRef = useRef(onFx);
  fxRef.current = onFx;

  useEffect(() => {
    if (!auth.code) return undefined;
    const socket = connect({ role, ...JSON.parse(authKey) });
    socketRef.current = socket;

    socket.on('state', (data) => setState({ ...data, receivedAt: performance.now() }));
    socket.on('fx', (cue) => fxRef.current?.(cue));
    socket.on('connect', () => {
      setStatus('online');
      const token = role === 'play' && storage.get('token');
      if (!token) return setResuming(false);
      socket.emit('player:resume', { token }, (reply) => {
        if (!reply.ok) storage.set('token', '');
        setResuming(false);
      });
    });
    socket.on('room:idle-warning', ({ remainingMs }) => setIdleWarning({ remainingMs, receivedAt: performance.now() }));
    socket.on('room:idle-clear', () => setIdleWarning(null));
    socket.on('room:closed', ({ reason }) => {
      setClosed(reason || 'This game has ended.');
      setStatus('closed');
      socket.disconnect();
    });
    socket.on('disconnect', () => setStatus((s) => (s === 'closed' ? s : 'offline')));
    socket.on('connect_error', (error) => {
      // The server refuses unknown rooms outright, so stop retrying.
      if (['room-not-found', 'host-key', 'screen-key'].includes(error.message)) {
        setStatus('no-room');
        socket.disconnect();
      } else setStatus('offline');
    });

    // Phones drop the connection while locked; reconnect as soon as they wake.
    const wake = () => {
      if (document.visibilityState === 'visible' && !socket.connected) socket.connect();
    };
    document.addEventListener('visibilitychange', wake);
    return () => {
      document.removeEventListener('visibilitychange', wake);
      socket.disconnect();
    };
  }, [role, authKey, attempt]);

  const send = useCallback(
    (event, payload = {}) =>
      new Promise((resolve) => {
        const socket = socketRef.current;
        // Never queue presses while offline: a late buzz would be unfair.
        if (!socket?.connected) return resolve({ ok: false, error: 'Not connected. Reconnecting.' });
        socket.timeout(5000).emit(event, payload, (error, reply) => {
          resolve(error ? { ok: false, error: 'The server did not answer.' } : reply);
        });
      }),
    [],
  );

  const retry = useCallback(() => {
    setStatus('connecting');
    setAttempt((n) => n + 1);
  }, []);

  const dismissIdleWarning = useCallback(() => setIdleWarning(null), []);

  return { state, status, closed, resuming, send, retry, idleWarning, dismissIdleWarning };
}
