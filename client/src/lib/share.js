// Text and links for sharing a game. Pure functions (no React or DOM) so they can be unit tested.
// Players always join through the public domain and type the 4-digit room code.

export const JOIN_HOST = 'meowney.maevede.cc';

const bareHost = (host) => String(host || JOIN_HOST).trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '');
const fourDigits = (code) => {
  const digits = String(code ?? '').replace(/\D/g, '');
  return digits.length === 4 ? digits : '';
};
const points = (n) => Number(n ?? 0).toLocaleString('en-US');

/** "A", "A and B", "A, B and C". */
export function joinNames(names) {
  const list = names.filter(Boolean);
  if (list.length <= 1) return list.join('');
  return `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`;
}

/** The page a player opens, with the room code already filled in. */
export const joinLink = (code, host) => `https://${bareHost(host)}/play${fourDigits(code) ? `?room=${fourDigits(code)}` : ''}`;

/** A message the host can paste into a chat to invite people. */
export function inviteText({ code, host } = {}) {
  const where = `${bareHost(host)}/play`;
  const room = fourDigits(code);
  return room
    ? `Join my Meowney Money game! Go to ${where} and enter the room code ${room}.`
    : `Join my Meowney Money game! Go to ${where} and enter the room code from the big screen.`;
}

/** Public, read-only results page for a saved game. `token` comes from the server when the game is saved. */
export const summaryLink = (token, origin) => `${String(origin ?? '').replace(/\/+$/, '')}/summary/${token}`;

/**
 * A short results message for sharing.
 * `standings` is the finished game's ranked list: [{ name, score, rank }]. `link` is optional.
 */
export function resultsText({ showName, standings = [], link } = {}) {
  const title = showName ? `Meowney Money: ${showName}` : 'Meowney Money';
  const top = standings.filter((row) => row.rank === 1);
  let headline;
  if (!standings.length || top[0].score <= 0) headline = `${title} ended with no winner this time.`;
  else if (top.length === 1) headline = `${top[0].name} won ${title} with ${points(top[0].score)} points!`;
  else headline = `It's a tie in ${title}! ${joinNames(top.map((row) => row.name))} each finished with ${points(top[0].score)} points.`;
  const table = standings.slice(0, 5).map((row) => `${row.rank}. ${row.name} ${points(row.score)}`).join('\n');
  // The finale is its own tally, listed apart from the final scores (and absent when nobody has finale points).
  const finale = standings
    .filter((row) => Number(row.finale) > 0)
    .sort((a, b) => b.finale - a.finale)
    .slice(0, 5)
    .map((row) => `${row.name} ${points(row.finale)}`)
    .join('\n');
  return [headline, table && `Final scores:\n${table}`, finale && `Fast Meowney Finale (separate):\n${finale}`, link && `See every point: ${link}`].filter(Boolean).join('\n\n');
}
