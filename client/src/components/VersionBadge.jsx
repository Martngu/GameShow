/* global __APP_VERSION__ */
const version = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : 'dev';

/** Always-visible version number on the host side (set from package.json at build time). */
export default function VersionBadge() {
  return (
    <span
      className="pointer-events-none fixed bottom-1 left-2 z-[60] rounded bg-black/60 px-1.5 text-xs font-semibold tabular-nums text-muted"
      title="Meowney Money version"
    >
      v{version}
    </span>
  );
}
