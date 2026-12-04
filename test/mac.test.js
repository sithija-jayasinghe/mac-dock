import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { createApp } from '../server/app.js';
import { createKeepAwake, createMic, locksImmediately, parseMic, parseVolume, setMuted, setVolume, steppedLevel } from '../server/lib/mac.js';
import { parseShortcuts, runShortcut } from '../server/lib/shortcuts.js';
import { listen, TEST_TOKEN } from './helpers.js';

const auth = { authorization: `Bearer ${TEST_TOKEN}`, 'content-type': 'application/json' };

// ---------- lib/mac.js ----------

test('parseVolume reads level and mute, and null when there is no software volume', () => {
  assert.deepEqual(parseVolume('output volume:81, input volume:27, alert volume:100, output muted:false'), { level: 81, muted: false });
  assert.deepEqual(parseVolume('output volume:0, input volume:27, alert volume:100, output muted:true'), { level: 0, muted: true });
  assert.equal(parseVolume('output volume:missing value, input volume:missing value, alert volume:100, output muted:missing value'), null);
});

test('parseMic reads the input volume; 0 counts as muted', () => {
  assert.deepEqual(parseMic('output volume:81, input volume:27, alert volume:100, output muted:false'), { level: 27, muted: false });
  assert.deepEqual(parseMic('output volume:81, input volume:0, alert volume:100, output muted:false'), { level: 0, muted: true });
  assert.equal(parseMic('output volume:81, input volume:missing value, alert volume:100'), null);
});

test('createMic mutes to 0 and unmutes back to the level it had', async () => {
  let level = 27;
  const sets = [];
  const mic = createMic({ read: async () => ({ level, muted: level === 0 }), setLevel: async (l) => { sets.push(l); level = l; } });
  assert.deepEqual(await mic.set(true), { level: 0, muted: true });
  assert.deepEqual(await mic.set(true), { level: 0, muted: true }, 'muting twice keeps the saved level');
  assert.deepEqual(await mic.set(false), { level: 27, muted: false });
  assert.deepEqual(sets, [0, 0, 27]);
  await assert.rejects(mic.set('yes'), TypeError);
});

test('createMic unmutes to 70 when it never saw the mic on', async () => {
  let level = 0;
  const mic = createMic({ read: async () => ({ level, muted: level === 0 }), setLevel: async (l) => { level = l; } });
  assert.deepEqual(await mic.set(false), { level: 70, muted: false });
});

test('parseShortcuts validates ids and names', () => {
  assert.deepEqual(parseShortcuts([{ id: 'dark-mode', shortcut: ' Dark Mode ' }, { id: 'focus', label: 'Focus', shortcut: 'Do Not Disturb' }]), [
    { id: 'dark-mode', label: 'Dark Mode', shortcut: 'Dark Mode' },
    { id: 'focus', label: 'Focus', shortcut: 'Do Not Disturb' },
  ]);
  assert.throws(() => parseShortcuts({}), /must be an array/);
  assert.throws(() => parseShortcuts([{ id: 'Bad Id', shortcut: 'x' }]), /"id"/);
  assert.throws(() => parseShortcuts([{ id: 'a', shortcut: 'x' }, { id: 'a', shortcut: 'y' }]), /duplicate/);
  assert.throws(() => parseShortcuts([{ id: 'a', shortcut: '--help' }]), /"shortcut"/);
  assert.throws(() => parseShortcuts([{ id: 'a', shortcut: '' }]), /"shortcut"/);
});

test('runShortcut passes the name after "--"', async () => {
  const calls = [];
  await runShortcut('Dark Mode', { exec: async (file, args) => calls.push([file, args]) });
  assert.deepEqual(calls, [['shortcuts', ['run', '--', 'Dark Mode']]]);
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

function fakeMac({ installed = ['Dark Mode'] } = {}) {
  const log = [];
  let volume = { level: 50, muted: false };
  let mic = { level: 30, muted: false };
  return {
    log,
    mic: {
      status: async () => mic,
      set: async (muted) => {
        log.push(['mic', muted]);
        mic = { level: muted ? 0 : 30, muted };
        return mic;
      },
    },
    installedShortcuts: async () => new Set(installed),
    runShortcut: async (name) => log.push(['shortcut', name]),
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
  for (const path of ['volume', 'mic', 'awake', 'lock', 'sleep', 'shortcuts/dark-mode/run']) {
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
  assert.deepEqual(body, {
    volume: { level: 50, muted: false },
    mic: { level: 30, muted: false },
    shortcuts: [],
    awake: { on: false, until: null },
    locks: true,
    claudeWorking: 1,
  });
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

const SHORTCUTS = parseShortcuts([
  { id: 'dark-mode', label: 'Dark mode', shortcut: 'Dark Mode' },
  { id: 'focus', label: 'Do Not Disturb', shortcut: 'Do Not Disturb' },
]);

test('/api/mac/mic mutes and unmutes', async (t) => {
  const mac = fakeMac();
  const url = await start(t, { mac });
  assert.deepEqual(await (await post(`${url}/api/mac/mic`, { muted: true })).json(), { mic: { level: 0, muted: true } });
  assert.equal((await post(`${url}/api/mac/mic`, { muted: 'yes' })).status, 400);
  assert.deepEqual(mac.log, [['mic', true]]);
});

test('/api/mac lists shortcuts and marks the ones missing from the Shortcuts app', async (t) => {
  const url = await start(t, { mac: fakeMac(), shortcuts: SHORTCUTS });
  const body = await (await fetch(`${url}/api/mac`, { headers: auth })).json();
  assert.deepEqual(body.shortcuts, [
    { id: 'dark-mode', label: 'Dark mode', name: 'Dark Mode', ready: true },
    { id: 'focus', label: 'Do Not Disturb', name: 'Do Not Disturb', ready: false },
  ]);
});

test('/api/mac/shortcuts runs only listed shortcuts that exist', async (t) => {
  const mac = fakeMac();
  const url = await start(t, { mac, shortcuts: SHORTCUTS });
  assert.deepEqual(await (await post(`${url}/api/mac/shortcuts/dark-mode/run`)).json(), { ok: true, id: 'dark-mode' });
  const missing = await post(`${url}/api/mac/shortcuts/focus/run`);
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { error: 'shortcut_missing' });
  assert.equal((await post(`${url}/api/mac/shortcuts/Dark%20Mode/run`)).status, 404, 'a name is not an id');
  assert.deepEqual(mac.log, [['shortcut', 'Dark Mode']]);
});

test('/api/mac/shortcuts checks the Shortcuts app again before refusing', async (t) => {
  let now = 0;
  const installed = new Set();
  const mac = fakeMac();
  mac.installedShortcuts = async () => new Set(installed);
  const url = await start(t, { mac, shortcuts: SHORTCUTS, clock: () => now });
  await fetch(`${url}/api/mac`, { headers: auth });
  installed.add('Do Not Disturb'); // made on the Mac a moment later
  now += 5_000;
  assert.equal((await post(`${url}/api/mac/shortcuts/focus/run`)).status, 200);
});

test('/api/mac/shortcuts reports a shortcut that fails', async (t) => {
  const mac = fakeMac();
  mac.runShortcut = async () => {
    throw Object.assign(new Error('Command failed'), { stderr: 'Error: The shortcut stopped' });
  };
  const url = await start(t, { mac, shortcuts: SHORTCUTS });
  const res = await post(`${url}/api/mac/shortcuts/dark-mode/run`);
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { error: 'shortcut_failed' });
});
