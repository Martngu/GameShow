// Pure helpers for the picture reveal (no React), so they can be unit tested.
/**
 * How much of a revealing picture is visible, as a percentage.
 * The server sends the elapsed time at the moment of sending (`reveal.elapsedMs`)
 * and the browser counts on from there. While the tile's open animation plays the
 * server sends a NEGATIVE value (minus the time left until its clock starts), so the
 * browser waits out the animation instead of running up to 900 ms ahead of the server
 * and snapping back when a buzz freezes the picture. A frozen reveal (someone buzzed)
 * stays at the percentage the server reports, and a revealed answer always shows 100.
 */
export function revealPct(reveal, receivedAt, answerRevealed, now = performance.now()) {
  if (!reveal || reveal.mode === 'none') return 100;
  if (answerRevealed) return 100;
  if (reveal.frozen) return reveal.pct;
  const elapsed = Math.max(0, reveal.elapsedMs + Math.max(0, now - receivedAt));
  if (reveal.mode === 'fade') {
    const start = reveal.startPct ?? 0;
    return Math.min(100, start + (100 - start) * Math.min(1, elapsed / reveal.durationMs));
  }
  const steps = reveal.steps?.length ? reveal.steps : [100];
  const index = Math.min(steps.length - 1, Math.floor(elapsed / reveal.stepMs));
  return steps[index];
}
