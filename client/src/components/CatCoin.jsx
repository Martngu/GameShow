import catIcon from '../assets/cat.png';

/**
 * The Meowney Money mark: the cat icon on a gold coin (optionally wearing a crown).
 * The icon is a picture (src/assets/cat.png); the coin around it is SVG, so it stays sharp on a projector.
 */
export default function CatCoin({ size = 96, crown = false, className = '', title = '' }) {
  return (
    <svg
      viewBox="0 0 120 120"
      width={size}
      height={size}
      className={className}
      role={title ? 'img' : undefined}
      aria-label={title || undefined}
      aria-hidden={title ? undefined : true}
    >
      <defs>
        <radialGradient id="coin-face" cx="40%" cy="32%" r="75%">
          <stop offset="0" stopColor="#fffbe6" />
          <stop offset="1" stopColor="#ffe9a0" />
        </radialGradient>
      </defs>
      <circle cx="60" cy="64" r="54" fill="#ffc629" stroke="#8a6800" strokeWidth="4" />
      <circle cx="60" cy="64" r="45" fill="url(#coin-face)" stroke="#e0a400" strokeWidth="2.5" />
      <image href={catIcon} x="22" y="26" width="76" height="76" />
      {crown && (
        <path d="M40 24 l7 -15 l13 11 l13 -11 l7 15 z" fill="#ff2e55" stroke="#8f0e2a" strokeWidth="3" strokeLinejoin="round" />
      )}
    </svg>
  );
}
