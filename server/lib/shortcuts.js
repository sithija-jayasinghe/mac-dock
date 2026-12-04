import fs from 'node:fs';
import { runCommand } from './run.js';

const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,39}$/;

/**
 * Validates shortcuts.json: the Apple Shortcuts the phone may run, by id.
 * The phone only ever sends an id; the shortcut name comes from this list.
 */
export function parseShortcuts(list) {
  if (!Array.isArray(list)) throw new Error('shortcuts.json must be an array');
  const seen = new Set();
  return list.map((entry, i) => {
    const where = `shortcuts.json entry ${i}`;
    const { id, label, shortcut } = entry ?? {};
    if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
      throw new Error(`${where}: "id" must be lowercase letters, digits or dashes`);
    }
    if (seen.has(id)) throw new Error(`${where}: duplicate id "${id}"`);
    seen.add(id);
    if (typeof shortcut !== 'string' || !shortcut.trim() || shortcut.startsWith('-') || shortcut.includes('\0')) {
      throw new Error(`${where}: "shortcut" must be the name of a shortcut in the Shortcuts app`);
    }
    const name = typeof label === 'string' && label.trim() ? label.trim() : shortcut.trim();
    return Object.freeze({ id, label: name, shortcut: shortcut.trim() });
  });
}

/** shortcuts.json is optional; without it the Mac screen shows no shortcuts. */
export function loadShortcuts(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  return parseShortcuts(JSON.parse(raw));
}

/** Names of the shortcuts in the Shortcuts app, so missing ones can show as not set up. */
export async function installedShortcuts({ exec = runCommand } = {}) {
  const { stdout } = await exec('shortcuts', ['list'], { timeout: 10_000 });
  return new Set(stdout.split('\n').map((line) => line.trim()).filter(Boolean));
}

export async function runShortcut(name, { exec = runCommand } = {}) {
  // "--" so a name can never be read as an option.
  // A shortcut that waits for input on the Mac would never finish, so give up after 30 seconds.
  await exec('shortcuts', ['run', '--', name], { timeout: 30_000 });
}
