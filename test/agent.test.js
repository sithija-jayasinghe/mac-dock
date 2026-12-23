import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { agentState, parseEvents, toEvent } from '../server/lib/agentEvents.js';
import { findClaude, parseResetTime, parseSessions, parseUsage, projectOf } from '../server/lib/claude.js';
import { addHooks, hookCommand, removeHooks } from '../scripts/agent-hooks.js';
import { listen, TEST_TOKEN } from './helpers.js';

const auth = { authorization: `Bearer ${TEST_TOKEN}` };
const MIN = 60_000;

// ---------- claude.js ----------

test('findClaude prefers CLAUDE_PATH, then the install folders', () => {
  assert.equal(findClaude({ env: { CLAUDE_PATH: '/x/claude' }, exists: () => true }), '/x/claude');
  assert.match(findClaude({ env: {}, exists: (p) => p.endsWith('/.local/bin/claude') }), /\.local\/bin\/claude$/);
  assert.equal(findClaude({ env: {}, exists: () => false }), 'claude');
});

test('projectOf names the folder, and the repo for a Claude worktree', () => {
  assert.equal(projectOf('/Users/me/projects/widgets'), 'widgets');
  assert.equal(projectOf('/Users/me/projects/widgets/.claude/worktrees/brave-fox'), 'widgets');
  assert.equal(projectOf(undefined), null);
});

test('parseSessions keeps only safe fields and maps the status', () => {
  const sessions = parseSessions([
    { sessionId: 's1', name: ' Add login ', cwd: '/u/p/widgets', status: 'busy', startedAt: 5, pid: 1, kind: 'interactive' },
    { sessionId: 's2', name: '', cwd: '/u/p/api', status: 'idle' },
    { sessionId: 's3', cwd: '/u/p/api', status: 'waiting' },
    { name: 'no id' },
  ]);
  assert.deepEqual(sessions, [
    { id: 's1', name: 'Add login', project: 'widgets', status: 'working', startedAt: 5 },
    { id: 's2', name: null, project: 'api', status: 'idle', startedAt: null },
    { id: 's3', name: null, project: 'api', status: 'waiting', startedAt: null },
  ]);
  assert.deepEqual(parseSessions({}), []);
});

test('parseResetTime reads dated and same-day reset times, always in the future', () => {
  const now = new Date(2030, 10, 30, 20, 0); // 30 Nov 2030, 20:00 local
  assert.deepEqual(parseResetTime('Nov 30 at 11:19pm (Europe/London)', now), new Date(2030, 10, 30, 23, 19));
  assert.deepEqual(parseResetTime('Dec 3 at 7:29pm (Europe/London)', now), new Date(2030, 11, 3, 19, 29));
  assert.deepEqual(parseResetTime('Dec 1, 9am (Europe/London)', now), new Date(2030, 11, 1, 9, 0));
  assert.deepEqual(parseResetTime('1:05am (Europe/London)', now), new Date(2030, 11, 1, 1, 5));
  assert.equal(parseResetTime('soon', now), null);
  // A dated reset that just passed is not pushed a year ahead.
  assert.equal(parseResetTime('Nov 30 at 7:30pm (Europe/London)', now), null);
});

test('parseUsage reads the session and all-models week lines', () => {
  const now = new Date(2030, 10, 30, 20, 0);
  const text = [
    'Current session: 39% used · resets Nov 30 at 11:19pm (Europe/London)',
    'Current week (all models): 62% used · resets Dec 3 at 7:29pm (Europe/London)',
    'Current week (Sonnet only): 10% used · resets Dec 3 at 7:29pm (Europe/London)',
  ].join('\n');
  assert.deepEqual(parseUsage(text, now), {
    session: { percent: 39, resetsAt: new Date(2030, 10, 30, 23, 19).toISOString() },
    week: { percent: 62, resetsAt: new Date(2030, 11, 3, 19, 29).toISOString() },
  });
  assert.equal(parseUsage('Usage is not available for this account', now), null);
});

// ---------- agentEvents.js ----------

test('toEvent keeps only the event, session, project and tool; never prompts or inputs', () => {
  const base = { session_id: 's1', cwd: '/u/p/widgets', transcript_path: '/secret/path.jsonl' };
  assert.deepEqual(toEvent({ ...base, hook_event_name: 'UserPromptSubmit', prompt: 'private words' }, 10), {
    t: 10,
    e: 'UserPromptSubmit',
    s: 's1',
    p: 'widgets',
  });
  assert.deepEqual(
    toEvent({ ...base, hook_event_name: 'PermissionRequest', tool_name: 'Bash', tool_input: { command: 'rm -rf x' } }, 11),
    { t: 11, e: 'PermissionRequest', s: 's1', p: 'widgets', tool: 'Bash' },
  );
  assert.equal(toEvent({ ...base, hook_event_name: 'PreToolUse' }, 12), null);
  assert.equal(toEvent({ ...base, hook_event_name: 'Notification', notification_type: 'idle_prompt' }, 13), null);
  assert.ok(toEvent({ ...base, hook_event_name: 'Notification', notification_type: 'permission_prompt' }, 14));
  assert.equal(toEvent({ hook_event_name: 'Stop' }, 15), null);
});

test('parseEvents skips broken lines and sorts by time', () => {
  const text = '{"t":2,"e":"Stop","s":"a"}\n{"t":1,"e":"UserPromptSubmit","s":"a"}\n{"t":3,"e":\n\n';
  assert.deepEqual(
    parseEvents(text).map((e) => e.t),
    [1, 2],
  );
});

const ev = (t, e, s = 'a', extra = {}) => ({ t, e, s, p: 'widgets', ...extra });
const live = (status = 'working', id = 'a') => [{ id, name: 'Add login', project: 'widgets', status, startedAt: 0 }];

test('agentState shows an approval until the tool runs', () => {
  const now = 100 * MIN;
  const asking = [ev(now - 5 * MIN, 'UserPromptSubmit'), ev(now - 2 * MIN, 'PermissionRequest', 'a', { tool: 'Bash' })];
  const state = agentState({ sessions: live(), events: asking, now });
  assert.deepEqual(state.needsYou, [{ id: 'a', project: 'widgets', name: 'Add login', tool: 'Bash', since: now - 2 * MIN }]);
  assert.equal(state.sessions[0].status, 'waiting');

  const answered = agentState({ sessions: live(), events: [...asking, ev(now - MIN, 'PostToolUse')], now });
  assert.deepEqual(answered.needsYou, []);
  assert.equal(answered.sessions[0].status, 'working');
  assert.equal(answered.sessions[0].since, now - 5 * MIN);
});

test('agentState drops approvals from closed sessions', () => {
  const now = 100 * MIN;
  const events = [ev(now - MIN, 'PermissionRequest', 'gone')];
  assert.deepEqual(agentState({ sessions: live(), events, now }).needsYou, []);
  assert.deepEqual(agentState({ sessions: live(), events: [...events, ev(now, 'SessionEnd', 'gone')], now }).needsYou, []);
});

test('agentState lists finished turns, newest first, with how long they took', () => {
  const now = 1000 * MIN;
  const events = [
    ev(now - 60 * MIN, 'UserPromptSubmit'),
    ev(now - 50 * MIN, 'Stop'),
    ev(now - 20 * MIN, 'UserPromptSubmit'),
    { ...ev(now - 5 * MIN, 'Stop'), p: 'notes' },
    ev(now - 13 * 60 * MIN, 'Stop', 'old'),
  ];
  const { finished } = agentState({ sessions: live('idle'), events: parseEvents(events.map(JSON.stringify).join('\n')), now });
  assert.equal(finished[0].project, 'widgets');
  assert.deepEqual(
    finished.map((f) => [f.at, f.took, f.name]),
    [
      [now - 5 * MIN, 15 * MIN, 'Add login'],
      [now - 50 * MIN, 10 * MIN, 'Add login'],
    ],
  );
});

test('agentState flags a turn running for over 20 minutes', () => {
  const now = 100 * MIN;
  const state = agentState({ sessions: live(), events: [ev(now - 25 * MIN, 'UserPromptSubmit')], now });
  assert.equal(state.sessions[0].long, true);
  assert.equal(agentState({ sessions: live(), events: [ev(now - 5 * MIN, 'UserPromptSubmit')], now }).sessions[0].long, false);
});

test('agentState keeps approvals when the session list is unavailable', () => {
  const now = 100 * MIN;
  const state = agentState({ sessions: null, events: [ev(now - MIN, 'PermissionRequest')], now });
  assert.equal(state.sessions, null);
  assert.equal(state.needsYou.length, 1);
});

// ---------- agent-hooks.js ----------

const OTHER = { type: 'command', command: 'bash ~/.claude/hooks/log.sh', timeout: 30 };
const CMD = hookCommand('/usr/bin/node', '/x/mac-dock/scripts/claude-hook.js');

test('addHooks adds one async hook per event and keeps existing hooks', () => {
  const settings = { theme: 'dark', hooks: { SessionEnd: [{ hooks: [OTHER] }] } };
  const next = addHooks(settings, CMD);
  assert.equal(next.theme, 'dark');
  assert.deepEqual(next.hooks.SessionEnd[0], { hooks: [OTHER] });
  for (const event of ['UserPromptSubmit', 'PermissionRequest', 'Notification', 'PostToolUse', 'Stop', 'SessionStart', 'SessionEnd']) {
    const ours = next.hooks[event].flatMap((g) => g.hooks).filter((h) => h.command === CMD);
    assert.equal(ours.length, 1, event);
    assert.equal(ours[0].async, true);
  }
  assert.deepEqual(settings.hooks.SessionEnd, [{ hooks: [OTHER] }], 'input is not changed');
});

test('addHooks is idempotent and removeHooks restores the original', () => {
  const settings = { hooks: { SessionEnd: [{ hooks: [OTHER] }] }, model: 'x' };
  const once = addHooks(settings, CMD);
  assert.deepEqual(addHooks(once, CMD), once);
  assert.deepEqual(removeHooks(once), settings);
  assert.deepEqual(removeHooks(addHooks({}, CMD)), {});
});

test('removeHooks leaves a group alone when it mixes in other hooks', () => {
  const settings = { hooks: { Stop: [{ matcher: '', hooks: [OTHER, { type: 'command', command: CMD }] }] } };
  assert.deepEqual(removeHooks(settings), { hooks: { Stop: [{ matcher: '', hooks: [OTHER] }] } });
});

// ---------- /api/agent ----------

async function start(t, options) {
  const server = await listen(createApp({ token: TEST_TOKEN, ...options }));
  t.after(() => server.close());
  return server.url;
}

test('/api/agent needs the token', async (t) => {
  const url = await start(t, {});
  assert.equal((await fetch(`${url}/api/agent`)).status, 401);
  assert.equal((await fetch(`${url}/api/agent/usage`)).status, 401);
  assert.equal((await fetch(`${url}/api/agent/open`, { method: 'POST' })).status, 401);
});

test('/api/agent combines sessions and events', async (t) => {
  const now = 100 * MIN;
  const url = await start(t, {
    clock: () => now,
    listSessions: async () => live(),
    readAgentEvents: async () => ({ installed: true, events: [ev(now - MIN, 'PermissionRequest', 'a', { tool: 'Edit' })] }),
  });
  const body = await (await fetch(`${url}/api/agent`, { headers: auth })).json();
  assert.equal(body.hooks, true);
  assert.equal(body.error, null);
  assert.equal(body.needsYou[0].tool, 'Edit');
  assert.equal(body.sessions[0].status, 'waiting');
});

test('/api/agent still answers when Claude Code is missing', async (t) => {
  const url = await start(t, {
    listSessions: async () => {
      throw Object.assign(new Error('missing'), { code: 'claude_missing' });
    },
  });
  const body = await (await fetch(`${url}/api/agent`, { headers: auth })).json();
  assert.equal(body.sessions, null);
  assert.equal(body.error, 'claude_missing');
  assert.equal(body.hooks, false);
});

test('/api/agent/usage caches and drops a window whose reset has passed', async (t) => {
  let now = Date.parse('2030-01-01T10:00:00Z');
  let calls = 0;
  const url = await start(t, {
    clock: () => now,
    readUsage: async () => {
      calls += 1;
      return {
        session: { percent: 40, resetsAt: '2030-01-01T11:00:00.000Z' },
        week: { percent: 60, resetsAt: '2030-01-05T00:00:00.000Z' },
      };
    },
  });
  const first = await (await fetch(`${url}/api/agent/usage`, { headers: auth })).json();
  assert.equal(first.session.percent, 40);
  assert.equal(first.week.percent, 60);

  now += 60_000;
  await fetch(`${url}/api/agent/usage`, { headers: auth });
  assert.equal(calls, 1, 'served from cache');

  // Past the session reset but still inside the cache: the stale session window is left out.
  now = Date.parse('2030-01-01T11:01:00Z');
  const later = await (await fetch(`${url}/api/agent/usage`, { headers: auth })).json();
  assert.equal(calls, 2, 'cache expired after three minutes');
  assert.equal(later.session, null);
});

test('/api/agent/open launches only the Claude app', async (t) => {
  const launched = [];
  const url = await start(t, { launch: async (name) => launched.push(name) });
  const res = await fetch(`${url}/api/agent/open`, { method: 'POST', headers: auth });
  assert.equal(res.status, 204);
  assert.deepEqual(launched, ['Claude']);
});

const approveHooks = (settings) =>
  Object.values(settings.hooks ?? {}).flat().flatMap((g) => g.hooks).filter((h) => h.command.endsWith(' approve'));

test('addHooks leaves Claude Code asking as usual unless approvals are asked for', () => {
  const next = addHooks({}, CMD);
  assert.deepEqual(approveHooks(next), []);
  assert.ok(Object.values(next.hooks).flat().flatMap((g) => g.hooks).every((h) => h.async === true));
});

test('addHooks with approvals adds one blocking approve hook on PermissionRequest', () => {
  const next = addHooks({}, CMD, { approvals: true });
  const approve = next.hooks.PermissionRequest.flatMap((g) => g.hooks).filter((h) => h.command === `${CMD} approve`);
  assert.equal(approve.length, 1);
  assert.equal(approve[0].async, undefined);
  assert.ok(approve[0].timeout > 300);
  assert.equal(approveHooks(next).length, 1);
});

test('approvals can be switched on and off, and uninstalled, without touching other hooks', () => {
  const settings = { hooks: { PermissionRequest: [{ hooks: [OTHER] }] } };
  const off = addHooks(settings, CMD);
  const on = addHooks(off, CMD, { approvals: true });
  assert.deepEqual(addHooks(on, CMD, { approvals: true }), on);
  assert.deepEqual(addHooks(on, CMD), off);
  assert.deepEqual(removeHooks(on), settings);
});

test('agent-hooks.js reads the --approvals flag and refuses anything else', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mac-dock-hooks-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'settings.json');
  const run = (...args) =>
    spawnSync(process.execPath, ['scripts/agent-hooks.js', ...args], { env: { ...process.env, CLAUDE_SETTINGS: file }, encoding: 'utf8' });
  const saved = () => JSON.parse(fs.readFileSync(file, 'utf8'));

  assert.equal(run('install', '--aprovals').status, 1);
  assert.equal(run('uninstall', '--approvals').status, 1);
  assert.equal(fs.existsSync(file), false);

  assert.match(run('install').stdout, /Phone approvals: off/);
  assert.equal(approveHooks(saved()).length, 0);
  assert.match(run('install', '--approvals').stdout, /Phone approvals: on/);
  assert.equal(approveHooks(saved()).length, 1);
  assert.match(run('install').stdout, /Phone approvals: off/);
  assert.equal(approveHooks(saved()).length, 0);
  assert.equal(run('uninstall').status, 0);
  assert.deepEqual(saved(), {});
});
