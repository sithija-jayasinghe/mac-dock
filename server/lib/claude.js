import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';

// The background service has no shell PATH, so look where Claude Code installs itself.
const CLAUDE_PATHS = [
  path.join(os.homedir(), '.local', 'bin', 'claude'),
  '/opt/homebrew/bin/claude',
  '/usr/local/bin/claude',
];

export function findClaude({ env = process.env, exists = fs.existsSync } = {}) {
  if (env.CLAUDE_PATH) return env.CLAUDE_PATH;
  return CLAUDE_PATHS.find((p) => exists(p)) ?? 'claude';
}

export class ClaudeError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/** Runs a command with stdin closed (Claude Code waits for stdin otherwise). */
export function runCommand(file, args, { timeout = 10_000, cwd = os.homedir() } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(file, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      return reject(err);
    }
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), timeout);
    child.stdout.on('data', (c) => (stdout += c));
    child.stderr.on('data', (c) => (stderr += c));
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else reject(Object.assign(new Error(stderr.trim() || `exit ${code}`), { code, stdout, stderr }));
    });
  });
}

// "/Users/me/projects/atlas" -> "atlas"; a Claude worktree names its repo:
// "/Users/me/projects/atlas/.claude/worktrees/brave-fox" -> "atlas".
export function projectOf(cwd) {
  if (!cwd) return null;
  const worktree = cwd.split('/.claude/worktrees/')[0];
  return path.basename(worktree) || null;
}

const STATUS = { busy: 'working', waiting: 'waiting', idle: 'idle' };

/** Parses `claude agents --json`: the open Claude Code sessions. */
export function parseSessions(json) {
  if (!Array.isArray(json)) return [];
  return json
    .filter((s) => s && typeof s.sessionId === 'string')
    .map((s) => ({
      id: s.sessionId,
      name: typeof s.name === 'string' && s.name.trim() ? s.name.trim() : null,
      project: projectOf(s.cwd),
      status: STATUS[s.status] ?? 'working',
      startedAt: Number.isFinite(s.startedAt) ? s.startedAt : null,
    }));
}

export async function listSessions({ claude = findClaude(), run = runCommand } = {}) {
  try {
    const { stdout } = await run(claude, ['agents', '--json'], { timeout: 10_000 });
    return parseSessions(JSON.parse(stdout));
  } catch (err) {
    if (err.code === 'ENOENT') throw new ClaudeError('claude_missing', 'Claude Code is not installed');
    throw new ClaudeError('claude_failed', err.message);
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "Nov 30 at 11:19pm (Asia/Colombo)" or "11:19pm (Asia/Colombo)" -> a Date in local time.
export function parseResetTime(text, now = new Date()) {
  const match = /^(?:([A-Z][a-z]{2}) (\d{1,2})(?: at |, ))?(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(text.trim());
  if (!match) return null;
  const [, mon, day, h, m = '0', ampm] = match;
  let hours = Number(h) % 12;
  if (ampm.toLowerCase() === 'pm') hours += 12;
  const date = new Date(now);
  if (mon) {
    const month = MONTHS.indexOf(mon);
    if (month < 0) return null;
    date.setMonth(month, Number(day));
  }
  date.setHours(hours, Number(m), 0, 0);
  // A reset is always ahead; a date that looks past belongs to the next day or year.
  if (date < now) {
    if (mon) date.setFullYear(date.getFullYear() + 1);
    else date.setDate(date.getDate() + 1);
  }
  // Usage windows reset within a week; anything further out is a reset that just passed.
  return date - now > 8 * 24 * 60 * 60 * 1000 ? null : date;
}

/**
 * Parses the text of Claude Code's /usage command, e.g.
 *   Current session: 39% used · resets Nov 30 at 11:19pm (Asia/Colombo)
 *   Current week (all models): 62% used · resets Dec 3 at 7:29pm (Asia/Colombo)
 */
export function parseUsage(text, now = new Date()) {
  const windows = {};
  for (const line of String(text).split('\n')) {
    const match = /^\s*Current (session|week)( \(([^)]+)\))?:\s*(\d{1,3})% used(?:\s*·\s*resets (.+))?$/i.exec(line);
    if (!match) continue;
    const [, kind, , scope, percent, resets] = match;
    const key = kind.toLowerCase() === 'session' ? 'session' : scope && !/all models/i.test(scope) ? null : 'week';
    if (!key || windows[key]) continue;
    const resetsAt = resets ? parseResetTime(resets, now) : null;
    windows[key] = { percent: Math.min(100, Number(percent)), resetsAt: resetsAt ? resetsAt.toISOString() : null };
  }
  return windows.session || windows.week ? windows : null;
}

export async function readUsage({ claude = findClaude(), run = runCommand, now = () => new Date() } = {}) {
  let stdout;
  try {
    // /usage is answered locally (no tokens). Hooks are switched off for this call so the
    // check doesn't trigger anyone's SessionStart/SessionEnd hooks, and nothing is saved.
    ({ stdout } = await run(
      claude,
      ['-p', '/usage', '--output-format', 'json', '--no-session-persistence', '--settings', '{"disableAllHooks":true}'],
      { timeout: 30_000, cwd: os.tmpdir() },
    ));
  } catch (err) {
    if (err.code === 'ENOENT') throw new ClaudeError('claude_missing', 'Claude Code is not installed');
    throw new ClaudeError('claude_failed', err.message);
  }
  const result = JSON.parse(stdout);
  return parseUsage(result.result ?? '', now());
}
