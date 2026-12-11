// Puts the shows that ship with the site (the seed/games folder) into the games folder.
// A show is added once: on the first start, and again whenever a NEW bundled show appears after a redeploy.
// A show you delete on the site stays deleted: its id is remembered in a small list next to the games folder.
// `fs` needs readdirSync, mkdirSync, writeFileSync and readFileSync (the vfs `sync` object on Cloudflare, node:fs in tests).
export function seedShows(fs, gamesDir, shows) {
  const markerPath = `${gamesDir}.seeded.json`;
  let present = new Set();
  try {
    present = new Set(fs.readdirSync(gamesDir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)));
  } catch {
    /* the folder does not exist yet */
  }
  let seeded = null;
  try {
    const list = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
    if (Array.isArray(list)) seeded = new Set(list);
  } catch {
    /* no list yet */
  }
  // First run of this version on a site that already has shows: whatever is there counts as already seeded.
  if (!seeded) seeded = new Set(present.size ? Object.keys(shows).filter((id) => present.has(id)) : []);
  // A site that already had its own shows before this list existed keeps them and gets only the NEW bundled ones.
  const toAdd = Object.keys(shows).filter((id) => !seeded.has(id) && !present.has(id));
  if (toAdd.length === 0 && seeded.size === 0) return false;
  fs.mkdirSync(gamesDir, { recursive: true });
  for (const id of toAdd) fs.writeFileSync(`${gamesDir}/${id}.json`, JSON.stringify(shows[id]));
  const next = [...new Set([...seeded, ...Object.keys(shows).filter((id) => present.has(id) || toAdd.includes(id))])];
  fs.writeFileSync(markerPath, JSON.stringify(next));
  return toAdd.length > 0;
}
