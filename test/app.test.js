import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';

function listen(app) {
  return new Promise((resolve) => {
    const server = app.listen(0, '127.0.0.1', () => resolve(server));
  });
}

test('serves the app shell', async (t) => {
  const server = await listen(createApp());
  t.after(() => server.close());
  const res = await fetch(`http://127.0.0.1:${server.address().port}/`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /<title>mac-dock<\/title>/);
});

test('unknown API routes return JSON 404', async (t) => {
  const server = await listen(createApp());
  t.after(() => server.close());
  const res = await fetch(`http://127.0.0.1:${server.address().port}/api/nope`);
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: 'not_found' });
});
