import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localHostname, signInUrl } from '../server/lib/network.js';

test('localHostname keeps a .local name and lowercases it', () => {
  assert.equal(localHostname('My-MacBook-Air.local'), 'my-macbook-air.local');
});

test('localHostname adds .local to a bare or dotted host name', () => {
  assert.equal(localHostname('studio'), 'studio.local');
  assert.equal(localHostname('studio.lan'), 'studio.local');
});

test('signInUrl encodes the token', () => {
  assert.equal(signInUrl('http://a.local:4321/', 'a+b/c'), 'http://a.local:4321/?token=a%2Bb%2Fc');
});
