// Host accounts. A person signs up with a username and password, then logs in to host games and
// to make their own shows. Passwords are never stored: only a salted scrypt hash. A login gives
// a random session token; only a hash of that token is kept on disk, so a copy of the data
// folder cannot be used to log in.
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const SESSION_MS = 90 * 24 * 3_600_000;
const USERNAME = /^[a-z0-9][a-z0-9_-]{2,23}$/;
export const MIN_PASSWORD = 6;

const readJson = (file, fallback) => {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return fallback;
  }
};
// Written to a temp file first, so a crash never leaves a half-written account list.
const writeJson = (file, value) => {
  writeFileSync(`${file}.tmp`, JSON.stringify(value, null, 1));
  renameSync(`${file}.tmp`, file);
};
const hashPassword = (password, salt) => scryptSync(String(password), salt, 32).toString('hex');
const hashToken = (token) => createHash('sha256').update(String(token)).digest('hex');
const safeEqual = (a, b) => {
  const x = Buffer.from(a, 'hex');
  const y = Buffer.from(b, 'hex');
  return x.length === y.length && timingSafeEqual(x, y);
};

export class AccountError extends Error {}

export function createAccountStore(dir, { defaultPassword, now = () => Date.now() } = {}) {
  mkdirSync(dir, { recursive: true });
  const accountsFile = path.join(dir, 'accounts.json');
  const sessionsFile = path.join(dir, 'sessions.json');
  let accounts = readJson(accountsFile, []);
  let sessions = readJson(sessionsFile, {});
  const saveAccounts = () => writeJson(accountsFile, accounts);
  const saveSessions = () => writeJson(sessionsFile, sessions);
  const publicShape = (a) => ({ id: a.id, username: a.username, admin: Boolean(a.admin) });

  const create = (username, password, admin = false) => {
    const salt = randomBytes(16).toString('hex');
    const account = {
      id: `u_${randomBytes(6).toString('hex')}`,
      username,
      salt,
      hash: hashPassword(password, salt),
      admin,
      createdAt: now(),
    };
    accounts.push(account);
    saveAccounts();
    return account;
  };

  if (!defaultPassword) defaultPassword = randomBytes(9).toString('base64url'); // never a fixed password
  // The built-in host account. Created once; an existing "martin" is never changed or reset.
  if (!accounts.some((a) => a.username === 'martin')) create('martin', defaultPassword, true);

  return {
    signup(rawName, password) {
      const username = String(rawName ?? '').trim().toLowerCase();
      if (!USERNAME.test(username)) throw new AccountError('Pick a username of 3 to 24 letters, numbers, - or _.');
      if (String(password ?? '').length < MIN_PASSWORD) throw new AccountError(`The password needs at least ${MIN_PASSWORD} characters.`);
      if (String(password).length > 200) throw new AccountError('That password is too long.');
      if (accounts.some((a) => a.username === username)) throw new AccountError('That username is taken.');
      return publicShape(create(username, String(password)));
    },
    /** Returns the account, or null for a wrong name or password (the two are never told apart). */
    verify(rawName, password) {
      const account = accounts.find((a) => a.username === String(rawName ?? '').trim().toLowerCase());
      // Hash even for an unknown name, so timing does not reveal which usernames exist.
      const attempt = hashPassword(password ?? '', account?.salt ?? '00');
      return account && safeEqual(attempt, account.hash) ? account : null;
    },
    startSession(account) {
      const token = randomBytes(32).toString('hex');
      const at = now();
      for (const [key, s] of Object.entries(sessions)) if (at - s.at > SESSION_MS) delete sessions[key];
      sessions[hashToken(token)] = { accountId: account.id, at };
      saveSessions();
      return token;
    },
    byToken(token) {
      if (!token) return null;
      const s = sessions[hashToken(token)];
      if (!s || now() - s.at > SESSION_MS) return null;
      const account = accounts.find((a) => a.id === s.accountId);
      return account ? publicShape(account) : null;
    },
    endSession(token) {
      if (token && sessions[hashToken(token)]) {
        delete sessions[hashToken(token)];
        saveSessions();
      }
    },
    /** Sets a new password for an existing account (used when the MARTIN_PASSWORD setting is changed). */
    setPassword(rawName, password) {
      const account = accounts.find((a) => a.username === String(rawName ?? '').trim().toLowerCase());
      if (!account) return false;
      account.salt = randomBytes(16).toString('hex');
      account.hash = hashPassword(String(password), account.salt);
      saveAccounts();
      for (const [key, s] of Object.entries(sessions)) if (s.accountId === account.id) delete sessions[key];
      saveSessions();
      return true;
    },
    publicShape,
    has: (rawName) => accounts.some((a) => a.username === String(rawName ?? '').trim().toLowerCase()),
    get count() {
      return accounts.length;
    },
    exists: () => existsSync(accountsFile),
  };
}
