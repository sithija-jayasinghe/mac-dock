import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { loadApps, parseApps } from '../server/lib/apps.js';
import { listen, TEST_TOKEN } from './helpers.js';

const auth = { authorization: `Bearer ${TEST_TOKEN}` };
const apps = parseApps([
  { id: 'safari', label: 'Safari', app: 'Safari' },
  { id: 'code', app: 'Visual Studio Code' },
]);

async function start(t, launch = async () => {}) {
  const server = await listen(createApp({ token: TEST_TOKEN, apps, launch }));
  t.after(() => server.close());
  return server;
}

test('parseApps fills a missing label from the app name', () => {
  assert.equal(apps[1].label, 'Visual Studio Code');
});

test('parseApps rejects bad entries', () => {
  assert.throws(() => parseApps({}), /must be an array/);
  assert.throws(() => parseApps([{ id: 'Bad Id', app: 'Safari' }]), /"id"/);
  assert.throws(() => parseApps([{ id: 'a', app: 'X' }, { id: 'a', app: 'Y' }]), /duplicate/);
  assert.throws(() => parseApps([{ id: 'a', app: '' }]), /"app"/);
  assert.throws(() => parseApps([{ id: 'a', app: '-n' }]), /"app"/);
  assert.throws(() => parseApps([{ id: 'a', app: '/bin/sh' }]), /"app"/);
});

test('the shipped apps.json is valid', () => {
  assert.ok(loadApps('apps.json').length > 0);
});

test('GET /api/apps lists ids and labels only', async (t) => {
  const { url } = await start(t);
  const res = await fetch(`${url}/api/apps`, { headers: auth });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), {
    apps: [
      { id: 'safari', label: 'Safari' },
      { id: 'code', label: 'Visual Studio Code' },
    ],
  });
});

test('apps API needs the token', async (t) => {
  const { url } = await start(t);
  assert.equal((await fetch(`${url}/api/apps`)).status, 401);
  assert.equal((await fetch(`${url}/api/apps/safari/launch`, { method: 'POST' })).status, 401);
});

test('POST /api/apps/:id/launch opens the allowlisted app by name', async (t) => {
  const launched = [];
  const { url } = await start(t, async (name) => launched.push(name));
  const res = await fetch(`${url}/api/apps/code/launch`, { method: 'POST', headers: auth });
  assert.equal(res.status, 200);
  assert.deepEqual(launched, ['Visual Studio Code']);
});

test('launching an unknown id returns 404 and runs nothing', async (t) => {
  const launched = [];
  const { url } = await start(t, async (name) => launched.push(name));
  for (const id of ['nope', 'Safari', '..%2Fsafari', 'safari;ls']) {
    const res = await fetch(`${url}/api/apps/${id}/launch`, { method: 'POST', headers: auth });
    assert.equal(res.status, 404, id);
  }
  assert.deepEqual(launched, []);
});

test('a failed launch returns 502', async (t) => {
  const { url } = await start(t, async () => {
    throw new Error('Unable to find application');
  });
  t.mock.method(console, 'error', () => {});
  const res = await fetch(`${url}/api/apps/safari/launch`, { method: 'POST', headers: auth });
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { error: 'launch_failed' });
});

test('GET /api/apps/:id/icon serves the resolved icon or 404', async (t) => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'macdock-icon-'));
  fs.mkdirSync(path.join(dir, '.cache'));
  const png = path.join(dir, '.cache', 'safari.png');
  fs.writeFileSync(png, Buffer.from('89504e470d0a1a0a', 'hex'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

  const appIcon = async (entry) => (entry.id === 'safari' ? png : null);
  const server = await listen(createApp({ token: TEST_TOKEN, apps, appIcon }));
  t.after(() => server.close());

  const ok = await fetch(`${server.url}/api/apps/safari/icon`, { headers: auth });
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get('content-type'), 'image/png');

  const missing = await fetch(`${server.url}/api/apps/code/icon`, { headers: auth });
  assert.equal(missing.status, 404);
  assert.equal(missing.headers.get('cache-control'), 'no-store');
  assert.equal((await fetch(`${server.url}/api/apps/nope/icon`, { headers: auth })).status, 404);
  assert.equal((await fetch(`${server.url}/api/apps/safari/icon`)).status, 401);
});

test('icon resolver returns null for an app that is not installed', async () => {
  const { createIconResolver } = await import('../server/lib/appIcons.js');
  const os = await import('node:os');
  const resolve = createIconResolver({ cacheDir: os.tmpdir() });
  assert.equal(await resolve({ id: 'missing', app: 'No Such App Xyz' }), null);
});
