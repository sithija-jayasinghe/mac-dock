import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { parsePmset } from '../server/lib/battery.js';
import { listen, TEST_TOKEN } from './helpers.js';

const auth = { authorization: `Bearer ${TEST_TOKEN}` };

test('parsePmset reads a discharging battery', () => {
  const out = "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1234)\t59%; discharging; 7:21 remaining present: true\n";
  assert.deepEqual(parsePmset(out), {
    percent: 59,
    charging: false,
    pluggedIn: false,
    state: 'discharging',
    minutesRemaining: 441,
  });
});

test('parsePmset reads a charging battery on AC', () => {
  const out = "Now drawing from 'AC Power'\n -InternalBattery-0 (id=1234)\t82%; charging; 0:45 remaining present: true\n";
  const battery = parsePmset(out);
  assert.equal(battery.percent, 82);
  assert.equal(battery.charging, true);
  assert.equal(battery.pluggedIn, true);
  assert.equal(battery.minutesRemaining, 45);
});

test('parsePmset handles a full battery and no estimate', () => {
  const out = "Now drawing from 'AC Power'\n -InternalBattery-0 (id=1234)\t100%; charged; 0:00 remaining present: true\n";
  assert.deepEqual(parsePmset(out), {
    percent: 100,
    charging: false,
    pluggedIn: true,
    state: 'charged',
    minutesRemaining: 0,
  });
  const calc = "Now drawing from 'Battery Power'\n -InternalBattery-0 (id=1)\t40%; discharging; (no estimate) present: true\n";
  assert.equal(parsePmset(calc).minutesRemaining, null);
});

test('parsePmset returns null on a Mac without a battery', () => {
  assert.equal(parsePmset("Now drawing from 'AC Power'\n"), null);
});

async function start(t, options) {
  const server = await listen(createApp({ token: TEST_TOKEN, ...options }));
  t.after(() => server.close());
  return server;
}

test('GET /api/status returns time and battery', async (t) => {
  const battery = { percent: 59, charging: false, pluggedIn: false, state: 'discharging', minutesRemaining: 441 };
  const { url } = await start(t, { readBattery: async () => battery, now: () => new Date('2030-01-15T10:00:00Z') });
  const res = await fetch(`${url}/api/status`, { headers: auth });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await res.json(), { online: true, time: '2030-01-15T10:00:00.000Z', battery });
});

test('status still answers when the battery cannot be read', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { url } = await start(t, {
    readBattery: async () => {
      throw new Error('pmset failed');
    },
  });
  const body = await (await fetch(`${url}/api/status`, { headers: auth })).json();
  assert.equal(body.online, true);
  assert.equal(body.battery, null);
});

test('status API needs the token', async (t) => {
  const { url } = await start(t, {});
  assert.equal((await fetch(`${url}/api/status`)).status, 401);
});
