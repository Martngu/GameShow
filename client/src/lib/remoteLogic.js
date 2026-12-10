/**
 * What the two-button remote does, as a pure function so it can be tested.
 * ctx: { hasQuestion, winnerId, hasItem, resolved, revealed, isBoard, isWager, riskPending, audioStatus }
 * audioStatus is the state of an audio tile's clip ('ready' | 'playing' | 'paused' | 'stopped'), or null for other tiles.
 * Wager & draw rounds: Right = next step, Left = previous reveal step (never a hold, never buzzers).
 * Returns { kind: 'act', steps: [[type, payload]...], say } | { kind: 'hold' } | { kind: 'say', say }
 */
export function remoteDecision(button, ctx) {
  const { hasQuestion, winnerId, hasItem, resolved, revealed, isBoard, isWager, riskPending, audioStatus } = ctx;
  // High Roller: nothing the remote does makes sense until the host has picked the player and locked the wager.
  if (riskPending && !isWager) return { kind: 'say', say: 'High Roller: pick the player and lock the wager first' };
  if (isWager) {
    return button === 'next'
      ? { kind: 'act', steps: [['wager.next']], say: 'Next step' }
      : { kind: 'act', steps: [['wager.back']], say: 'Back one step' };
  }
  if (button === 'next') {
    // Somebody buzzed in: Right = they got it.
    if (winnerId && hasItem && !resolved) {
      return { kind: 'act', steps: [['judge', { verdict: 'correct', playerId: winnerId }]], say: 'Correct' };
    }
    // Question is finished (awarded, or answer shown): Right = back to the board.
    if (isBoard && hasQuestion && (resolved || revealed)) {
      return { kind: 'act', steps: [['board.close', { markUsed: true }]], say: 'Back to the board' };
    }
    // Audio tile, nobody buzzed, clip not running: Right plays it (a buzz pauses it, then Right = correct).
    if (audioStatus && audioStatus !== 'playing' && !winnerId && hasQuestion && !revealed) {
      return { kind: 'act', steps: [['audio.play']], say: audioStatus === 'ready' ? 'Playing audio' : 'Audio resumed' };
    }
    // Nobody buzzed: hold Right to reveal.
    if (hasQuestion && !revealed) return { kind: 'hold' };
    return { kind: 'say', say: 'Nothing to do' };
  }
  // Left
  if (winnerId && hasItem && !resolved) {
    return {
      kind: 'act',
      steps: [['judge', { verdict: 'wrong', playerId: winnerId }], ['buzz.reopen']],
      say: 'Wrong, buzzers reopened',
    };
  }
  // Audio tile: Left plays the clip again from the start (nothing to rewind before it has played).
  if (audioStatus) {
    return audioStatus === 'ready'
      ? { kind: 'say', say: 'Press Right to play the audio' }
      : { kind: 'act', steps: [['audio.replay']], say: 'Audio replayed from the start' };
  }
  return { kind: 'act', steps: [['buzz.reopen']], say: 'Question re-shown, buzzers reopened' };
}
