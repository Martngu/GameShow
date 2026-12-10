import CatCoin from './CatCoin.jsx';

const LINKS = [
  ['host', '/host', 'Host'],
  ['play', '/play', 'Join as contestant'],
  ['templates', '/templates', 'My shows'],
  ['history', '/history', 'History'],
];

/**
 * A slim bar on every working page, so nobody has to edit the address or press Back.
 * Links open in the same tab. A host room keeps running and is picked up again on return.
 */
export default function SiteNav({ current = '', className = '' }) {
  return (
    <nav aria-label="Site" className={`flex flex-wrap items-center gap-1 text-sm ${className}`}>
      <a href="/" className="show-type mr-2 flex items-center gap-2 text-lg text-money" aria-current={current === 'home' ? 'page' : undefined}>
        <CatCoin size={28} /> Meowney Money
      </a>
      {LINKS.map(([key, href, label]) => (
        <a
          key={key}
          href={href}
          aria-current={current === key ? 'page' : undefined}
          className={`rounded-lg px-2.5 py-1 ${current === key ? 'bg-spot font-bold' : 'text-muted hover:bg-white/10 hover:text-chalk'}`}
        >
          {label}
        </a>
      ))}
    </nav>
  );
}
