/** Quiet status for the two button remote, plus a charge ring while "next" is held. */
export default function RemoteIndicator({ charge, seen, flash }) {
  const holding = charge > 0;
  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  return (
    <>
      <span
        className="inline-flex items-center gap-1.5 text-xs text-muted"
        title="Someone buzzed: Right = correct, Left = wrong. Nobody buzzed: hold Right to reveal the answer, Left re-shows and reopens. After the answer: Right = back to the board."
      >
        <span aria-hidden="true" className={`size-2 rounded-full ${seen ? 'bg-go' : 'bg-edge'}`} />
        Remote {seen ? 'connected' : 'ready'}
      </span>
      {(holding || flash) && (
        <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-20 z-50 flex flex-col items-center gap-2">
          {holding && (
            <svg width="112" height="112" viewBox="0 0 112 112" aria-label="Hold to reveal answer">
              <circle cx="56" cy="56" r={radius} fill="rgb(7 8 26 / .85)" stroke="rgb(255 255 255 / .18)" strokeWidth="8" />
              <circle
                cx="56"
                cy="56"
                r={radius}
                fill="none"
                stroke="var(--color-money)"
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={circumference * (1 - charge)}
                transform="rotate(-90 56 56)"
              />
              <text x="56" y="63" textAnchor="middle" fontSize="20" fontWeight="700" fill="var(--color-chalk)">
                {Math.round(charge * 100)}%
              </text>
            </svg>
          )}
          {!holding && flash && <span className="rounded-xl bg-raise px-4 py-2 text-sm font-bold shadow-xl">{flash}</span>}
        </div>
      )}
    </>
  );
}
