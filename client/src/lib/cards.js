// Special tiles ("cards") on a board. `risk` is shown to people as "High Roller" (wager points on the tile).
// Older shows only have `doubleScore: true`, which still means the 2x card.
export const CARD_INFO = {
  double: { name: '2x Points', banner: 'DOUBLE SCORE!', short: '2x', help: 'Worth twice the points. Wrong answers cost double too.', color: 'bg-money text-black' },
  steal: { name: 'Steal', banner: 'STEAL!', short: 'Steal', help: 'The winner takes the tile’s points from a rival (the host picks, default the leader).', color: 'bg-buzz text-white' },
  risk: { name: 'High Roller', banner: 'HIGH ROLLER!', short: 'Risk', help: 'One contestant wagers their points. Right wins the wager, wrong loses it.', color: 'bg-[#7c3aed] text-white' },
};
export const CARD_KEYS = ['double', 'steal', 'risk'];
export const cardOf = (clue) => (CARD_KEYS.includes(clue?.card) ? clue.card : clue?.doubleScore === true ? 'double' : 'none');
