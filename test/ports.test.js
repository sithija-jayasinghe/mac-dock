import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { devServers, listDevServers, parseLsof, projectName, stopDevServer } from '../server/lib/ports.js';
import { listen, TEST_TOKEN } from './helpers.js';

const auth = { authorization: `Bearer ${TEST_TOKEN}` };

// Synthetic `lsof -F pcn` output.
const LSOF = [
  'p100', 'cControlCenter', 'f9', 'n*:7000', 'f11', 'n*:5000',
  'p200', 'cnode', 'f20', 'n127.0.0.1:5173', 'f21', 'n[::1]:5173',
  'p300', 'cPython', 'f5', 'n*:8000',
  'p400', 'cmysqld', 'f19', 'n*:3306',
  'p500', 'cnode', 'f12', 'n*:4321',
  'p600', 'cruby', 'f8', 'n*:3000', 'f9', 'n*:3035',
  '',
].join('\n');

test('parseLsof groups addresses by process', () => {
  const processes = parseLsof(LSOF);
  assert.equal(processes.length, 6);
  assert.deepEqual(processes[1], { pid: 200, command: 'node', names: ['127.0.0.1:5173', '[::1]:5173'] });
});

test('devServers keeps runtimes only, skips mac-dock itself, sorts by port', () => {
  const servers = devServers(parseLsof(LSOF), { selfPid: 500 });
  assert.deepEqual(servers, [
    { pid: 600, command: 'ruby', ports: [3000, 3035] },
    { pid: 200, command: 'node', ports: [5173] },
    { pid: 300, command: 'Python', ports: [8000] },
  ]);
});

test('projectName shows the folder name', () => {
  assert.equal(projectName('/Users/me/projects/widgets', '/Users/me'), 'widgets');
  assert.equal(projectName('/Users/me', '/Users/me'), '~');
  assert.equal(projectName(undefined, '/Users/me'), null);
});

test('listDevServers adds the project folder', async () => {
  const exec = async (file, args) => {
    assert.equal(file, 'lsof');
    if (args.includes('cwd')) return { stdout: 'p200\nfcwd\nn/Users/me/projects/widgets\n' };
    return { stdout: LSOF };
  };
  const servers = await listDevServers({ exec, selfPid: 500 });
  assert.equal(servers.find((s) => s.pid === 200).project, 'widgets');
  assert.equal(servers.find((s) => s.pid === 300).project, null);
});

test('listDevServers is empty when nothing listens', async () => {
  const exec = async () => {
    throw Object.assign(new Error('exit 1'), { code: 1, stdout: '', stderr: '' });
  };
  assert.deepEqual(await listDevServers({ exec }), []);
});

test('stopDevServer only stops a listed dev server', async () => {
  const killed = [];
  const list = async () => [{ pid: 200, command: 'node', ports: [5173], project: 'widgets' }];
  const kill = (pid, signal) => killed.push([pid, signal]);
  assert.equal(await stopDevServer(400, { list, kill }), false);
  assert.equal(await stopDevServer(200, { list, kill }), true);
  assert.deepEqual(killed, [[200, 'SIGTERM']]);
});

async function start(t, options) {
  const server = await listen(createApp({ token: TEST_TOKEN, ...options }));
  t.after(() => server.close());
  return server;
}

test('GET /api/dev/ports needs the token and lists servers', async (t) => {
  const servers = [{ pid: 200, command: 'node', ports: [5173], project: 'widgets' }];
  const { url } = await start(t, { listDevServers: async () => servers });
  assert.equal((await fetch(`${url}/api/dev/ports`)).status, 401);
  const res = await fetch(`${url}/api/dev/ports`, { headers: auth });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { servers });
});

test('POST /api/dev/ports/:pid/stop checks the pid', async (t) => {
  const stopped = [];
  const { url } = await start(t, {
    stopDevServer: async (pid) => {
      stopped.push(pid);
      return pid === 200;
    },
  });
  const post = (pid, headers = auth) => fetch(`${url}/api/dev/ports/${pid}/stop`, { method: 'POST', headers });
  assert.equal((await post(200, {})).status, 401);
  assert.equal((await post('abc')).status, 400);
  assert.equal((await post(1)).status, 400);
  assert.equal((await post(400)).status, 404);
  assert.equal((await post(200)).status, 204);
  assert.deepEqual(stopped, [400, 200]);
});
