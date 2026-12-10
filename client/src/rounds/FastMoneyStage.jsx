import { motion } from 'framer-motion';
import AutoFitText from '../components/AutoFitText.jsx';
import TimerDisplay from '../components/TimerDisplay.jsx';
import { Signature } from '../components/Scoreboard.jsx';
import BuzzTakeover from '../components/BuzzTakeover.jsx';
import { useCountUp } from '../lib/clock.js';

const flip = { type: 'spring', stiffness: 300, damping: 22 };

function Total({ value, label }) {
  const shown = useCountUp(value ?? 0, 900);
  return (
    <motion.div className="flex items-baseline justify-center gap-3 rounded-2xl border-4 border-edge bg-panel px-5">
      <span className="text-[2.4vh]">{label}</span>
      <span className="show-type text-[7vh] tabular-nums leading-tight">{value === null ? '??' : shown}</span>
    </motion.div>
  );
}

function SurveyBoard({ board }) {
  return (
    <div className="mx-auto flex h-full max-w-5xl flex-col gap-[1vh]">
      <div className="h-[18%] shrink-0">
        <AutoFitText className="show-type" max={60}>{board.prompt}</AutoFitText>
      </div>
      {board.answers.map((answer, i) => (
        <motion.div
          key={`${answer.text}-${i}`}
          initial={{ rotateX: 90, opacity: 0 }}
          animate={{ rotateX: 0, opacity: 1 }}
          transition={{ ...flip, delay: i * 0.12 }}
          className="money-tile flex min-h-0 flex-1 items-center gap-4 px-5"
        >
          <div className="h-full min-w-0 flex-1">
            <AutoFitText className="show-type uppercase" max={52}>{answer.text}</AutoFitText>
          </div>
          <span className="show-type money-text text-[4.5vh]">{answer.points}</span>
        </motion.div>
      ))}
    </div>
  );
}

/** Full-screen final score. Only appears once the host clicks "Show final score". */
function FinalBanner({ round, finalists }) {
  const team = round.scoring === 'team';
  const totals = round.finalTotals;
  const lead = totals[0] === totals[1] ? -1 : totals[0] > totals[1] ? 0 : 1;
  return (
    <motion.div initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} transition={flip} className="fixed inset-0 z-30 flex flex-col items-center justify-center gap-[3vh] bg-black/85 p-[4vw]">
      <p className="show-type money-text text-[8vh] leading-none">Final score</p>
      {team ? (
        <p className="show-type text-[22vh] leading-none tabular-nums text-money">{totals[0] + totals[1]}</p>
      ) : (
        <div className="flex items-stretch gap-[4vw]">
          {[0, 1].map((slot) => (
            <div key={slot} className={`flex min-w-[30vw] flex-col items-center gap-[1vh] rounded-3xl border-4 px-[3vw] py-[3vh] ${lead === slot ? 'border-white bg-money text-black' : 'border-edge bg-panel'}`}>
              <span className="show-type text-[4vh]">{finalists[slot]?.name ?? `Finalist ${slot + 1}`}</span>
              <span className="show-type text-[18vh] leading-none tabular-nums">{totals[slot]}</span>
              {lead === slot && <span className="show-type text-[3vh]">Leads</span>}
            </div>
          ))}
        </div>
      )}
    </motion.div>
  );
}

export default function FastMoneyStage({ state }) {
  const round = state.round;
  const finalists = round.finalists.map((id) => state.players.find((p) => p.id === id));
  if (state.hidden && state.buzz.winnerId) return <BuzzTakeover state={state} />;
  if (round.board) return <SurveyBoard board={round.board} />;
  const team = round.scoring === 'team';
  // The question is already in the title: a row only repeats it when it is a different question.
  const titleText = round.grand ? (round.revealPrompt ?? null) : (round.prompt ?? null);

  return (
    <div className="mx-auto flex h-full max-w-6xl flex-col gap-[1.2vh]">
      {round.finalShown && round.finalTotals && <FinalBanner round={round} finalists={finalists} />}
      <div className="flex h-[22%] shrink-0 items-center gap-5">
        <TimerDisplay timer={state.timer} receivedAt={state.receivedAt} className="text-[11vh]" />
        <div className="h-full min-w-0 flex-1 rounded-2xl border-2 border-edge bg-panel/80 p-3">
          <AutoFitText className="show-type" max={64}>
            {round.grand ? (round.revealPrompt ?? 'The big reveal!') : (round.prompt ?? 'Fast meowney: the most points wins!')}
          </AutoFitText>
        </div>
      </div>

      <div className="grid min-h-0 flex-1 grid-cols-2 gap-5">
        {[0, 1].map((slot) => (
          <div key={slot} className="flex min-h-0 flex-col gap-[.7vh]">
            <div
              className={`flex h-[7vh] shrink-0 items-center justify-center gap-3 rounded-xl border-2 ${
                round.active === slot ? 'border-money bg-spot' : 'border-edge bg-panel'
              }`}
            >
              {finalists[slot] ? (
                <>
                  <Signature player={finalists[slot]} className="h-[5vh] max-w-[40%]" />
                  <span className="show-type truncate text-[3vh]">{finalists[slot].name}</span>
                </>
              ) : (
                <span className="show-type text-[3vh]">Finalist {slot + 1}</span>
              )}
            </div>
            {round.rows.map((row, p) => {
              const entry = row[slot];
              const current = round.active === slot && round.promptIndex === p;
              return (
                <div
                  key={p}
                  className={`min-h-0 flex-1 rounded-lg border ${current ? 'border-money' : 'border-edge'} bg-black/35 [perspective:600px]`}
                >
                  {entry && (
                    <motion.div
                      key={entry.covered ? 'covered' : `${entry.text}-${entry.points}`}
                      initial={{ rotateX: 90 }}
                      animate={{ rotateX: 0 }}
                      transition={flip}
                      className="money-tile flex h-full items-center gap-3 px-3"
                    >
                      {entry.covered ? (
                        <span className="w-full text-center tracking-[.5em] text-muted">••••••</span>
                      ) : (
                        <>
                          <div className="flex h-full min-w-0 flex-1 flex-col justify-center">
                            {entry.prompt && entry.prompt !== titleText && <p className="truncate text-[1.7vh] leading-tight text-muted">{entry.prompt}</p>}
                            <div className="min-h-0 flex-1">
                              <AutoFitText className="show-type uppercase" max={44}>{entry.text}</AutoFitText>
                            </div>
                          </div>
                          <motion.span
                            initial={{ opacity: 0, scale: 2.5 }}
                            animate={{ opacity: 1, scale: 1 }}
                            transition={{ delay: 0.45 }}
                            className="show-type money-text text-[4vh]"
                          >
                            {entry.points}
                          </motion.span>
                        </>
                      )}
                    </motion.div>
                  )}
                </div>
              );
            })}
            {!team && <Total value={round.totals[slot]} label="Total" />}
          </div>
        ))}
      </div>
      {team && <Total value={round.teamTotal} label="Team total" />}
    </div>
  );
}
