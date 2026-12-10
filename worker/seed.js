// First start: puts the sample shows into the games folder, but only when it holds no show yet.
// `fs` needs readdirSync, mkdirSync and writeFileSync (the vfs `sync` object on Cloudflare, node:fs in tests).
export function seedShows(fs, gamesDir, shows) {
  let hasShows = false;
  try {
    hasShows = fs.readdirSync(gamesDir).some((f) => f.endsWith('.json'));
  } catch {
    /* the folder does not exist yet */
  }
  if (hasShows) return false;
  fs.mkdirSync(gamesDir, { recursive: true });
  for (const [name, show] of Object.entries(shows)) fs.writeFileSync(`${gamesDir}/${name}.json`, JSON.stringify(show));
  return true;
}
