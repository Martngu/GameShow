// Storage can be unavailable (private browsing), so every access is guarded.
const PREFIX = 'meowney.';
// Browsers that used the game before the rename still hold their settings, login and "which shows are
// mine" id under this older prefix. We read it once, copy it to the new prefix and drop it, so nobody
// is logged out or loses their shows. This is the only place the old name may appear.
const LEGACY_PREFIX = 'mogul.';

export const storage = {
  get(key) {
    try {
      const current = localStorage.getItem(`${PREFIX}${key}`);
      if (current !== null) return current;
      const legacy = localStorage.getItem(`${LEGACY_PREFIX}${key}`);
      if (legacy === null) return '';
      localStorage.setItem(`${PREFIX}${key}`, legacy);
      localStorage.removeItem(`${LEGACY_PREFIX}${key}`);
      return legacy;
    } catch {
      return '';
    }
  },
  set(key, value) {
    try {
      if (value) localStorage.setItem(`${PREFIX}${key}`, value);
      else localStorage.removeItem(`${PREFIX}${key}`);
      localStorage.removeItem(`${LEGACY_PREFIX}${key}`);
    } catch {
      /* nothing to do */
    }
  },
};

/** A private id for this browser. It marks which shows and saved games are yours. */
export function ownerId() {
  let id = storage.get('ownerId');
  if (!id) {
    const bytes = crypto.getRandomValues(new Uint8Array(16));
    id = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
    storage.set('ownerId', id);
  }
  return id;
}

/** The room this browser is hosting, so a reload brings the host back. */
export const hostSession = {
  get: () => ({ code: storage.get('hostCode'), hostKey: storage.get('hostKey'), screenKey: storage.get('screenKey') }),
  set: ({ code, hostKey, screenKey }) => {
    storage.set('hostCode', code);
    storage.set('hostKey', hostKey);
    storage.set('screenKey', screenKey);
  },
  clear: () => ['hostCode', 'hostKey', 'screenKey'].forEach((k) => storage.set(k, '')),
};

export const formatPoints = (n) => Number(n ?? 0).toLocaleString('en-US');
export const signed = (n) => `${n > 0 ? '+' : ''}${formatPoints(n)}`;
export const newId = (prefix) => `${prefix}_${Math.random().toString(36).slice(2, 12)}`;
