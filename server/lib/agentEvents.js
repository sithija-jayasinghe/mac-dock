import fs from 'node:fs/promises';
import { projectOf } from './claude.js';

// Hook events the Agent screen uses; anything else is dropped by the hook.
const EVENTS = new Set([
  'UserPromptSubmit',
  'PermissionRequest',
  'Notification',
  'PostToolUse',
  'Stop',
  'SessionStart',
  'SessionEnd',
]);

const clean = (value, max = 80) => (typeof value === 'string' && value ? value.slice(0, max) : undefined);

/**
 * Turns a Claude Code hook payload into the small record mac-dock keeps:
 * time, event, session id, project folder name, tool name, notification type.
 * Prompts, tool inputs, messages and paths are never kept.
 */
export function toEvent(input, t) {
  const e = input?.hook_event_name;
  if (!EVENTS.has(e) || typeof input.session_id !== 'string') return null;
  if (e === 'Notification' && input.notification_type !== 'permission_prompt') return null;
  const event = { t, e, s: clean(input.session_id, 64), p: clean(projectOf(input.cwd)) };
  if (e === 'PermissionRequest') event.tool = clean(input.tool_name, 40);
  return event;
}

export function parseEvents(text) {
  const events = [];
  for (const line of String(text).split('\n')) {
    if (!line) continue;
    try {
      const event = JSON.parse(line);
      if (Number.isFinite(event?.t) && typeof event.e === 'string' && typeof event.s === 'string') events.push(event);
    } catch {
      // A half-written line; skip it.
    }
  }
  return events.sort((a, b) => a.t - b.t);
}

export async function readEvents(file) {
  try {
    return { installed: true, events: parseEvents(await fs.readFile(file, 'utf8')) };
  } catch (err) {
    if (err.code === 'ENOENT') return { installed: false, events: [] };
    throw err;
  }
}

const HOUR = 60 * 60 * 1000;
export const LONG_RUN_MS = 20 * 60 * 1000;
const NEEDS_MAX_AGE = 6 * HOUR;
const FINISHED_MAX_AGE = 12 * HOUR;
const FINISHED_MAX = 6;

/**
 * Combines the open sessions (from `claude agents --json`) with the hook events:
 * who needs an approval, how long each turn has been running, what finished.
 */
export function agentState({ sessions, events, now }) {
  const byId = new Map();
  const get = (id) => {
    if (!byId.has(id)) byId.set(id, { id, project: null, turnStart: null, needs: null, ended: false });
    return byId.get(id);
  };
  const finished = [];

  for (const e of events) {
    const s = get(e.s);
    if (e.p) s.project = e.p;
    switch (e.e) {
      case 'SessionStart':
        s.ended = false;
        break;
      case 'UserPromptSubmit':
        s.turnStart = e.t;
        s.needs = null;
        s.ended = false;
        break;
      case 'PermissionRequest':
        s.needs = { tool: e.tool ?? null, since: e.t };
        break;
      case 'Notification':
        s.needs ??= { tool: null, since: e.t };
        break;
      case 'PostToolUse':
        s.needs = null;
        break;
      case 'Stop':
        finished.push({ id: e.s, project: s.project, at: e.t, took: s.turnStart ? e.t - s.turnStart : null });
        s.needs = null;
        s.turnStart = null;
        break;
      case 'SessionEnd':
        s.needs = null;
        s.turnStart = null;
        s.ended = true;
        break;
    }
  }

  const live = sessions ?? [];
  const liveIds = new Set(live.map((s) => s.id));
  const nameOf = (id) => live.find((s) => s.id === id)?.name ?? null;
  // The session's own folder names the project; a hook's cwd may be wherever the turn ended.
  const projectFor = (id, fallback) => live.find((s) => s.id === id)?.project ?? fallback;

  const needsYou = [...byId.values()]
    .filter((s) => s.needs && !s.ended && now - s.needs.since < NEEDS_MAX_AGE)
    // When the session list is known, a session that closed can't be waiting.
    .filter((s) => !sessions || liveIds.has(s.id))
    .map((s) => ({ id: s.id, project: projectFor(s.id, s.project), name: nameOf(s.id), tool: s.needs.tool, since: s.needs.since }))
    .sort((a, b) => a.since - b.since);
  const waiting = new Set(needsYou.map((n) => n.id));

  const list = sessions
    ? live
        .map((s) => {
          const known = byId.get(s.id);
          const status = waiting.has(s.id) ? 'waiting' : s.status;
          const since = status === 'working' ? (known?.turnStart ?? null) : null;
          return {
            id: s.id,
            name: s.name,
            project: s.project ?? known?.project ?? null,
            status,
            since,
            long: since !== null && now - since >= LONG_RUN_MS,
          };
        })
        .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status] || (a.project ?? '').localeCompare(b.project ?? ''))
    : null;

  const recent = finished
    .filter((f) => now - f.at < FINISHED_MAX_AGE)
    .reverse()
    .slice(0, FINISHED_MAX)
    .map((f) => ({ ...f, project: projectFor(f.id, f.project), name: nameOf(f.id) }));

  return { needsYou, sessions: list, finished: recent };
}

const STATUS_ORDER = { waiting: 0, working: 1, idle: 2 };
