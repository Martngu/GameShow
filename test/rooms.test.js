import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRoomManager, IDLE_MS, IDLE_WARNING_MS } from '../server/rooms.js';

const MIN = 60_000;
function setup() {
  const clock = { t: 1_000_000 };
  const rooms = createRoomManager({ now: () => clock.t, idleMs: 10 * MIN });
  const room = rooms.create({ ownerId: 'owner-1234' });
  return { clock, rooms, room };
}

test('defaults: rooms close after 1 idle hour and the host is warned 2 minutes earlier', () => {
  assert.equal(IDLE_MS, 60 * MIN);
  assert.equal(IDLE_WARNING_MS, 2 * MIN);
});

test('no warning before minute 8, one warning at minute 8 with the time left, never repeated', () => {
  const { clock, rooms, room } = setup();
  clock.t += 7 * MIN + 59_000;
  assert.deepEqual(rooms.sweep(), { warn: [], close: [] });
  clock.t += 1_000;
  assert.deepEqual(rooms.sweep(), { warn: [{ code: room.code, remainingMs: 2 * MIN }], close: [] });
  clock.t += 30_000;
  assert.deepEqual(rooms.sweep(), { warn: [], close: [] }, 'the same warning is not sent twice');
  assert.equal(rooms.idleWarning(room.code), 90_000);
});

test('the room closes at minute 10, and only then', () => {
  const { clock, rooms, room } = setup();
  clock.t += 10 * MIN - 1;
  assert.deepEqual(rooms.sweep().close, []);
  clock.t += 1;
  assert.deepEqual(rooms.sweep().close, [room.code]);
});

test('"Keep open" cancels the warning and restarts the idle clock; a new warning comes 8 minutes later', () => {
  const { clock, rooms, room } = setup();
  clock.t += 9 * MIN;
  rooms.sweep();
  assert.equal(rooms.keepOpen(room.code), true, 'reports that a warning was cancelled');
  assert.equal(rooms.idleWarning(room.code), null);
  clock.t += 9 * MIN; // would have closed without Keep open
  assert.deepEqual(rooms.sweep().close, []);
  assert.equal(rooms.sweep().warn.length, 0, 'already warned again at minute 8 of the new period');
  clock.t += 10 * MIN;
  assert.deepEqual(rooms.sweep().close, [room.code]);
});

test('ordinary activity (a buzz, a host click) also cancels the warning; touch is false when none was pending', () => {
  const { clock, rooms, room } = setup();
  assert.equal(rooms.touch(room.code), false);
  clock.t += 8 * MIN;
  assert.equal(rooms.sweep().warn.length, 1);
  assert.equal(rooms.touch(room.code), true);
  assert.equal(rooms.touch(room.code), false);
  assert.equal(rooms.touch('9999'), false, 'unknown room');
});

test('only the idle room is warned; a busy room is left alone', () => {
  const { clock, rooms, room } = setup();
  const busy = rooms.create({ ownerId: 'owner-5678' });
  clock.t += 5 * MIN;
  rooms.touch(busy.code);
  clock.t += 3 * MIN;
  assert.deepEqual(rooms.sweep().warn.map((w) => w.code), [room.code]);
});

test('the host can change the idle time; it is clamped and the default is one hour', () => {
  const clock = { t: 1_000_000 };
  const rooms = createRoomManager({ now: () => clock.t });
  const room = rooms.create({});
  assert.equal(rooms.idleMinutes(room.code), 60);
  assert.equal(rooms.setIdleMinutes(room.code, 30), 30);
  assert.equal(rooms.setIdleMinutes(room.code, 1), 5);
  assert.equal(rooms.setIdleMinutes(room.code, 99999), 720);
  assert.equal(rooms.setIdleMinutes(room.code, 'abc'), null);
  rooms.setIdleMinutes(room.code, 30);
  clock.t += 29 * MIN;
  assert.deepEqual(rooms.sweep().close, []);
  clock.t += MIN;
  assert.deepEqual(rooms.sweep().close, [room.code]);
});
