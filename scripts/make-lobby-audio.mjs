// Generates public/audio/lobby-loop.wav: a gentle 16-second placeholder loop (mono, 16-bit, 22.05 kHz).
// Run once with: node scripts/make-lobby-audio.mjs   (needs no packages)
// Replace the WAV with your own track any time; keep the file name, or change LOBBY_TRACK in client/src/lib/music.js.
// Notes ring across the loop point (wrap-around mixing), so the loop has no click or gap.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const RATE = 22050;
const BARS = 8;
const BAR = 2; // seconds per bar (120 BPM, 4 beats)
const N = RATE * BAR * BARS;
const mix = new Float32Array(N);

const hz = (midi) => 440 * 2 ** ((midi - 69) / 12);
/** Adds a note starting at `at` seconds. Samples past the end wrap to the start of the loop. */
function note({ at, midi, length, level, attack = 0.01, decay = 3, partials = [[1, 1]], wobble = 0 }) {
  const start = Math.round(at * RATE);
  const count = Math.round(length * RATE);
  const f = hz(midi);
  for (let i = 0; i < count; i++) {
    const t = i / RATE;
    const env = Math.min(1, t / attack) * Math.exp(-decay * t) * Math.min(1, (length - t) / 0.08);
    let s = 0;
    for (const [mult, amp] of partials) s += amp * Math.sin(2 * Math.PI * f * mult * t + wobble * Math.sin(2 * Math.PI * 5 * t));
    mix[(start + i) % N] += s * env * level;
  }
}

// C  Am  F  G  (twice). Root, third, fifth as MIDI notes.
const chords = [
  [48, 52, 55], [45, 48, 52], [41, 45, 48], [43, 47, 50],
  [48, 52, 55], [45, 48, 52], [41, 45, 48], [43, 47, 50],
];
chords.forEach((chord, bar) => {
  const t0 = bar * BAR;
  // Soft pad, longer than the bar so neighbouring chords overlap.
  for (const m of chord) note({ at: t0, midi: m + 12, length: BAR + 0.7, level: 0.07, attack: 0.5, decay: 0.15, partials: [[1, 1], [2, 0.2]], wobble: 0.4 });
  // Bass on beats 1 and 3.
  note({ at: t0, midi: chord[0] - 12, length: 0.9, level: 0.2, decay: 2.6 });
  note({ at: t0 + 1, midi: chord[0] - 12, length: 0.8, level: 0.14, decay: 3 });
  // Plucked arpeggio in eighth notes.
  const pattern = [0, 1, 2, 1, 2, 1, 0, 1];
  pattern.forEach((idx, i) => {
    note({ at: t0 + i * 0.25, midi: chord[idx] + 24, length: 0.7, level: 0.16, attack: 0.004, decay: 5.5, partials: [[1, 1], [2, 0.35], [3, 0.1]] });
  });
});
// A little bell sparkle at the end of each four-bar phrase.
for (const t of [7.0, 7.25, 7.5, 15.0, 15.25, 15.5]) note({ at: t, midi: 96, length: 1.2, level: 0.05, decay: 3.5, partials: [[1, 1], [2.76, 0.3]] });

// Normalise to a calm peak so the player's volume control has headroom.
let peak = 0;
for (const v of mix) peak = Math.max(peak, Math.abs(v));
const gain = 0.6 / peak;
const pcm = Buffer.alloc(N * 2);
for (let i = 0; i < N; i++) pcm.writeInt16LE(Math.round(Math.max(-1, Math.min(1, mix[i] * gain)) * 32767), i * 2);

const header = Buffer.alloc(44);
header.write('RIFF', 0);
header.writeUInt32LE(36 + pcm.length, 4);
header.write('WAVE', 8);
header.write('fmt ', 12);
header.writeUInt32LE(16, 16);
header.writeUInt16LE(1, 20); // PCM
header.writeUInt16LE(1, 22); // mono
header.writeUInt32LE(RATE, 24);
header.writeUInt32LE(RATE * 2, 28);
header.writeUInt16LE(2, 32);
header.writeUInt16LE(16, 34);
header.write('data', 36);
header.writeUInt32LE(pcm.length, 40);

const out = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'public', 'audio', 'lobby-loop.wav');
mkdirSync(path.dirname(out), { recursive: true });
writeFileSync(out, Buffer.concat([header, pcm]));
console.log(`Wrote ${out} (${(pcm.length / 1024).toFixed(0)} KB, ${(N / RATE).toFixed(0)} s)`);
