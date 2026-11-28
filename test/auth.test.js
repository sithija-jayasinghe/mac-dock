import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { COOKIE_NAME } from '../server/auth.js';
import { ensureToken, tokensMatch } from '../server/lib/token.js';
import { listen, TEST_TOKEN } from './helpers.js';

async function start(t) {
  const server = await listen(createApp({ token: TEST_TOKEN }));
  t.after(() => server.close());
  return server;
}

test('API returns 401 without a token', async (t) => {
  const { url } = await start(t);
  const res = await fetch(`${url}/api/session`);
  assert.equal(res.status, 401);
  assert.deepEqual(await res.json(), { error: 'unauthorized' });
});

test('API returns 401 with a wrong token', async (t) => {
  const { url } = await start(t);
  const res = await fetch(`${url}/api/session`, { headers: { authorization: 'Bearer nope' } });
  assert.equal(res.status, 401);
});

test('API accepts a bearer token', async (t) => {
  const { url } = await start(t);
  const res = await fetch(`${url}/api/session`, { headers: { authorization: `Bearer ${TEST_TOKEN}` } });
  assert.equal(res.status, 200);
});

test('?token= sets an httpOnly cookie and redirects to the clean URL', async (t) => {
  const { url } = await start(t);
  const res = await fetch(`${url}/?token=${TEST_TOKEN}&x=1`, { redirect: 'manual' });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/?x=1');
  const cookie = res.headers.get('set-cookie');
  assert.match(cookie, new RegExp(`^${COOKIE_NAME}=`));
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);

  const api = await fetch(`${url}/api/session`, { headers: { cookie: cookie.split(';')[0] } });
  assert.equal(api.status, 200);
});

test('?token= with a wrong token redirects without a cookie', async (t) => {
  const { url } = await start(t);
  const res = await fetch(`${url}/?token=nope`, { redirect: 'manual' });
  assert.equal(res.status, 302);
  assert.equal(res.headers.get('location'), '/');
  assert.equal(res.headers.get('set-cookie'), null);
});

test('POST /auth/token sets the cookie for a valid token only', async (t) => {
  const { url } = await start(t);
  const post = (token) =>
    fetch(`${url}/auth/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ token }),
    });

  const bad = await post('nope');
  assert.equal(bad.status, 401);
  assert.equal(bad.headers.get('set-cookie'), null);

  const good = await post(TEST_TOKEN);
  assert.equal(good.status, 204);
  assert.match(good.headers.get('set-cookie'), /HttpOnly/);
});

test('tokensMatch rejects empty and non-string input', () => {
  assert.equal(tokensMatch('', 'abc'), false);
  assert.equal(tokensMatch(undefined, 'abc'), false);
  assert.equal(tokensMatch(123, 'abc'), false);
  assert.equal(tokensMatch('abc', 'abc'), true);
});

test('ensureToken creates a token and fills an empty ACCESS_TOKEN line', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'macdock-'));
  const envPath = path.join(dir, '.env');
  const saved = process.env.ACCESS_TOKEN;
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    if (saved === undefined) delete process.env.ACCESS_TOKEN;
    else process.env.ACCESS_TOKEN = saved;
  });

  fs.writeFileSync(envPath, 'PORT=4321\nACCESS_TOKEN=\n');
  delete process.env.ACCESS_TOKEN;
  const token = ensureToken(envPath);

  assert.ok(token.length >= 40);
  const contents = fs.readFileSync(envPath, 'utf8');
  assert.equal(contents, `PORT=4321\nACCESS_TOKEN=${token}\n`);
  assert.equal(ensureToken(envPath), token);
});
