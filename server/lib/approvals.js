import crypto from 'node:crypto';
import os from 'node:os';
import { runCommand } from './run.js';
import { projectOf } from './claude.js';

// Approving Claude Code permission requests from the phone.
//
// The PermissionRequest hook (scripts/claude-hook.js approve) asks the server to
// hold a request. When you've been away from the Mac for a while, the request is
// held for up to HOLD_MS so the phone can allow or deny it once. If you come back
// to the Mac, the phone doesn't answer in time, or anything goes wrong, the hook
// gets no decision and Claude Code asks in the terminal as usual.
//
// What a request wants to do (a command, a file path) is kept in memory only,
// while it waits, and never written to disk or the log.

// Tools that need an answer, not a yes or no; they stay in the terminal.
export const TERMINAL_ONLY = new Set(['AskUserQuestion', 'ExitPlanMode']);

// Longer than this and the phone couldn't show all of it, so it isn't held.
export const MAX_DETAIL = 1_000;

// The only parts of a request the phone shows; the hook sends just these.
export const DETAIL_FIELDS = ['command', 'file_path', 'notebook_path', 'url', 'query', 'pattern'];

function shortPath(p) {
  if (typeof p !== 'string' || !p) return null;
  const home = os.homedir();
  return p.startsWith(home + '/') ? `~${p.slice(home.length)}` : p;
}

function clip(text) {
  if (typeof text !== 'string' || !text.trim()) return null;
  const t = text.trim();
  return t.length > MAX_DETAIL ? null : t;
}

/**
 * What the phone shows for a request: the command, file, address or search, in
 * full. Null when there's nothing to show or it's too long to show whole; such
 * requests stay in the terminal, so the phone never approves what it can't see.
 */
export function describe(tool, input = {}) {
  if (!input || typeof input !== 'object') return null;
  switch (tool) {
    case 'Bash':
      return clip(input.command);
    case 'Edit':
    case 'MultiEdit':
    case 'Write':
    case 'Read':
      return clip(shortPath(input.file_path));
    case 'NotebookEdit':
      return clip(shortPath(input.notebook_path));
    case 'WebFetch':
      return clip(input.url);
    case 'WebSearch':
      return clip(input.query);
    case 'Glob':
    case 'Grep':
      return clip(input.pattern);
    default:
      return null;
  }
}

// "HIDIdleTime" = 162807652375  (nanoseconds since the last key press or mouse move)
export function parseIdle(text) {
  const match = /"HIDIdleTime" = (\d+)/.exec(text);
  return match ? Number(match[1]) / 1e9 : null;
}

export async function readIdleSeconds({ exec = runCommand } = {}) {
  const { stdout } = await exec('ioreg', ['-c', 'IOHIDSystem', '-d', '4', '-r'], { timeout: 3_000 });
  return parseIdle(stdout);
}

/**
 * Keeps the requests waiting for the phone.
 *   hold(request, signal) -> 'allow' | 'deny' | null (no decision: ask in the terminal)
 *   decide(id, decision)  -> true when it reached a waiting request
 *   list()                -> what the phone shows
 */
export function createApprovals({
  idle = () => readIdleSeconds(),
  clock = Date.now,
  holdMs = 5 * 60_000,
  awaySeconds = 30,
  backSeconds = 3,
  checkMs = 1_000,
  newId = () => crypto.randomBytes(16).toString('hex'),
} = {}) {
  const pending = new Map();

  async function idleSeconds() {
    try {
      return await idle();
    } catch {
      return null;
    }
  }

  async function hold({ session, cwd, tool, input }, signal) {
    if (typeof session !== 'string' || typeof tool !== 'string' || TERMINAL_ONLY.has(tool)) return null;
    if (signal?.aborted) return null;
    const detail = describe(tool, input);
    if (!detail) return null;
    // Only when you're away from the Mac; at the Mac, the terminal asks as usual.
    const away = await idleSeconds();
    if (!Number.isFinite(away) || away < awaySeconds) return null;

    const id = newId();
    const entry = {
      id,
      session: session.slice(0, 64),
      project: typeof cwd === 'string' ? projectOf(cwd) : null,
      tool: tool.slice(0, 80),
      detail,
      expiresAt: clock() + holdMs,
    };

    return new Promise((resolve) => {
      let timer;
      const finish = (decision) => {
        if (!pending.has(id)) return;
        pending.delete(id);
        clearTimeout(timer);
        signal?.removeEventListener('abort', onAbort);
        resolve(decision);
      };
      const onAbort = () => finish(null);
      entry.finish = finish;
      pending.set(id, entry);
      signal?.addEventListener('abort', onAbort);

      const check = async () => {
        if (!pending.has(id)) return;
        if (clock() >= entry.expiresAt) return finish(null);
        const now = await idleSeconds();
        // Back at the Mac: let the terminal ask instead.
        if (Number.isFinite(now) && now < backSeconds) return finish(null);
        timer = setTimeout(check, checkMs);
      };
      timer = setTimeout(check, checkMs);
    });
  }

  function decide(id, decision) {
    if (decision !== 'allow' && decision !== 'deny') return false;
    const entry = typeof id === 'string' ? pending.get(id) : undefined;
    if (!entry || clock() >= entry.expiresAt) return false;
    entry.finish(decision);
    return true;
  }

  function list() {
    const now = clock();
    return [...pending.values()]
      .filter((e) => e.expiresAt > now)
      .map(({ id, session, project, tool, detail, expiresAt }) => ({
        id,
        session,
        project,
        tool,
        detail,
        expiresAt: new Date(expiresAt).toISOString(),
      }));
  }

  return { hold, decide, list };
}
