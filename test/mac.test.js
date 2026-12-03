import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createApp } from '../server/app.js';
import { createKeepAwake, locksImmediately, parseVolume, setMuted, setVolume, steppedLevel } from '../server/lib/mac.js';
import { listen, TEST_TOKEN } from './helpers.js';

const auth = { authorization: `Bearer ${TEST_TOKEN}`, 'content-type': 'application/json' };

// ---------- lib/mac.js ----------

test('parseVolume reads level and mute, and null when there is no software volume', () => {
  assert.deepEqual(parseVolume('output volume:81, input volume:27, alert volume:100, output muted:false'), { level: 81, muted: false });
  assert.deepEqual(parseVolume('output volume:0, input volume:27, alert volume:100, output muted:true'), { level: 0, muted: true });
  assert.equal(parseVolume('output volume:missing value, input volume:missing value, alert volume:100, output muted:missing value'), null);
});

test('steppedLevel moves in sixteenths like the volume keys and stays in range', () => {
  assert.equal(steppedLevel(81, -1), 75);
  assert.equal(steppedLevel(75, 1), 81);
  assert.equal(steppedLevel(50, 1), 56);
  assert.equal(steppedLevel(100, 1), 100);
  assert.equal(steppedLevel(3, -1), 0);
});

test('setVolume and setMuted pass values as arguments, never as script text', async () => {
  const calls = [];
  const exec = async (file, args) => calls.push([file, args]);
  await setVolume(42, { exec });
  await setMuted(true, { exec });
  assert.equal(calls[0][0], 'osascript');
  assert.equal(calls[0][1].at(-1), '42');
  assert.ok(!calls[0][1][1].includes('42'));
  assert.equal(calls[1][1].at(-1), 'true');
  await assert.rejects(setVolume(101, { exec }), RangeError);
  await assert.rejects(setVolume('5; do shell script "x"', { exec }), RangeError);
  await assert.rejects(setMuted('yes', { exec }), TypeError);
  assert.equal(calls.length, 2);
});

test('locksImmediately reads the screen lock delay', async () => {
  const say = (text) => async () => ({ stdout: '', stderr: text });
  assert.equal(await locksImmediately({ exec: say('2030-01-01 sysadminctl[1] screenLock delay is immediate') }), true);
  assert.equal(await locksImmediately({ exec: say('screenLock delay is 300 seconds') }), false);
  assert.equal(await locksImmediately({ exec: async () => Promise.reject(new Error('no')) }), false);
});

function fakeSpawn() {
  const spawned = [];
  const spawn = (file, args) => {
    const child = new EventEmitter();
    child.kill = () => child.emit('exit', 0);
    spawned.push({ file, args, child });
    return child;
  };
  return { spawn, spawned };
}

test('keep awake runs caffeinate tied to the server, with a time limit', () => {
  const { spawn, spawned } = fakeSpawn();
  const awake = createKeepAwake({ spawn, pid: 4242, capMs: 60 * 60 * 1000, clock: () => Date.parse('2030-01-01T10:00:00Z') });
  assert.deepEqual(awake.status(), { on: false, until: null });

  assert.deepEqual(awake.set(true), { on: true, until: '2030-01-01T11:00:00.000Z' });
  assert.deepEqual(spawned[0].file, 'caffeinate');
  assert.deepEqual(spawned[0].args, ['-i', '-w', '4242', '-t', '3600']);

  assert.deepEqual(awake.set(false), { on: false, until: null });
});

test('keep awake turns itself off when caffeinate ends', () => {
  const { spawn, spawned } = fakeSpawn();
  const awake = createKeepAwake({ spawn });
  awake.set(true);
  spawned[0].child.emit('exit', 0);
  assert.equal(awake.status().on, false);
});

// ---------- /api/mac ----------

function fakeMac() {
  const log = [];
  let volume = { level: 50, muted: false };
  return {
    log,
    readVolume: async () => volume,
    setVolume: async (level) => {
      log.push(['volume', level]);
      volume = { level, muted: false };
    },
    setMuted: async (muted) => {
      log.push(['muted', muted]);
      volume = { ...volume, muted };
    },
    steppedLevel,
    locksImmediately: async () => true,
    displayOff: async () => log.push(['displayOff']),
    sleepNow: async () => log.push(['sleep']),
    keepAwake: { status: () => ({ on: false, until: null }), set: (on) => ({ on, until: null }) },
  };
}

async function start(t, options) {
  const server = await listen(createApp({ token: TEST_TOKEN, ...options }));
  t.after(() => server.close());
  return server.url;
}

const post = (url, body) => fetch(url, { method: 'POST', headers: auth, body: body ? JSON.stringify(body) : undefined });

test('/api/mac needs the token for every control', async (t) => {
  const mac = fakeMac();
  const url = await start(t, { mac });
  for (const path of ['volume', 'awake', 'lock', 'sleep']) {
    assert.equal((await fetch(`${url}/api/mac/${path}`, { method: 'POST' })).status, 401, path);
  }
  assert.equal((await fetch(`${url}/api/mac`)).status, 401);
  assert.deepEqual(mac.log, []);
});

test('/api/mac reports volume, keep awake, lock and working Claude sessions', async (t) => {
  const url = await start(t, {
    mac: fakeMac(),
    listSessions: async () => [{ status: 'working' }, { status: 'idle' }],
  });
  const body = await (await fetch(`${url}/api/mac`, { headers: auth })).json();
  assert.deepEqual(body, { volume: { level: 50, muted: false }, awake: { on: false, until: null }, locks: true, claudeWorking: 1 });
});

test('/api/mac/volume steps, sets and mutes, and rejects anything else', async (t) => {
  const mac = fakeMac();
  const url = await start(t, { mac });
  assert.deepEqual(await (await post(`${url}/api/mac/volume`, { step: 1 })).json(), { volume: { level: 56, muted: false } });
  assert.deepEqual(await (await post(`${url}/api/mac/volume`, { level: 20 })).json(), { volume: { level: 20, muted: false } });
  assert.deepEqual(await (await post(`${url}/api/mac/volume`, { muted: true })).json(), { volume: { level: 20, muted: true } });
  for (const bad of [{ level: 101 }, { level: '20' }, { step: 5 }, {}]) {
    assert.equal((await post(`${url}/api/mac/volume`, bad)).status, 400, JSON.stringify(bad));
  }
  assert.deepEqual(mac.log, [['volume', 56], ['volume', 20], ['muted', true]]);
});

test('/api/mac/awake needs a true or false', async (t) => {
  const url = await start(t, { mac: fakeMac() });
  assert.deepEqual(await (await post(`${url}/api/mac/awake`, { on: true })).json(), { awake: { on: true, until: null } });
  assert.equal((await post(`${url}/api/mac/awake`, { on: 'yes' })).status, 400);
});

test('/api/mac/lock turns the display off', async (t) => {
  const mac = fakeMac();
  const url = await start(t, { mac });
  assert.equal((await post(`${url}/api/mac/lock`)).status, 204);
  assert.deepEqual(mac.log, [['displayOff']]);
});

test('/api/mac/sleep answers before the Mac sleeps', async (t) => {
  const mac = fakeMac();
  const url = await start(t, { mac });
  const res = await post(`${url}/api/mac/sleep`);
  assert.equal(res.status, 202);
  assert.deepEqual(mac.log, [], 'not asleep yet when the phone gets its answer');
  await new Promise((r) => setTimeout(r, 1_200));
  assert.deepEqual(mac.log, [['sleep']]);
});
