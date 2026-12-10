import CatCoin from './CatCoin.jsx';

// Fixed, hand-spread values (no randomness), so the pattern is the same on every render and every screen.
const PARTICLES = Array.from({ length: 18 }, (_, i) => ({
  id: i,
  left: (i * 37 + 11) % 97,
  size: 12 + ((i * 13) % 5) * 5,
  duration: 16 + ((i * 7) % 11),
  delay: -((i * 29) % 23),
  drift: ((i % 2 ? 1 : -1) * (3 + ((i * 5) % 9))),
  spin: (i % 2 ? 1 : -1) * (120 + i * 20),
  opacity: 0.14 + ((i * 11) % 5) * 0.04,
  kind: i % 6 === 0 ? 'cat' : i % 3 === 0 ? 'spark' : 'coin',
}));

/**
 * Slow, quiet coins and sparkles that float up behind the lobby. Decoration only:
 * it ignores the pointer, hides from screen readers, and is switched off by "reduce motion".
 */
export default function LobbyParticles() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {PARTICLES.map((p) => (
        <span
          key={p.id}
          className="lobby-particle"
          style={{
            left: `${p.left}%`,
            '--p-size': `${p.size}px`,
            '--p-d': `${p.duration}s`,
            '--p-delay': `${p.delay}s`,
            '--p-x': `${p.drift}vw`,
            '--p-r': `${p.spin}deg`,
            '--p-o': p.opacity,
          }}
        >
          {p.kind === 'cat' ? <CatCoin size={p.size * 1.6} /> : <i className={p.kind === 'spark' ? 'lobby-spark' : 'lobby-dot'} />}
        </span>
      ))}
    </div>
  );
}
