import fs from 'node:fs/promises';
import path from 'node:path';
import { localDateString } from './dailyNote.js';

// Quick capture: adds one line to today's daily note. It only ever inserts a
// new line at the end of one section; nothing already in the note changes.

export const MAX_CAPTURE = 500;

/** "- text" or "- [ ] text", on one line; null when there's nothing to add. */
export function captureLine(text, { task = false } = {}) {
  if (typeof text !== 'string') return null;
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean || clean.length > MAX_CAPTURE) return null;
  return task ? `- [ ] ${clean}` : `- ${clean}`;
}

const HEADING = /^(#{1,6})\s+(.*)$/;

/**
 * Inserts `line` after the last non-blank line of the first section whose
 * heading starts with `heading` (e.g. "📝 Log" matches "📝 Log (dump anything
 * here)"). Without such a section, adds one at the end of the note.
 */
export function insertUnder(markdown, heading, line) {
  const eol = markdown.includes('\r\n') ? '\r\n' : '\n';
  const lines = markdown.split(/\r?\n/);
  let inCode = false;
  let start = -1;
  let level = 0;
  let end = lines.length;
  for (let i = 0; i < lines.length; i++) {
    if (/^\s*(```|~~~)/.test(lines[i])) inCode = !inCode;
    if (inCode) continue;
    const match = HEADING.exec(lines[i]);
    if (!match) continue;
    if (start === -1) {
      if (match[2].trim().startsWith(heading)) {
        start = i;
        level = match[1].length;
      }
    } else if (match[1].length <= level) {
      end = i;
      break;
    }
  }

  if (start === -1) {
    const body = markdown.replace(/\s+$/, '');
    return `${body}${body ? `${eol}${eol}` : ''}## ${heading}${eol}${line}${eol}`;
  }
  let last = start;
  for (let i = start + 1; i < end; i++) if (lines[i].trim()) last = i;
  lines.splice(last + 1, 0, line);
  return lines.join(eol);
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** The moment.js-style tokens Obsidian's {{date:...}} uses most. */
export function formatDate(date, format) {
  const pad = (n) => String(n).padStart(2, '0');
  const tokens = {
    YYYY: String(date.getFullYear()),
    MMMM: MONTHS[date.getMonth()],
    MMM: MONTHS[date.getMonth()].slice(0, 3),
    MM: pad(date.getMonth() + 1),
    M: String(date.getMonth() + 1),
    dddd: DAYS[date.getDay()],
    ddd: DAYS[date.getDay()].slice(0, 3),
    DD: pad(date.getDate()),
    D: String(date.getDate()),
    HH: pad(date.getHours()),
    mm: pad(date.getMinutes()),
  };
  return format.replace(/YYYY|MMMM|MMM|MM|M|dddd|ddd|DD|D|HH|mm/g, (t) => tokens[t]);
}

/** Fills Obsidian's {{date}}, {{date:FORMAT}}, {{time}} and {{title}} in a template. */
export function fillTemplate(template, date) {
  return template
    .replace(/\{\{\s*date\s*:\s*([^}]+?)\s*\}\}/g, (_, format) => formatDate(date, format))
    .replace(/\{\{\s*date\s*\}\}/g, localDateString(date))
    .replace(/\{\{\s*time\s*\}\}/g, formatDate(date, 'HH:mm'))
    .replace(/\{\{\s*title\s*\}\}/g, localDateString(date));
}

/**
 * Returns capture({ text, task }) -> { date, created }. Writes one at a time,
 * and starts over if the note changed (Obsidian saving) while it was working.
 */
export function createCapture({ vaultPath, folder, templateFile, heading = '📝 Log', now = () => new Date(), fsp = fs }) {
  let queue = Promise.resolve();

  async function readTemplate(date) {
    try {
      return fillTemplate(await fsp.readFile(templateFile, 'utf8'), date);
    } catch {
      return `# ${localDateString(date)}\n`;
    }
  }

  async function write(line) {
    const date = now();
    const name = localDateString(date);
    const file = path.join(vaultPath, folder, `${name}.md`);
    for (let attempt = 0; attempt < 3; attempt++) {
      let before = null;
      let markdown;
      try {
        before = await fsp.stat(file);
        markdown = await fsp.readFile(file, 'utf8');
      } catch (err) {
        if (err.code !== 'ENOENT') throw err;
      }
      if (before === null) {
        // No note yet: make it from the template. 'wx' never replaces one Obsidian just made.
        try {
          await fsp.writeFile(file, insertUnder(await readTemplate(date), heading, line), { flag: 'wx' });
          return { date: name, created: true };
        } catch (err) {
          if (err.code === 'EEXIST') continue;
          throw err;
        }
      }
      const next = insertUnder(markdown, heading, line);
      const check = await fsp.stat(file);
      if (check.mtimeMs !== before.mtimeMs || check.size !== before.size) continue;
      await fsp.writeFile(file, next);
      return { date: name, created: false };
    }
    const err = new Error('the daily note kept changing');
    err.code = 'note_busy';
    throw err;
  }

  return ({ text, task }) => {
    const line = captureLine(text, { task: task === true });
    if (!line) return Promise.reject(Object.assign(new Error('nothing to add'), { code: 'bad_capture' }));
    const run = queue.then(() => write(line));
    queue = run.catch(() => {});
    return run;
  };
}
