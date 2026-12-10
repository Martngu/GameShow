import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fadeVolume, createMusicPlayer, LOBBY_TRACK, MUSIC_VOLUME } from '../client/src/lib/music.js';
import { formatCountdown, idleRemaining } from '../client/src/lib/idle.js';

function fake({ blocked = false } = {}) {
  const clock = { t: 0, tick: null };
  const audio = {
    volume: 0, paused: true, loop: false, currentTime: 5,
    async play() { if (blocked) throw new Error('NotAllowedError'); this.paused = false; },
    pause() { this.paused = true; },
  };
  const player = createMusicPlayer({
    createAudio: () => audio,
    now: () => clock.t,
    every: (fn) => { clock.tick = fn; return () => { clock.tick = null; }; },
  });
  const advance = (ms) => { clock.t += ms; clock.tick?.(); };
  return { audio, player, advance, clock };
}

test('fadeVolume eases between the endpoints', () => {
  assert.equal(fadeVolume(0.4, 0, 0, 1000), 0.4);
  assert.equal(fadeVolume(0.4, 0, 1000, 1000), 0);
  assert.ok(Math.abs(fadeVolume(0.4, 0, 500, 1000) - 0.2) < 1e-9);
  assert.equal(fadeVolume(0, 1, 5, 0), 1);
});

test('play loops the track and fades in to the music volume', async () => {
  const { audio, player, advance } = fake();
  const started = player.play({ fadeMs: 1000 });
  await Promise.resolve();
  advance(500);
  assert.ok(audio.volume > 0 && audio.volume < MUSIC_VOLUME);
  advance(600);
  assert.equal(await started, true);
  assert.equal(audio.loop, true);
  assert.equal(audio.volume, MUSIC_VOLUME);
});

test('blocked autoplay resolves false so the page can show "Tap to enable music"', async () => {
  const { player } = fake({ blocked: true });
  assert.equal(await player.play(), false);
});

test('fadeOut lowers the volume gradually, then pauses and rewinds', async () => {
  const { audio, player, advance } = fake();
  const p = player.play({ fadeMs: 0 });
  await p;
  const out = player.fadeOut({ fadeMs: 1000 });
  advance(500);
  assert.ok(audio.volume > 0 && audio.volume < MUSIC_VOLUME);
  assert.equal(audio.paused, false, 'still audible mid-fade');
  advance(600);
  await out;
  assert.equal(audio.volume, 0);
  assert.equal(audio.paused, true);
  assert.equal(audio.currentTime, 0);
});

test('asking for music again during a fade-out cancels the pause', async () => {
  const { audio, player, advance } = fake();
  await player.play({ fadeMs: 0 });
  const out = player.fadeOut({ fadeMs: 1000 });
  advance(300);
  const back = player.play({ fadeMs: 500 });
  await Promise.resolve();
  advance(600);
  await Promise.all([out, back]);
  assert.equal(audio.paused, false);
  assert.equal(audio.volume, MUSIC_VOLUME);
});

test('the placeholder WAV exists, is valid 16-bit PCM of about 16 s, and is not silent', () => {
  assert.equal(LOBBY_TRACK, '/audio/lobby-loop.wav');
  const file = new URL('../public/audio/lobby-loop.wav', import.meta.url);
  assert.ok(existsSync(file));
  const b = readFileSync(file);
  assert.equal(b.toString('ascii', 0, 4), 'RIFF');
  assert.equal(b.toString('ascii', 8, 12), 'WAVE');
  assert.equal(b.readUInt16LE(20), 1);
  assert.equal(b.readUInt16LE(34), 16);
  const seconds = b.readUInt32LE(40) / 2 / b.readUInt32LE(24);
  assert.ok(seconds > 10 && seconds < 30, `duration ${seconds}`);
  let peak = 0;
  for (let i = 44; i < b.length - 1; i += 2) peak = Math.max(peak, Math.abs(b.readInt16LE(i)));
  assert.ok(peak > 3000 && peak < 32767, `peak ${peak}`);
  // Loop points: the first and last samples are quiet, so the loop does not click.
  assert.ok(Math.abs(b.readInt16LE(b.length - 2)) < 4000 && Math.abs(b.readInt16LE(44)) < 4000);
});

test('the server serves /audio and the dev proxy forwards it', () => {
  assert.match(readFileSync(new URL('../server/index.js', import.meta.url), 'utf8'), /app\.use\('\/audio', express\.static\(publicAudioDir/);
  assert.match(readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8'), /'\/audio': server/);
});

test('idle countdown counts down from when the warning arrived and formats as m:ss', () => {
  const warning = { remainingMs: 120_000, receivedAt: 1000 };
  assert.equal(idleRemaining(warning, 1000), 120_000);
  assert.equal(idleRemaining(warning, 61_000), 60_000);
  assert.equal(idleRemaining(warning, 999_999), 0);
  assert.equal(idleRemaining(null, 5), 0);
  assert.equal(formatCountdown(120_000), '2:00');
  assert.equal(formatCountdown(95_001), '1:36');
  assert.equal(formatCountdown(0), '0:00');
});

test('no user-facing "Mogul Night", "Meowtin Time" or local-network wording in client, server, deploy or README', async () => {
  const { readdirSync, statSync } = await import('node:fs');
  const { join } = await import('node:path');
  const root = new URL('..', import.meta.url).pathname;
  const files = [];
  const walk = (dir) => readdirSync(dir).forEach((n) => { const f = join(dir, n); statSync(f).isDirectory() ? walk(f) : files.push(f); });
  ['client', 'server', 'deploy'].forEach((d) => walk(join(root, d)));
  files.push(join(root, 'README.md'));
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    assert.doesNotMatch(text, /mogul night|meowtin|hotspot|wi-?fi/i, f);
  }
});
