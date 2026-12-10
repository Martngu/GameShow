// Pure helper for audio tiles (no React), so it can be unit tested.
/**
 * Where the clip should be right now, in ms. The server sends the played time at the moment it
 * sent the state (`audio.positionMs`); while playing the browser counts on from `receivedAt`.
 * Pure, so it can be unit tested.
 */
export function audioPositionMs(audio, receivedAt, now = performance.now()) {
  if (!audio) return 0;
  const base = Math.max(0, audio.positionMs ?? 0);
  return audio.status === 'playing' ? base + Math.max(0, now - receivedAt) : base;
}
