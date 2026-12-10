import CatCoin from '../components/CatCoin.jsx';

export default function Home() {
  return (
    <main className="stage-lights flex min-h-dvh flex-col items-center justify-center gap-8 p-6 text-center">
      <div>
        <CatCoin size={120} crown className="cat-bob mx-auto mb-2" title="Meowney Money" />
        <h1 className="show-type money-text text-6xl sm:text-8xl">Meowney Money</h1>
        <p className="mt-2 text-xl text-muted">The purr-fect game show. Answer fast, stack cat-cash. It’s Meowey Time!</p>
      </div>
      <a href="/play" className="btn btn-red w-full max-w-sm !min-h-20 text-2xl">
        Join with a room code
      </a>
      <nav className="flex flex-wrap justify-center gap-3">
        <a href="/host" className="btn">Host a game</a>
        <a href="/templates" className="btn">My shows</a>
        <a href="/history" className="btn">Game history</a>
      </nav>
    </main>
  );
}
