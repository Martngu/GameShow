import { useState } from 'react';
import { api } from '../lib/api.js';
import { storage } from '../lib/storage.js';
import CatCoin from './CatCoin.jsx';

/** Log in, or make a host account. Shown whenever a host page is opened without a login. */
export default function LoginGate({ onDone, notice = '', codeOnly = false }) {
  const [mode, setMode] = useState('login'); // login | signup
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const signup = mode === 'signup' && !codeOnly;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const reply = signup ? await api.signup(username, password) : await api.login(codeOnly ? 'host' : username, password);
      storage.set('session', reply.token);
      onDone(reply.account);
    } catch (problem) {
      setError(problem.message);
    }
    setBusy(false);
  };

  return (
    <main className="stage-lights flex min-h-dvh items-center justify-center p-4">
      <form className="panel w-full max-w-sm space-y-4 p-6" onSubmit={submit}>
        <CatCoin size={56} className="mx-auto" title="Meowney Money" />
        <h1 className="show-type text-center text-3xl">{codeOnly ? 'Enter the access code' : signup ? 'Make a host account' : 'Host login'}</h1>
        <p className="text-center text-sm text-muted">
          {signup ? 'Hosts can run games and make their own boards.' : 'This page is for hosts. Contestants join at /play.'}
        </p>
        {notice && <p role="status" className="text-center text-money">{notice}</p>}
        {!codeOnly && <label className="block space-y-1">
          <span className="text-sm">Username</span>
          <input className="field" autoFocus={!codeOnly} autoComplete="username" autoCapitalize="none" value={username} onChange={(e) => setUsername(e.target.value)} maxLength={24} required />
        </label>}
        <label className="block space-y-1">
          <span className="text-sm">{codeOnly ? 'Access code' : `Password${signup ? ' (6 or more characters)' : ''}`}</span>
          <input className="field" type="password" autoComplete={signup ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} required />
        </label>
        {error && <p role="alert" className="font-bold text-buzz">{error}</p>}
        <button className="btn btn-gold w-full !min-h-12 text-lg" disabled={busy}>{signup ? 'Create account' : 'Log in'}</button>
        {!codeOnly && <button type="button" className="w-full text-sm underline" onClick={() => { setMode(signup ? 'login' : 'signup'); setError(''); }}>
          {signup ? 'I already have an account' : 'No account yet? Make one'}
        </button>}
      </form>
    </main>
  );
}
