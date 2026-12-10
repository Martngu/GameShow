import { motion } from 'framer-motion';
import { useCountUp } from '../lib/clock.js';
import { formatPoints } from '../lib/storage.js';
import { joinNames } from '../lib/share.js';
import { Signature } from './Scoreboard.jsx';
import CatCoin from './CatCoin.jsx';

/** Coins that fall once, slowly, behind the winner. Positions come from the index so every screen matches. */
function CoinRain() {
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden">
      {Array.from({ length: 16 }, (_, i) => (
        <span
          key={i}
          className="coin-fall absolute top-0 block size-[3.2vh] rounded-full border-2 border-[#8a6800] bg-money"
          style={{ left: `${(i * 37 + 8) % 96}%`, animationDelay: `${(i % 8) * 0.55}s`, animationDuration: `${6 + (i % 5)}s` }}
        />
      ))}
    </div>
  );
}

function Row({ row, player, big }) {
  const score = useCountUp(row.score);
  return (
    <li className={`flex items-center gap-3 rounded-xl border-2 px-3 ${row.rank === 1 && row.score > 0 ? 'border-money bg-[#4a3500]' : 'border-edge bg-panel/80'} ${big ? 'h-[8vh]' : 'h-[6.4vh]'}`}>
      <span className="show-type w-[4vh] text-center text-[3.4vh] text-money">{row.rank}</span>
      <span className="flex h-full min-w-0 grow items-center">
        {player ? <Signature player={player} className="h-[70%] max-w-[14vw]" /> : null}
        <span className="ml-3 truncate text-[2.6vh] text-muted">{row.name}</span>
      </span>
      <b className="show-type text-[4vh] tabular-nums">{formatPoints(score)}</b>
      {row.finale > 0 && (
        <span className="w-[14vh] text-right text-[2.2vh] leading-tight text-money" title="Fast Meowney Finale, counted separately">
          Finale<br />+{formatPoints(row.finale)}
        </span>
      )}
    </li>
  );
}

/** Big-screen end of game: who won, then everyone's final score. */
export default function WinnerScreen({ state }) {
  const { winners, standings, players } = state;
  const byId = new Map(players.map((p) => [p.id, p]));
  const winning = standings.filter((row) => winners.includes(row.id));
  const tie = winning.length > 1;
  const none = !winning.length;
  const topScore = winning[0]?.score ?? 0;
  const headline = none ? 'Game over' : tie ? 'It’s a tie!' : 'We have a winner!';
  const crowd = standings.length > 6;

  return (
    <div className="relative flex h-full flex-col items-center justify-center gap-[2vh] text-center">
      {!none && <CoinRain />}
      <motion.div initial={{ scale: 0.4, rotate: -12, opacity: 0 }} animate={{ scale: 1, rotate: 0, opacity: 1 }} transition={{ type: 'spring', stiffness: 160, damping: 12 }}>
        <CatCoin size={160} crown={!none} className="h-[20vh] w-auto drop-shadow-[0_0_30px_rgba(255,198,41,.5)]" title="Meowney Money" />
      </motion.div>
      <h1 className="show-type money-text text-[min(9vw,12vh)] leading-none">{headline}</h1>
      {!none && (
        <div className="space-y-[1vh]">
          <p className="show-type text-[min(7vw,9vh)] leading-none">{joinNames(winning.map((row) => row.name))}</p>
          <p className="text-[3vh] text-muted">
            {tie ? 'each finished with' : 'finished with'} <b className="text-money">{formatPoints(topScore)}</b> points
          </p>
        </div>
      )}
      {none && <p className="text-[3vh] text-muted">Nobody scored this time. Thanks for playing!</p>}
      <ol className={`relative z-10 mt-[1vh] grid w-full max-w-[70vw] gap-[1vh] ${crowd ? 'grid-cols-2' : 'grid-cols-1'}`}>
        {standings.slice(0, 12).map((row) => (
          <Row key={row.id} row={row} player={byId.get(row.id)} big={!crowd} />
        ))}
      </ol>
      {standings.length > 12 && <p className="text-muted">and {standings.length - 12} more</p>}
    </div>
  );
}
