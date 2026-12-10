// Idle-room warning helpers (pure, so they can be unit tested).
// The server says "this room closes in N ms" and the page counts down from the moment the message
// arrived, so a wrong clock on the host's computer cannot make the countdown wrong.

/** Milliseconds left on a warning `{ remainingMs, receivedAt }`, never below zero. */
export function idleRemaining(warning, now) {
  if (!warning) return 0;
  return Math.max(0, Math.round(warning.remainingMs - (now - warning.receivedAt)));
}

/** 95000 -> "1:35". Rounds up, so the display never shows 0:00 before the room has closed. */
export function formatCountdown(ms) {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
