import { execFile, spawn as spawnChild } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

// Every command here is fixed. Values from the phone are validated numbers or
// booleans and reach AppleScript only as arguments, never as script text.

// "output volume:81, input volume:27, alert volume:100, output muted:false"
export function parseVolume(text) {
  const level = /output volume:(\d+)/.exec(text);
  const muted = /output muted:(true|false)/.exec(text);
  // Some outputs (HDMI, some USB devices) have no software volume: "missing value".
  if (!level) return null;
  return { level: Math.min(100, Number(level[1])), muted: muted?.[1] === 'true' };
}

export async function readVolume({ exec = run } = {}) {
  const { stdout } = await exec('osascript', ['-e', 'get volume settings'], { timeout: 5_000 });
  return parseVolume(stdout);
}

// The Mac's own volume keys move in sixteenths (6.25%).
const STEP = 100 / 16;

export function steppedLevel(level, direction) {
  const next = Math.round(level / STEP + Math.sign(direction)) * STEP;
  return Math.max(0, Math.min(100, Math.round(next)));
}

export async function setVolume(level, { exec = run } = {}) {
  if (!Number.isInteger(level) || level < 0 || level > 100) throw new RangeError('level must be 0-100');
  await exec('osascript', ['-e', 'on run argv\nset volume output volume (item 1 of argv as integer) without output muted\nend run', String(level)], {
    timeout: 5_000,
  });
}

export async function setMuted(muted, { exec = run } = {}) {
  if (typeof muted !== 'boolean') throw new TypeError('muted must be true or false');
  await exec('osascript', ['-e', 'on run argv\nset volume output muted ((item 1 of argv) is "true")\nend run', String(muted)], {
    timeout: 5_000,
  });
}

/** True when the Mac asks for the password as soon as the display sleeps. */
export async function locksImmediately({ exec = run } = {}) {
  try {
    const { stdout, stderr } = await exec('sysadminctl', ['-screenLock', 'status'], { timeout: 5_000 });
    return /screenLock delay is immediate/.test(`${stdout}\n${stderr}`);
  } catch {
    return false;
  }
}

export async function displayOff({ exec = run } = {}) {
  await exec('pmset', ['displaysleepnow'], { timeout: 5_000 });
}

export async function sleepNow({ exec = run } = {}) {
  await exec('pmset', ['sleepnow'], { timeout: 5_000 });
}

/**
 * Keeps the Mac from idle sleep with `caffeinate` for up to `capMs`. caffeinate
 * also watches the server's pid, so it ends if mac-dock stops.
 */
export function createKeepAwake({ spawn = spawnChild, pid = process.pid, capMs = 2 * 60 * 60 * 1000, clock = Date.now } = {}) {
  let child = null;
  let until = null;

  function stop() {
    if (child) child.kill('SIGTERM');
    child = null;
    until = null;
  }

  return {
    status() {
      return { on: Boolean(child), until: until ? new Date(until).toISOString() : null };
    },
    set(on) {
      stop();
      if (on) {
        const proc = spawn('caffeinate', ['-i', '-w', String(pid), '-t', String(Math.round(capMs / 1000))], { stdio: 'ignore' });
        child = proc;
        until = clock() + capMs;
        const clear = () => {
          if (child === proc) {
            child = null;
            until = null;
          }
        };
        proc.on('exit', clear);
        proc.on('error', clear);
      }
      return this.status();
    },
  };
}
