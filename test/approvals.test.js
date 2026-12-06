import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { createApprovals, describe, parseIdle } from '../server/lib/approvals.js';
import { listen, TEST_TOKEN } from './helpers.js';

const REQUEST = { session: 's1', cwd: '/Users/me/projects/demo', tool: 'Bash', input: { command: 'npm test' } };
const tick = () => new Promise((r) => setImmediate(r));

function setup({ idle = 600, ...options } = {}) {
  const state = { idle, now: 0 };
  let n = 0;
  const approvals = createApprovals({
    idle: async () => state.idle,
    clock: () => state.now,
    checkMs: 5,
    newId: () => `id${++n}`,
    ...options,
  });
  return { approvals, state };
}

async function waitFor(fn) {
  for (let i = 0; i < 200; i++) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  throw new Error('timed out');
}

test('describe shows the command, file, address or search', () => {
  assert.equal(describe('Bash', { command: '  rm -rf dist ' }), 'rm -rf dist');
  assert.equal(describe('Edit', { file_path: path.join(os.homedir(), 'a/b.js') }), '~/a/b.js');
  assert.equal(describe('WebFetch', { url: 'https://example.com/x' }), 'https://example.com/x');
  assert.equal(describe('mcp__x__y', { anything: 1 }), null);
  assert.equal(describe('Bash', { command: 'x'.repeat(1000) }).length, 1000);
  assert.equal(describe('Bash', { command: 'x'.repeat(1001) }), null, 'too long to show whole');
  assert.equal(describe('Bash', null), null);
});

test('parseIdle reads seconds since the last key press', () => {
  assert.equal(parseIdle('  |   "HIDIdleTime" = 162807652375'), 162.807652375);
  assert.equal(parseIdle('nothing'), null);
});

test('at the Mac, nothing is held and the terminal asks', async () => {
  const { approvals } = setup({ idle: 4 });
  assert.equal(await approvals.hold(REQUEST), null);
  assert.deepEqual(approvals.list(), []);
});

test('when idle time is unknown, nothing is held', async () => {
  const failing = createApprovals({
    idle: async () => {
      throw new Error('no ioreg');
    },
  });
  assert.equal(await failing.hold(REQUEST), null);
  assert.equal(await setup({ idle: null }).approvals.hold(REQUEST), null);
});

test('questions and plans stay in the terminal', async () => {
  const { approvals } = setup();
  assert.equal(await approvals.hold({ ...REQUEST, tool: 'AskUserQuestion' }), null);
  assert.equal(await approvals.hold({ ...REQUEST, tool: 'ExitPlanMode' }), null);
});

test('a request the phone cannot show stays in the terminal', async () => {
  const { approvals } = setup();
  assert.equal(await approvals.hold({ ...REQUEST, tool: 'mcp__gmail__send_message', input: { to: 'x' } }), null);
  assert.equal(await approvals.hold({ ...REQUEST, input: { command: 'x'.repeat(1001) } }), null);
  assert.equal(await approvals.hold({ ...REQUEST, input: {} }), null);
  assert.deepEqual(approvals.list(), []);
});

test('away from the Mac, the phone allows a request once', async () => {
  const { approvals } = setup();
  const held = approvals.hold(REQUEST);
  await waitFor(() => approvals.list().length === 1);
  const [item] = approvals.list();
  assert.deepEqual(item, { id: 'id1', session: 's1', project: 'demo', tool: 'Bash', detail: 'npm test', expiresAt: new Date(300_000).toISOString() });
  assert.equal(approvals.decide('id1', 'maybe'), false);
  assert.equal(approvals.decide('id1', 'allow'), true);
  assert.equal(await held, 'allow');
  assert.equal(approvals.decide('id1', 'deny'), false, 'only once');
  assert.deepEqual(approvals.list(), []);
});

test('the phone can deny', async () => {
  const { approvals } = setup();
  const held = approvals.hold(REQUEST);
  await waitFor(() => approvals.list().length === 1);
  approvals.decide('id1', 'deny');
  assert.equal(await held, 'deny');
});

test('an unanswered request goes back to the terminal when it expires', async () => {
  const { approvals, state } = setup();
  const held = approvals.hold(REQUEST);
  await waitFor(() => approvals.list().length === 1);
  state.now = 300_000;
  assert.equal(approvals.decide('id1', 'allow'), false, 'too late');
  assert.equal(await held, null);
});

test('coming back to the Mac hands the request to the terminal', async () => {
  const { approvals, state } = setup();
  const held = approvals.hold(REQUEST);
  await waitFor(() => approvals.list().length === 1);
  state.idle = 1;
  assert.equal(await held, null);
  assert.deepEqual(approvals.list(), []);
});

test('a hook that gives up drops its request', async () => {
  const { approvals } = setup();
  const controller = new AbortController();
  const held = approvals.hold(REQUEST, controller.signal);
  await waitFor(() => approvals.list().length === 1);
  controller.abort();
  assert.equal(await held, null);
  assert.deepEqual(approvals.list(), []);
});

// ---------- routes ----------

async function server(t, approvals) {
  const events = [{ t: 1, e: 'PermissionRequest', s: 's1', p: 'demo', tool: 'Bash' }];
  const s = await listen(
    createApp({
      token: TEST_TOKEN,
      approvals,
      listSessions: async () => [{ id: 's1', name: null, project: 'demo', status: 'waiting' }],
      readAgentEvents: async () => ({ installed: true, events }),
      clock: () => 2,
    }),
  );
  t.after(() => s.close());
  return s;
}

const auth = { authorization: `Bearer ${TEST_TOKEN}`, 'content-type': 'application/json' };
const post = (url, body, headers = auth) => fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });

test('the hook holds a request over the API and the phone answers it', async (t) => {
  const { approvals } = setup();
  const s = await server(t, approvals);
  const hold = post(`${s.url}/api/agent/approvals/hold`, { session_id: 's1', cwd: '/x/demo', tool_name: 'Bash', tool_input: { command: 'ls' } });
  await waitFor(() => approvals.list().length === 1);

  const agent = await (await fetch(`${s.url}/api/agent`, { headers: auth })).json();
  assert.equal(agent.approvals, true);
  assert.deepEqual(agent.needsYou[0].approval, { id: 'id1', tool: 'Bash', detail: 'ls', expiresAt: new Date(300_000).toISOString() });

  assert.equal((await post(`${s.url}/api/agent/approvals/id1`, { decision: 'allow' }, { 'content-type': 'application/json' })).status, 401);
  assert.equal((await post(`${s.url}/api/agent/approvals/id1`, { decision: 'yes' })).status, 400);
  assert.equal((await post(`${s.url}/api/agent/approvals/nope`, { decision: 'allow' })).status, 410);
  assert.equal((await post(`${s.url}/api/agent/approvals/id1`, { decision: 'allow' })).status, 204);
  assert.deepEqual(await (await hold).json(), { decision: 'allow' });
  assert.equal((await post(`${s.url}/api/agent/approvals/id1`, { decision: 'allow' })).status, 410);
});

test('a held request shows even before the event log has it', async (t) => {
  const { approvals } = setup();
  const s = await listen(createApp({ token: TEST_TOKEN, approvals, clock: () => 7 }));
  t.after(() => s.close());
  const hold = post(`${s.url}/api/agent/approvals/hold`, { session_id: 's9', cwd: '/x/other', tool_name: 'Write', tool_input: { file_path: '/x/other/a.txt' } });
  await waitFor(() => approvals.list().length === 1);
  const agent = await (await fetch(`${s.url}/api/agent`, { headers: auth })).json();
  assert.deepEqual(agent.needsYou, [
    { id: 's9', project: 'other', name: null, tool: 'Write', since: 7, approval: { id: 'id1', tool: 'Write', detail: '/x/other/a.txt', expiresAt: new Date(300_000).toISOString() } },
  ]);
  approvals.decide('id1', 'deny');
  assert.deepEqual(await (await hold).json(), { decision: 'deny' });
});

test('holding needs the token too', async (t) => {
  const s = await server(t, setup().approvals);
  assert.equal((await post(`${s.url}/api/agent/approvals/hold`, {}, { 'content-type': 'application/json' })).status, 401);
});

test('without approvals, the routes are not there and rows have no buttons', async (t) => {
  const s = await server(t, null);
  assert.equal((await post(`${s.url}/api/agent/approvals/hold`, {})).status, 404);
  const agent = await (await fetch(`${s.url}/api/agent`, { headers: auth })).json();
  assert.equal(agent.approvals, false);
  assert.equal(agent.needsYou[0].approval, undefined);
});

test('a request from another device cannot be held', async (t) => {
  const lan = Object.values(os.networkInterfaces())
    .flat()
    .find((a) => a.family === 'IPv4' && !a.internal);
  if (!lan) return t.skip('no network address');
  const app = createApp({ token: TEST_TOKEN, approvals: setup().approvals });
  const s = await new Promise((resolve) => {
    const srv = app.listen(0, lan.address, () => resolve(srv));
  });
  t.after(() => s.close());
  const res = await post(`http://${lan.address}:${s.address().port}/api/agent/approvals/hold`, { session_id: 's1', tool_name: 'Bash' });
  assert.equal(res.status, 403);
});

// ---------- the hook script ----------

function runHook(envFile, payload) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ['scripts/claude-hook.js', 'approve'], {
      env: { ...process.env, MAC_DOCK_ENV: envFile },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let out = '';
    child.stdout.on('data', (c) => (out += c));
    child.on('exit', (code) => resolve({ code, out }));
    child.stdin.end(JSON.stringify(payload));
  });
}

const PAYLOAD = { hook_event_name: 'PermissionRequest', session_id: 's1', cwd: '/x/demo', tool_name: 'Bash', tool_input: { command: 'ls' } };

test('the approve hook prints the phone\'s answer', async (t) => {
  const { approvals } = setup();
  const s = await server(t, approvals);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mac-dock-hook-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const envFile = path.join(dir, '.env');
  fs.writeFileSync(envFile, `ACCESS_TOKEN=${TEST_TOKEN}\nPORT=${new URL(s.url).port}\n`);

  for (const decision of ['allow', 'deny']) {
    const run = runHook(envFile, PAYLOAD);
    await waitFor(() => approvals.list().length === 1);
    approvals.decide(approvals.list()[0].id, decision);
    const { code, out } = await run;
    assert.equal(code, 0);
    const result = JSON.parse(out).hookSpecificOutput;
    assert.equal(result.hookEventName, 'PermissionRequest');
    assert.equal(result.decision.behavior, decision);
    assert.equal(result.decision.updatedInput, undefined, 'never changes the request');
    assert.equal(result.decision.updatedPermissions, undefined, 'never adds rules');
  }
});

test('the approve hook sends only what the phone shows, so big edits still arrive', async (t) => {
  const { approvals } = setup();
  const s = await server(t, approvals);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mac-dock-hook-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const envFile = path.join(dir, '.env');
  fs.writeFileSync(envFile, `ACCESS_TOKEN=${TEST_TOKEN}\nPORT=${new URL(s.url).port}\n`);
  const big = { ...PAYLOAD, tool_name: 'Write', tool_input: { file_path: '/x/demo/big.txt', content: 'y'.repeat(50_000) } };
  const run = runHook(envFile, big);
  await waitFor(() => approvals.list().length === 1);
  assert.equal(approvals.list()[0].detail, '/x/demo/big.txt');
  approvals.decide(approvals.list()[0].id, 'allow');
  assert.equal(JSON.parse((await run).out).hookSpecificOutput.decision.behavior, 'allow');
});

test('the approve hook prints nothing when mac-dock is not there', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mac-dock-hook-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const envFile = path.join(dir, '.env');
  fs.writeFileSync(envFile, `ACCESS_TOKEN=x\nPORT=1\n`);
  assert.deepEqual(await runHook(envFile, PAYLOAD), { code: 0, out: '' });
  assert.deepEqual(await runHook(path.join(dir, 'missing'), PAYLOAD), { code: 0, out: '' });
});
