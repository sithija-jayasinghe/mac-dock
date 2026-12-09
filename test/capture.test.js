import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../server/app.js';
import { captureLine, createCapture, fillTemplate, formatDate, insertUnder } from '../server/lib/capture.js';
import { listen, TEST_TOKEN } from './helpers.js';

// Synthetic notes only.
const NOTE = `---
type: daily
---
# Monday

## 🎯 Top 3 today
- [ ] Ship it

## 📝 Log (dump anything here, messy is fine)
- first thing
- second thing

## ✅ Done today
-
`;

test('captureLine makes one bullet or task line', () => {
  assert.equal(captureLine('  buy\n milk  '), '- buy milk');
  assert.equal(captureLine('call Sam', { task: true }), '- [ ] call Sam');
  assert.equal(captureLine('   '), null);
  assert.equal(captureLine(42), null);
  assert.equal(captureLine('x'.repeat(501)), null);
});

test('insertUnder adds the line at the end of the Log section', () => {
  const next = insertUnder(NOTE, '📝 Log', '- new idea');
  assert.equal(next, NOTE.replace('- second thing\n', '- second thing\n- new idea\n'));
});

test('insertUnder skips blank lines at the end of the section and keeps everything else', () => {
  const note = '# T\n\n## 📝 Log\n- a\n\n\n## Next\n- b\n';
  assert.equal(insertUnder(note, '📝 Log', '- c'), '# T\n\n## 📝 Log\n- a\n- c\n\n\n## Next\n- b\n');
});

test('insertUnder uses the first matching section and ignores headings in code', () => {
  const note = '```\n## 📝 Log\n```\n## 📝 Log (dump)\n- a\n### Sub\n- s\n## 📝 Log\n- z\n';
  assert.equal(insertUnder(note, '📝 Log', '- c'), '```\n## 📝 Log\n```\n## 📝 Log (dump)\n- a\n### Sub\n- s\n- c\n## 📝 Log\n- z\n');
});

test('insertUnder adds a Log section when there is none', () => {
  assert.equal(insertUnder('# T\n- a\n\n', '📝 Log', '- c'), '# T\n- a\n\n## 📝 Log\n- c\n');
  assert.equal(insertUnder('', '📝 Log', '- c'), '## 📝 Log\n- c\n');
});

test('insertUnder keeps Windows line endings', () => {
  assert.equal(insertUnder('## 📝 Log\r\n- a\r\n', '📝 Log', '- c'), '## 📝 Log\r\n- a\r\n- c\r\n');
});

test('fillTemplate fills Obsidian date placeholders', () => {
  const date = new Date(2026, 11, 9, 8, 5);
  assert.equal(formatDate(date, 'dddd, D MMMM YYYY'), 'Wednesday, 9 December 2026');
  assert.equal(
    fillTemplate('date: {{date:YYYY-MM-DD}}\n# {{date:dddd, D MMMM YYYY}}\n{{date}} {{time}} {{title}} {{other}}', date),
    'date: 2026-12-09\n# Wednesday, 9 December 2026\n2026-12-09 08:05 2026-12-09 {{other}}',
  );
});

function vault(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mac-dock-capture-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, '01 Daily'));
  fs.mkdirSync(path.join(dir, '99 Templates'));
  const capture = createCapture({
    vaultPath: dir,
    folder: '01 Daily',
    templateFile: path.join(dir, '99 Templates', 'Daily.md'),
    now: () => new Date(2026, 11, 9, 8, 5),
  });
  return { dir, capture, note: path.join(dir, '01 Daily', '2026-12-09.md') };
}

test('capture adds to an existing note', async (t) => {
  const { capture, note } = vault(t);
  fs.writeFileSync(note, NOTE);
  assert.deepEqual(await capture({ text: 'idea', task: false }), { date: '2026-12-09', created: false });
  assert.deepEqual(await capture({ text: 'call Sam', task: true }), { date: '2026-12-09', created: false });
  assert.match(fs.readFileSync(note, 'utf8'), /- second thing\n- idea\n- \[ \] call Sam\n\n## ✅ Done today/);
});

test('capture makes a missing note from the template', async (t) => {
  const { dir, capture, note } = vault(t);
  fs.writeFileSync(path.join(dir, '99 Templates', 'Daily.md'), '# {{date:dddd, D MMMM YYYY}}\n\n## 📝 Log (dump)\n\n## ✅ Done\n');
  assert.deepEqual(await capture({ text: 'first', task: false }), { date: '2026-12-09', created: true });
  assert.equal(fs.readFileSync(note, 'utf8'), '# Wednesday, 9 December 2026\n\n## 📝 Log (dump)\n- first\n\n## ✅ Done\n');
});

test('capture makes a plain note when there is no template', async (t) => {
  const { capture, note } = vault(t);
  await capture({ text: 'first' });
  assert.equal(fs.readFileSync(note, 'utf8'), '# 2026-12-09\n\n## 📝 Log\n- first\n');
});

test('captures at the same time all land, one after another', async (t) => {
  const { capture, note } = vault(t);
  fs.writeFileSync(note, NOTE);
  await Promise.all(['a', 'b', 'c', 'd'].map((text) => capture({ text })));
  assert.match(fs.readFileSync(note, 'utf8'), /- second thing\n- a\n- b\n- c\n- d\n/);
});

test('capture refuses empty text', async (t) => {
  const { capture } = vault(t);
  await assert.rejects(capture({ text: ' ' }), { code: 'bad_capture' });
});

test('POST /api/capture needs the token and adds the line', async (t) => {
  const { capture, note } = vault(t);
  fs.writeFileSync(note, NOTE);
  const server = await listen(createApp({ token: TEST_TOKEN, capture }));
  t.after(() => server.close());
  const post = (body, headers = { authorization: `Bearer ${TEST_TOKEN}` }) =>
    fetch(`${server.url}/api/capture`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) });
  assert.equal((await post({ text: 'x' }, {})).status, 401);
  assert.equal((await post({ text: '' })).status, 400);
  const res = await post({ text: 'from the phone', task: true });
  assert.deepEqual(await res.json(), { date: '2026-12-09', created: false });
  assert.match(fs.readFileSync(note, 'utf8'), /- \[ \] from the phone\n/);
});
