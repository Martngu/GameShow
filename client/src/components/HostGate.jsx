import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { storage } from '../lib/storage.js';
import { isPacked, setPackInfo } from '../lib/pack.js';
import LoginGate from './LoginGate.jsx';
import VersionBadge from './VersionBadge.jsx';

/**
 * Everything host-side sits behind a login. The browser keeps the login token (meowney.session),
 * so a host only types the password once per browser.
 */
export default function HostGate({ children }) {
  const [account, setAccount] = useState(undefined); // undefined: checking, null: logged out
  const [notice, setNotice] = useState('');

  const check = useCallback(async () => {
    try {
      const server = await api.info();
      setPackInfo(server.pack);
      const reply = await api.me();
      setAccount(reply.account);
      if (reply.blocked) setNotice('Too many wrong tries. Wait one minute.');
    } catch (problem) {
      setNotice(problem.message);
      setAccount(null);
    }
  }, []);
  useEffect(() => {
    check();
  }, [check]);

  const logout = async () => {
    try {
      await api.logout();
    } catch {
      /* the token is dropped here either way */
    }
    storage.set('session', '');
    setAccount(null);
  };

  if (account === undefined) return <main className="flex min-h-dvh items-center justify-center text-xl">Checking access</main>;
  if (!account) {
    return (
      <>
        <VersionBadge />
        <LoginGate notice={notice} onDone={setAccount} codeOnly={isPacked()} />
      </>
    );
  }
  return (
    <>
      {children}
      <VersionBadge />
      <span className="fixed bottom-1 right-2 z-[60] flex items-center gap-2 rounded bg-black/70 px-2 py-0.5 text-xs">
        {isPacked() ? (
          <span className="text-muted">Play-only game</span>
        ) : (
          <>
            <span className="text-muted">Signed in as <b className="text-chalk">{account.username}</b>{account.admin ? ' (admin)' : ''}</span>
            <button className="underline" onClick={logout}>Log out</button>
          </>
        )}
      </span>
    </>
  );
}
