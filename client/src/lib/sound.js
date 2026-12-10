// Every sound is synthesised with the Web Audio API: no audio files.
let context = null;
let master = null;

/** Must be called from a tap or click: browsers block audio before that. */
export function enableSound() {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if (!Audio) return false;
  if (!context) {
    context = new Audio();
    const limiter = context.createDynamicsCompressor();
    limiter.connect(context.destination);
    master = context.createGain();
    master.gain.value = 0.7;
    master.connect(limiter);
  }
  context.resume();
  return true;
}

function tone({ freq, to, at = 0, length = 0.2, type = 'sine', level = 0.3 }) {
  const start = context.currentTime + at;
  const osc = context.createOscillator();
  const gain = context.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, start);
  if (to) osc.frequency.exponentialRampToValueAtTime(to, start + length);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(level, start + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(master);
  osc.start(start);
  osc.stop(start + length + 0.05);
}

const notes = (list, spacing, options) =>
  list.forEach((freq, i) => tone({ freq, at: i * spacing, ...options }));

const cues = {
  buzz: () => {
    tone({ freq: 196, length: 0.55, type: 'sawtooth', level: 0.35 });
    tone({ freq: 233, length: 0.55, type: 'square', level: 0.2 });
    tone({ freq: 880, to: 440, length: 0.18, type: 'triangle', level: 0.3 });
  },
  wrong: () => {
    tone({ freq: 140, length: 0.28, type: 'sawtooth', level: 0.4 });
    tone({ freq: 104, at: 0.3, length: 0.55, type: 'sawtooth', level: 0.4 });
  },
  correct: () => notes([523, 659, 784, 1047], 0.09, { length: 0.35, type: 'triangle' }),
  reveal: () => {
    notes([784, 988, 1175, 1568], 0.07, { length: 0.9, level: 0.2 });
    tone({ freq: 392, length: 0.9, level: 0.15 });
  },
  survey: () => notes([1319, 1760], 0.11, { length: 0.45, level: 0.28 }),
  duplicate: () => notes([220, 220], 0.16, { length: 0.12, type: 'square', level: 0.3 }),
  tick: () => tone({ freq: 1500, to: 900, length: 0.05, type: 'square', level: 0.12 }),
  timeup: () => notes([330, 262, 196], 0.18, { length: 0.4, type: 'square', level: 0.25 }),
  fanfare: () => {
    notes([523, 523, 523, 784], 0.13, { length: 0.25, type: 'sawtooth', level: 0.18 });
    [523, 659, 784, 1047].forEach((freq) => tone({ freq, at: 0.6, length: 1.3, type: 'triangle', level: 0.2 }));
  },
  open: () => tone({ freq: 180, to: 720, length: 0.35, type: 'triangle', level: 0.25 }),
  round: () => {
    tone({ freq: 90, to: 360, length: 0.6, type: 'sawtooth', level: 0.2 });
    notes([392, 587, 784], 0.1, { length: 0.5, type: 'triangle', level: 0.2 });
  },
  double: () => {
    // Hype: rising airhorn-style stabs, a low hit and a sparkle run.
    tone({ freq: 110, to: 55, length: 0.5, type: 'sine', level: 0.5 });
    [0, 0.14, 0.28].forEach((at) => {
      tone({ freq: 466, at, length: 0.12, type: 'sawtooth', level: 0.22 });
      tone({ freq: 587, at, length: 0.12, type: 'sawtooth', level: 0.18 });
    });
    tone({ freq: 466, at: 0.45, to: 932, length: 0.9, type: 'sawtooth', level: 0.24 });
    tone({ freq: 587, at: 0.45, to: 1175, length: 0.9, type: 'sawtooth', level: 0.18 });
    notes([1047, 1319, 1568, 2093, 2637], 0.07, { length: 0.4, level: 0.16, type: 'triangle' });
  },
  join: () => notes([660, 990], 0.08, { length: 0.15, level: 0.2 }),
  booster: () => tone({ freq: 400, to: 1600, length: 0.3, type: 'square', level: 0.1 }),
  steal: () => tone({ freq: 1200, to: 200, length: 0.5, type: 'sawtooth', level: 0.2 }),
};

export function playSound(name) {
  if (context?.state === 'running') cues[name]?.();
}
