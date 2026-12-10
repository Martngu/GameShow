import { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { formatPoints, signed } from '../lib/storage.js';
import SiteNav from '../components/SiteNav.jsx';

const when = (value) => new Date(value).toLocaleString();

function download(name, type, text) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const link = Object.assign(document.createElement('a'), { href: url, download: name });
  link.click();
  URL.revokeObjectURL(url);
}
const csvCell = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
const toCsv = (game) =>
  [
    'Time,Player,Change,Balance,What',
    ...game.ledger.map((e) => [new Date(e.at).toISOString(), e.playerName, e.delta, e.balance, e.label].map(csvCell).join(',')),
    // Older saved games have no finale. It is its own tally, listed after the regular history.
    ...(game.finaleLedger?.length
      ? ['', 'Fast Meowney Finale (separate from the final scores)', 'Time,Player,Change,Finale total,What', ...game.finaleLedger.map((e) => [new Date(e.at).toISOString(), e.playerName, e.delta, e.balance, e.label].map(csvCell).join(','))]
      : []),
  ].join('\n');

function Standings({ game }) {
  return (
    <ol className="space-y-1">
      {game.players.map((p) => (
        <li key={p.rank + p.name} className="flex items-center gap-3 rounded-lg bg-black/30 px-3 py-2">
          <span className="show-type w-8 text-money">{p.rank}</span>
          <span className="grow truncate">{p.name}</span>
          <b className="show-type text-xl">{formatPoints(p.score)}</b>
        </li>
      ))}
    </ol>
  );
}

/** The finale is a separate line under the final scores. Saved games from before it existed show nothing here. */
function FinaleLine({ game }) {
  const rows = game.finale ?? [];
  if (!rows.length) return null;
  return (
    <div className="space-y-1 rounded-lg border border-money/60 p-3">
      <h4 className="show-type text-lg text-money">Fast Meowney Finale (counted separately)</h4>
      <ul className="space-y-1">
        {rows.map((r) => (
          <li key={r.name} className="flex items-center gap-3">
            <span className="grow truncate">{r.name}</span>
            <b className="show-type text-lg">+{formatPoints(r.points)}</b>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Detail({ game, shared, onBack }) {
  const link = `${window.location.origin}/summary/${game.shareToken}`;
  const [copied, setCopied] = useState(false);
  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-center gap-2">
        {onBack && <a className="btn btn-sm" href="/history">All games</a>}
        <h2 className="show-type grow text-3xl">{game.showName ?? 'Game'}</h2>
        <span className="text-sm text-muted">{when(game.savedAt)}</span>
      </header>
      <section className="panel space-y-2 p-4">
        <h3 className="show-type text-xl">Final points</h3>
        <Standings game={game} />
        <FinaleLine game={game} />
        <p className="text-sm text-muted">Boards used: {game.boards?.map((b) => `${b.name} (${b.rounds.join(', ')})`).join('; ') || 'none recorded'}</p>
      </section>
      {!shared && (
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-sm" onClick={() => navigator.clipboard?.writeText(link).then(() => setCopied(true))}>
            {copied ? 'Link copied' : 'Copy shareable summary link'}
          </button>
          <button className="btn btn-sm" onClick={() => download(`meowney-money-${game.id}.json`, 'application/json', JSON.stringify(game, null, 2))}>Export JSON</button>
          <button className="btn btn-sm" onClick={() => download(`meowney-money-${game.id}.csv`, 'text/csv', toCsv(game))}>Export CSV</button>
        </div>
      )}
      {game.finaleLedger?.length > 0 && (
        <section className="panel p-4">
          <h3 className="show-type mb-2 text-xl">Fast Meowney Finale history ({game.finaleLedger.length} events)</h3>
          <table className="w-full text-left text-sm">
            <thead className="text-muted"><tr><th>Time</th><th>Player</th><th>Change</th><th>Finale total</th><th>What</th></tr></thead>
            <tbody>
              {game.finaleLedger.map((e, i) => (
                <tr key={i} className="border-t border-white/10">
                  <td className="pr-2">{new Date(e.at).toLocaleTimeString()}</td>
                  <td className="pr-2">{e.playerName}</td>
                  <td className={`pr-2 font-bold ${e.delta < 0 ? 'text-buzz' : 'text-go'}`}>{signed(e.delta)}</td>
                  <td className="pr-2">{formatPoints(e.balance)}</td>
                  <td>{e.label}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      <section className="panel p-4">
        <h3 className="show-type mb-2 text-xl">Point history ({game.ledger.length} events)</h3>
        <div className="max-h-[50vh] overflow-auto">
          <table className="w-full text-left text-sm">
            <thead className="text-muted"><tr><th>Time</th><th>Player</th><th>Change</th><th>Balance</th><th>What</th></tr></thead>
            <tbody>
              {game.ledger.map((e, i) => (
                <tr key={i} className="border-t border-white/10">
                  <td className="pr-2">{new Date(e.at).toLocaleTimeString()}</td>
                  <td className="pr-2">{e.playerName}</td>
                  <td className={`pr-2 font-bold ${e.delta < 0 ? 'text-buzz' : 'text-go'}`}>{signed(e.delta)}</td>
                  <td className="pr-2">{formatPoints(e.balance)}</td>
                  <td>{e.label}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

/** History list, one saved game (`id`), or a public summary link (`token`). */
export default function HistoryPage({ id, token }) {
  const [games, setGames] = useState(null);
  const [game, setGame] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    const load = token ? api.shared(token).then(setGame) : id ? api.historyGame(id).then(setGame) : api.history().then(setGames);
    load.catch((e) => setError(e.message));
  }, [id, token]);

  const remove = async (g) => {
    if (!window.confirm('Delete this saved game forever?')) return;
    await api.removeGame(g.id).catch((e) => setError(e.message));
    setGames((list) => list.filter((x) => x.id !== g.id));
  };

  return (
    <main className="stage-lights min-h-dvh p-4">
      <div className="mx-auto max-w-4xl space-y-4">
        {!token && <SiteNav current="history" />}
        {!token && (
          <header className="flex flex-wrap items-center gap-3">
            <h1 className="show-type money-text grow text-4xl">Game history</h1>
            <a className="btn" href="/host">Host a game</a>
          </header>
        )}
        {token && <h1 className="show-type money-text text-4xl">Meowney Money results</h1>}
        {error && <p role="alert" className="rounded-lg bg-buzz p-2 font-bold">{error}</p>}
        {game && <Detail game={game} shared={Boolean(token)} onBack={!token} />}
        {games && !games.length && <p className="panel p-5">No saved games yet. Use “Save scores” on the host page or at the end of a game.</p>}
        {games?.map((g) => (
          <article key={g.id} className="panel flex flex-wrap items-center gap-3 p-4">
            <div className="min-w-48 grow">
              <h2 className="show-type text-2xl">{g.showName ?? 'Game'}{g.legacy ? ' (earlier session)' : ''}</h2>
              <p className="text-sm text-muted">{when(g.savedAt)} · {g.events} events · boards: {g.boards?.map((b) => b.name).join(', ') || '-'}</p>
              <p className="text-sm">{g.players.slice(0, 4).map((p) => `${p.rank}. ${p.name} ${formatPoints(p.score)}`).join('   ')}</p>
            </div>
            <a className="btn btn-sm btn-on" href={`/history/${g.id}`}>Open</a>
            <button className="btn btn-sm" onClick={() => remove(g)}>Delete</button>
          </article>
        ))}
      </div>
    </main>
  );
}
