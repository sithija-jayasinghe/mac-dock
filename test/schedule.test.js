import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { listen, TEST_TOKEN } from './helpers.js';

const auth = { authorization: `Bearer ${TEST_TOKEN}` };

async function start(t, options) {
  const server = await listen(createApp({ token: TEST_TOKEN, ...options }));
  t.after(() => server.close());
  return server;
}

test("GET /api/schedule/today reads the note for the server's local date", async (t) => {
  const asked = [];
  const { url } = await start(t, {
    now: () => new Date(2030, 0, 15, 23, 30),
    readNote: async (date) => {
      asked.push(date);
      return { date, found: true, sections: [] };
    },
  });
  const res = await fetch(`${url}/api/schedule/today`, { headers: auth });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.deepEqual(await res.json(), { date: '2030-01-15', found: true, sections: [] });
  assert.deepEqual(asked, ['2030-01-15']);
});

test('schedule API needs the token', async (t) => {
  const { url } = await start(t, {});
  assert.equal((await fetch(`${url}/api/schedule/today`)).status, 401);
});

test('a read error returns 500 without details', async (t) => {
  t.mock.method(console, 'error', () => {});
  const { url } = await start(t, {
    readNote: async () => {
      throw new Error('EACCES: permission denied, open /secret/path');
    },
  });
  const res = await fetch(`${url}/api/schedule/today`, { headers: auth });
  assert.equal(res.status, 500);
  assert.deepEqual(await res.json(), { error: 'schedule_unavailable' });
});
