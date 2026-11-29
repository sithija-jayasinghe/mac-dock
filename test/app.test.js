import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../server/app.js';
import { listen, TEST_TOKEN } from './helpers.js';

const auth = { authorization: `Bearer ${TEST_TOKEN}` };

test('serves the app shell without a token', async (t) => {
  const server = await listen(createApp({ token: TEST_TOKEN }));
  t.after(() => server.close());
  const res = await fetch(`${server.url}/`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /<title>mac-dock<\/title>/);
});

test('unknown API routes return JSON 404', async (t) => {
  const server = await listen(createApp({ token: TEST_TOKEN }));
  t.after(() => server.close());
  const res = await fetch(`${server.url}/api/nope`, { headers: auth });
  assert.equal(res.status, 404);
  assert.deepEqual(await res.json(), { error: 'not_found' });
});

test('the shell links to claude.ai in a new context', async (t) => {
  const server = await listen(createApp({ token: TEST_TOKEN }));
  t.after(() => server.close());
  const html = await (await fetch(`${server.url}/`)).text();
  assert.match(html, /<a class="[^"]*claude[^"]*" href="https:\/\/claude\.ai" target="_blank" rel="noopener noreferrer">/);
});

test('manifest and icons are public', async (t) => {
  const server = await listen(createApp({ token: TEST_TOKEN }));
  t.after(() => server.close());
  const manifest = await fetch(`${server.url}/manifest.webmanifest`);
  assert.equal(manifest.status, 200);
  assert.match(manifest.headers.get('content-type'), /application\/manifest\+json/);
  const { icons, display } = await manifest.json();
  assert.equal(display, 'standalone');
  for (const icon of icons) {
    const res = await fetch(`${server.url}${icon.src}`);
    assert.equal(res.status, 200, icon.src);
    assert.equal(res.headers.get('content-type'), 'image/png');
  }
  assert.equal((await fetch(`${server.url}/icons/apple-touch-icon.png`)).status, 200);
});

test('the shell has the full-screen home-screen tags', async (t) => {
  const server = await listen(createApp({ token: TEST_TOKEN }));
  t.after(() => server.close());
  const html = await (await fetch(`${server.url}/`)).text();
  assert.match(html, /<meta name="apple-mobile-web-app-capable" content="yes">/);
  assert.match(html, /<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">/);
  assert.match(html, /<link rel="manifest" href="\/manifest\.webmanifest">/);
  assert.match(html, /<link rel="apple-touch-icon" href="\/icons\/apple-touch-icon\.png">/);
  assert.match(html, /viewport-fit=cover/);
});

test('code revalidates on every load and images are cached', async (t) => {
  const server = await listen(createApp({ token: TEST_TOKEN }));
  t.after(() => server.close());
  for (const file of ['/', '/js/app.js', '/css/app.css', '/manifest.webmanifest']) {
    assert.equal((await fetch(`${server.url}${file}`)).headers.get('cache-control'), 'no-cache', file);
  }
  const icon = await fetch(`${server.url}/icons/icon-192.png`);
  assert.equal(icon.headers.get('cache-control'), 'public, max-age=86400');
});
