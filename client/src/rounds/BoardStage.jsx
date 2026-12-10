import { AnimatePresence, motion } from 'framer-motion';
import AutoFitText from '../components/AutoFitText.jsx';
import BuzzTakeover from '../components/BuzzTakeover.jsx';
import RevealImage from '../components/RevealImage.jsx';
import AudioCard from '../components/AudioCard.jsx';
import { useTileAudio } from '../lib/tileAudio.js';
import { formatPoints } from '../lib/storage.js';
import { useDoubleIntro } from '../lib/clock.js';
import { CARD_INFO } from '../lib/cards.js';

const spring = { type: 'spring', stiffness: 190, damping: 26 };

const BANNER_LOOK = {
  double: 'bg-money text-black shadow-[0_0_120px_30px_rgba(255,198,41,.6)]',
  steal: 'bg-buzz text-white shadow-[0_0_120px_30px_rgba(239,68,68,.6)]',
  risk: 'bg-[#7c3aed] text-white shadow-[0_0_120px_30px_rgba(124,58,237,.6)]',
};

/** Full-screen card intro (2x, Steal, High Roller): the same slam-in animation for every card. */
function CardBanner({ question }) {
  const card = question.card ?? 'double';
  const info = CARD_INFO[card];
  const sub = {
    double: `Worth ${formatPoints(question.value)}. Wrong answers cost double too.`,
    steal: `Win it and take ${formatPoints(question.value)} from a rival!`,
    risk: 'One contestant wagers their points. Right wins it, wrong loses it!',
  }[card];
  return (
    <div className="flex h-full min-h-0 flex-col items-center justify-center gap-[3vh] overflow-hidden text-center">
      <motion.p
        initial={{ scale: 0.2, rotate: -8, opacity: 0 }}
        animate={{ scale: [0.2, 1.15, 1], rotate: [-8, 3, 0], opacity: 1 }}
        transition={{ duration: 0.6, ease: 'easeOut' }}
        className={`show-type rounded-3xl px-[4vw] py-[2vh] text-[min(12vw,18vh)] leading-none ${BANNER_LOOK[card]}`}
      >
        {info.banner}
      </motion.p>
      <motion.p
        initial={{ opacity: 0, y: 30 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.5 }}
        className="show-type money-text text-[min(6vw,9vh)] leading-tight"
      >
        {sub}
      </motion.p>
    </div>
  );
}

/** High Roller: shown instead of the question until the wager is locked in. */
function RiskHold({ risk }) {
  return (
    <div className="flex h-full min-h-0 flex-col items-center justify-center gap-[3vh] text-center">
      <p className="show-type rounded-2xl bg-[#7c3aed] px-[3vw] py-[1vh] text-[7vh] leading-none text-white">HIGH ROLLER</p>
      <motion.p key={risk.phase} initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="show-type money-text text-[min(7vw,10vh)] leading-tight">
        {risk.playerName ? `${risk.playerName} is placing a wager…` : 'Who is the High Roller?'}
      </motion.p>
      <p className="text-[3vh] text-muted">The question appears once the wager is locked in.</p>
    </div>
  );
}

export function QuestionBody({ question, receivedAt, audio }) {
  const intro = useDoubleIntro(question, receivedAt);
  if (intro) return <CardBanner question={question} />;
  if (question.risk && question.risk.phase !== 'locked') return <RiskHold risk={question.risk} />;
  const { text, image, answer, answerRevealed, imageReveal, card, value, risk } = question;
  const info = CARD_INFO[card];
  const chip = card === 'double' ? `DOUBLE SCORE! Worth ${formatPoints(value)}`
    : card === 'steal' ? `STEAL! ${formatPoints(value)} from ${question.stealFrom ?? 'the leader'}`
    : card === 'risk' ? `HIGH ROLLER! ${risk?.playerName} wagers ${formatPoints(risk?.wager ?? 0)}` : null;
  return (
    <div className="flex h-full min-h-0 flex-col gap-[2vh]">
      {info && (
        <motion.p
          initial={{ scale: 0.3, rotate: -6, opacity: 0 }}
          animate={{ scale: 1, rotate: 0, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 300, damping: 14 }}
          className={`show-type shrink-0 self-center rounded-2xl px-[3vw] py-[0.5vh] text-[4vh] ${BANNER_LOOK[card]}`}
        >
          {chip}
        </motion.p>
      )}
      {question.audio && (
        <div className={`flex min-h-0 flex-col ${text || image ? 'flex-[2]' : 'flex-[3]'}`}>
          <AudioCard audio={question.audio} blocked={audio?.blocked} onEnable={audio?.enable} compact={Boolean(text && image)} />
        </div>
      )}
      {image && imageReveal ? (
        <RevealImage
          src={image}
          reveal={imageReveal}
          receivedAt={receivedAt}
          answerRevealed={answerRevealed}
          cue
          className={text ? 'flex-[3]' : 'flex-1'}
        />
      ) : (
        image && <img src={image} alt="" className={`min-h-0 w-full object-contain ${text ? 'flex-[3]' : 'flex-1'}`} />
      )}
      {text && (
        <div className="min-h-0 flex-[2]">
          <AutoFitText className="show-type" max={130}>{text}</AutoFitText>
        </div>
      )}
      {answerRevealed && (
        <motion.div
          initial={{ rotateX: 90, opacity: 0 }}
          animate={{ rotateX: 0, opacity: 1 }}
          transition={{ type: 'spring', stiffness: 260, damping: 20 }}
          className="h-[17%] min-h-16 shrink-0 rounded-2xl bg-money px-6 py-2 text-black"
        >
          <AutoFitText className="show-type" max={100}>{answer}</AutoFitText>
        </motion.div>
      )}
    </div>
  );
}

export default function BoardStage({ state }) {
  const { categories, values, question } = state.round;
  // Lives here, not in the question body: the clip must keep going when a buzz hides the question.
  const audio = useTileAudio(question?.audio, state.receivedAt, question?.clueId);
  return (
    <div className="relative h-full">
      <div
        className="grid h-full gap-[1vmin]"
        style={{
          gridTemplateColumns: `repeat(${categories.length || 1}, minmax(0, 1fr))`,
          gridTemplateRows: `minmax(0, 1.15fr) repeat(${values.length}, minmax(0, 1fr))`,
          gridAutoFlow: 'column',
        }}
      >
        {categories.map((category) => [
          <div key={category.id} className="min-h-0 rounded-xl border-b-4 border-money bg-spot/80 p-1.5">
            <AutoFitText className="show-type uppercase" max={52}>{category.title}</AutoFitText>
          </div>,
          ...category.clues.map((clue, row) => (
            <motion.div
              key={clue.id}
              layoutId={`tile-${clue.id}`}
              transition={spring}
              className={`min-h-0 p-1 ${clue.used ? 'rounded-xl border-2 border-edge/50 bg-black/25' : 'money-tile'}`}
            >
              {!clue.used && (
                <AutoFitText className="show-type money-text" max={90}>{formatPoints(values[row])}</AutoFitText>
              )}
            </motion.div>
          )),
        ])}
      </div>

      <AnimatePresence>
        {question && (
          <motion.div
            key={question.clueId}
            layoutId={`tile-${question.clueId}`}
            transition={spring}
            exit={{ opacity: 0, scale: 0.85 }}
            className="money-tile absolute inset-0 z-10 p-[2.5vmin]"
          >
            <motion.div
              className="flex h-full min-h-0 flex-col"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ delay: 0.28, duration: 0.25 }}
            >
              <p className="show-type money-text pb-[1vh] text-center text-[3.6vh]">
                {question.category}{question.risk && question.risk.phase !== 'locked' ? ' · High Roller' : ` for ${formatPoints(question.value)}`}
              </p>
              <div className="min-h-0 flex-1">
                {/* No exit animation here: hidden content must vanish at once. */}
                {question.text === undefined && !(question.risk && question.risk.phase !== 'locked') ? <BuzzTakeover state={state} /> : <QuestionBody question={question} receivedAt={state.receivedAt} audio={audio} />}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
