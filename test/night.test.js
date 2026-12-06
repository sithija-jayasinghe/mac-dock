import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inNightHours, isNight, nextChange, toggled } from '../public/js/nightTime.js';

const at = (day, hour, minute = 0) => new Date(2026, 11, day, hour, minute);

test('night hours run from 21:00 to 07:00', () => {
  assert.equal(inNightHours(at(6, 20, 59)), false);
  assert.equal(inNightHours(at(6, 21)), true);
  assert.equal(inNightHours(at(7, 3)), true);
  assert.equal(inNightHours(at(7, 7)), false);
  assert.equal(inNightHours(at(7, 12), 9, 17), true);
  assert.equal(inNightHours(at(7, 18), 9, 17), false);
});

test('nextChange is the next 21:00 or 07:00', () => {
  assert.deepEqual(nextChange(at(6, 12)), at(6, 21));
  assert.deepEqual(nextChange(at(6, 21)), at(7, 7));
  assert.deepEqual(nextChange(at(7, 2)), at(7, 7));
  assert.deepEqual(nextChange(at(31, 22)), new Date(2027, 0, 1, 7));
});

test('a tap overrides the schedule until the next change', () => {
  const noon = at(6, 12);
  const override = toggled(noon, null);
  assert.deepEqual(override, { on: true, until: at(6, 21).getTime() });
  assert.equal(isNight(at(6, 15), override), true);
  // At 21:00 the schedule takes over again, and it says night anyway.
  assert.equal(isNight(at(6, 21, 30), override), true);

  const late = at(6, 23);
  const off = toggled(late, null);
  assert.equal(isNight(at(7, 1), off), false, 'turned off for the rest of the night');
  assert.equal(isNight(at(8, 22), off), true, 'back on the next night');
});

test('a missing or broken override falls back to the schedule', () => {
  assert.equal(isNight(at(6, 22), null), true);
  assert.equal(isNight(at(6, 22), { on: 'yes', until: Infinity }), true);
  assert.equal(isNight(at(6, 12), { on: true, until: at(6, 11).getTime() }), false);
});
