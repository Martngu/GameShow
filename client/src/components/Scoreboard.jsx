import { motion } from 'framer-motion';
import { useCountUp } from '../lib/clock.js';
import { formatPoints } from '../lib/storage.js';

export function Signature({ player, className = '' }) {
  return player.avatar ? (
    <img src={player.avatar} alt={player.name} draggable="false" className={`object-contain ${className}`} />
  ) : (
    <span className={`flex items-center justify-center truncate font-serif italic ${className}`}>
      {player.name}
    </span>
  );
}

function Nameplate({ player, buzz, players, size }) {
  const winner = buzz.winnerId === player.id;
  const locked = buzz.lockedOut.includes(player.id);
  const press = buzz.order.find((o) => o.playerId === player.id);
  const score = useCountUp(player.score);
  const big = size === 'large';

  return (
    <motion.div
      layout
      animate={{ y: winner ? -10 : 0, scale: winner ? 1.05 : 1 }}
      transition={{ type: 'spring', stiffness: 500, damping: 26 }}
      className={`relative flex min-w-0 flex-col items-center rounded-xl border-2 px-1.5 pb-1 pt-1.5 ${
        big ? 'w-52' : 'w-28 shrink-0'
      } ${
        winner
          ? 'border-money bg-[#4a3500] shadow-[0_0_36px_8px_rgba(255,198,41,.55)]'
          : 'border-edge bg-gradient-to-b from-raise to-panel'
      } ${locked ? 'opacity-45' : ''}`}
    >
      <div className={`flex w-full items-center justify-center ${big ? 'h-16' : 'h-9'}`}>
        <Signature player={player} className="h-full max-w-full" />
      </div>
      <div className={`show-type money-text tabular-nums leading-none ${big ? 'text-5xl' : 'text-2xl'}`}>
        {formatPoints(score)}
      </div>
      <div className="mt-0.5 flex w-full items-center justify-center gap-1 text-xs text-muted">
        <span
          className={`size-1.5 shrink-0 rounded-full ${player.connected ? 'bg-go' : 'bg-gray-500'}`}
          title={player.connected ? 'Connected' : 'Disconnected'}
        />
        <span className="truncate">{player.name}</span>
      </div>
      {(winner || locked || press) && (
        <div
          className={`absolute -top-3 whitespace-nowrap rounded-full px-2 text-xs font-bold ${
            winner ? 'bg-money text-black' : locked ? 'bg-buzz text-white' : 'bg-black/80 text-chalk'
          }`}
        >
          {winner ? 'Buzzed in' : locked ? 'Locked out' : `+${press.ms} ms`}
        </div>
      )}
    </motion.div>
  );
}

export default function Scoreboard({ players, buzz, size = 'small' }) {
  const large = size === 'large' && players.length <= 7;
  return (
    <div className="flex w-full items-stretch gap-2 overflow-x-auto px-2 pb-2 pt-8 [justify-content:safe_center]">
      {players.map((p) => (
        <Nameplate key={p.id} player={p} players={players} buzz={buzz} size={large ? 'large' : 'small'} />
      ))}
    </div>
  );
}
