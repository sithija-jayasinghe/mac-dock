import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDemoApp } from '../server/demo.js';
import { listen, TEST_TOKEN } from './helpers.js';

test('the demo answers every screen with made-up data and changes only itself', async (t) => {
  const { app, approvals } = createDemoApp({ token: TEST_TOKEN, apps: [{ id: 'notes', label: 'Notes', app: 'Notes' }] });
  const server = await listen(app);
  t.after(() => server.close());
  const headers = { authorization: `Bearer ${TEST_TOKEN}`, 'content-type': 'application/json' };
  const get = async (path) => {
    const res = await fetch(`${server.url}/api${path}`, { headers });
    assert.equal(res.status, 200, path);
    return res.json();
  };
  const post = (path, body = {}) => fetch(`${server.url}/api${path}`, { method: 'POST', headers, body: JSON.stringify(body) });

  for (const path of ['/status', '/apps', '/dev/prs', '/dev/ports', '/agent/usage', '/mac', '/mac/health']) await get(path);

  const before = (await get('/schedule/today')).counts.total;
  assert.equal((await post('/capture', { text: 'Buy milk', task: true })).status, 200);
  assert.equal((await get('/schedule/today')).counts.total, before + 1);

  while (!approvals.list().length) await new Promise((r) => setTimeout(r, 5));
  const [waiting] = (await get('/agent')).needsYou;
  assert.equal(waiting.approval.detail, 'npm test -- checkout');
  assert.equal((await post(`/agent/approvals/${waiting.approval.id}`, { decision: 'allow' })).status, 204);
  assert.deepEqual((await get('/agent')).needsYou, []);

  assert.equal((await post('/mac/volume', { step: 1 })).status, 200);
  assert.equal((await get('/mac')).volume.level, 56);
});
