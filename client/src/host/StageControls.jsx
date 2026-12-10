import Fold from '../components/Fold.jsx';

const CUES = [
  ['buzz', 'Buzz'],
  ['correct', 'Correct'],
  ['wrong', 'Wrong'],
  ['reveal', 'Reveal'],
  ['survey', 'Survey'],
  ['timeup', 'Time up'],
  ['fanfare', 'Fanfare'],
  ['open', 'Buzzers open'],
  ['double', 'Double score'],
  ['round', 'Round start'],
  ['join', 'Join'],
  ['booster', 'Booster'],
  ['steal', 'Steal'],
];

/** Host side of the test card: put it on the big screen, check every sound, reset the buzzers. */
export default function StageControls({ state, act }) {
  const on = Boolean(state.testCard);
  return (
    <Fold id="testcard" title="Test card" className={on ? '!border-money' : ''}>
      <div className="flex justify-end">
        <button className={`btn btn-sm ${on ? 'btn-on' : ''}`} onClick={() => act(on ? 'testcard.hide' : 'testcard.show')}>
          {on ? 'Hide test card' : 'Show on big screen'}
        </button>
      </div>
      {on ? (
        <>
          <p className="text-sm text-muted">
            Contestants can buzz as often as you like. Reset to clear the buzz order, then check each sound below.
          </p>
          <button className="btn w-full" onClick={() => act('testcard.reset')}>Reset buzzers for another try</button>
        </>
      ) : (
        <p className="text-sm text-muted">Check the picture, motion, sound and every buzzer on the big screen before you start.</p>
      )}
      <div className="grid grid-cols-3 gap-2" role="group" aria-label="Sound cues">
        {CUES.map(([cue, label]) => (
          <button key={cue} className="btn btn-sm" disabled={!on} onClick={() => act('testcard.sound', { cue })}>{label}</button>
        ))}
      </div>
    </Fold>
  );
}
