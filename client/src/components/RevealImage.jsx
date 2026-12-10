import { useRevealPct } from '../lib/clock.js';

/**
 * A picture that fades up or appears in steps (question.imageReveal).
 * `cue` adds a thin bar under the picture that shows how close it is to fully visible.
 */
export default function RevealImage({ src, reveal, receivedAt, answerRevealed = false, cue = false, className = '' }) {
  const pct = useRevealPct(reveal, receivedAt, answerRevealed);
  const stepped = reveal?.mode === 'steps';
  const frozen = Boolean(reveal?.frozen) && !answerRevealed;
  const level = Math.max(0, Math.min(1, pct / 100));
  // 'silhouette': a black shape that turns to full colour (squared, so the telling details arrive late).
  // Otherwise the picture fades from faint to solid.
  const silhouette = reveal?.style === 'silhouette';
  const look = silhouette ? { filter: `brightness(${level * level})` } : { opacity: level };
  const transition = stepped ? 'opacity .35s ease-out, filter .35s ease-out' : 'none'; // a continuous fade is redrawn every frame
  return (
    <div className={`flex min-h-0 flex-col gap-[0.8vh] ${className}`}>
      <div
        className={`flex min-h-0 w-full flex-1 items-center justify-center overflow-hidden rounded-3xl ${
          silhouette ? 'border-4 border-edge bg-[radial-gradient(circle_at_50%_45%,#e9edff,#8f9cf0_55%,#3b3f9e)] p-[2%]' : ''
        }`}
      >
        <img src={src} alt="" className="h-full w-full object-contain" style={{ ...look, transition }} />
      </div>
      {cue && reveal && reveal.mode !== 'none' && !answerRevealed && (
        <div className="relative h-[0.9vh] min-h-1.5 w-full shrink-0 overflow-hidden rounded-full bg-white/15" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label="Picture reveal">
          <div className={`h-full origin-left ${frozen ? 'bg-buzz' : 'bg-money'}`} style={{ width: `${pct}%` }} />
        </div>
      )}
    </div>
  );
}
