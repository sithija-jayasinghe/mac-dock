import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanInline, localDateString, parseDailyNote, readDailyNote } from '../server/lib/dailyNote.js';

const fixture = fs.readFileSync(new URL('./fixtures/daily-note.md', import.meta.url), 'utf8');
const note = parseDailyNote(fixture);

test('reads the H1 as the title and skips frontmatter', () => {
  assert.equal(note.title, 'Tuesday, 15 January 2030');
});

test('groups tasks and timed lines by heading, skipping empty sections', () => {
  assert.deepEqual(
    note.sections.map((s) => s.heading),
    ['🎯 Top 3 today', '📅 Plan', '📝 Log'],
  );
});

test('parses open and done tasks, skipping empty template tasks', () => {
  assert.deepEqual(note.sections[0].items, [
    { text: 'Finish the demo app slides', done: false },
    { text: 'Email Sam about the release date', done: true },
  ]);
});

test('parses times on tasks and plain bullets', () => {
  assert.deepEqual(note.sections[1].items, [
    { text: 'Standup', done: null, start: '09:30', end: null },
    { text: 'Design review', done: false, start: '14:00', end: '15:30' },
    { text: 'Gym', done: null, start: '19:15', end: null },
  ]);
});

test('builds a timeline sorted by start time', () => {
  assert.deepEqual(
    note.timeline.map((i) => `${i.start} ${i.text}`),
    ['09:30 Standup', '14:00 Design review', '19:15 Gym'],
  );
});

test('includes nested tasks and ignores code blocks', () => {
  assert.deepEqual(note.sections[2].items, [
    { text: 'todo: read the guide soon', done: false },
    { text: 'nested sub-task', done: true },
  ]);
});

test('counts tasks but not plain timed bullets', () => {
  assert.deepEqual(note.counts, { total: 5, done: 2 });
});

test('cleanInline strips Obsidian and Markdown syntax', () => {
  assert.equal(cleanInline('[[02 Work/ATLAS CRM]] and [[a|b]]'), 'ATLAS CRM and b');
  assert.equal(cleanInline('**bold** _it_ ~~old~~ `code`'), 'bold it old code');
  assert.equal(cleanInline('PR [#256](https://x.y/256) open'), 'PR #256 open');
  assert.equal(cleanInline('snake_case_name stays'), 'snake_case_name stays');
});

test('localDateString uses the local date, not UTC', () => {
  assert.equal(localDateString(new Date(2030, 0, 15, 23, 59)), '2030-01-15');
  assert.equal(localDateString(new Date(2030, 0, 1, 0, 5)), '2030-01-01');
});

test('readDailyNote returns found: false when the note does not exist', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'macdock-vault-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'Daily'));
  fs.writeFileSync(path.join(dir, 'Daily', '2030-01-15.md'), fixture);

  const found = await readDailyNote({ vaultPath: dir, folder: 'Daily', date: '2030-01-15' });
  assert.equal(found.found, true);
  assert.equal(found.date, '2030-01-15');
  assert.equal(found.sections.length, 3);

  const missing = await readDailyNote({ vaultPath: dir, folder: 'Daily', date: '2030-01-16' });
  assert.deepEqual(missing, {
    date: '2030-01-16',
    found: false,
    title: null,
    sections: [],
    timeline: [],
    counts: { total: 0, done: 0 },
  });
});
