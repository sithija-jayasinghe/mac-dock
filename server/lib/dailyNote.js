import fs from 'node:fs/promises';
import path from 'node:path';

const HEADING = /^(#{1,6})\s+(.*?)\s*#*\s*$/;
const TASK = /^\s*[-*+]\s+\[([ xX])\]\s*(.*)$/;
const BULLET = /^\s*[-*+]\s+(.*)$/;
// "09:30 Gym", "9:30am Gym", "14:00-15:30 Call", "14:00 – 15:30 Call"
const TIME = /^(\d{1,2}):(\d{2})\s*(am|pm)?(?:\s*[-–—]\s*(\d{1,2}):(\d{2})\s*(am|pm)?)?\s+(.+)$/i;

// YYYY-MM-DD in the Mac's local time zone (toISOString would use UTC).
export function localDateString(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function to24h(hours, minutes, meridiem) {
  let h = Number(hours);
  const m = Number(minutes);
  if (meridiem) {
    if (h < 1 || h > 12) return null;
    h = (h % 12) + (meridiem.toLowerCase() === 'pm' ? 12 : 0);
  }
  if (h > 23 || m > 59) return null;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function parseTime(text) {
  const match = TIME.exec(text);
  if (!match) return null;
  const [, h1, m1, ap1, h2, m2, ap2, rest] = match;
  const start = to24h(h1, m1, ap1 ?? ap2);
  if (!start) return null;
  const end = h2 ? to24h(h2, m2, ap2 ?? ap1) : null;
  if (h2 && !end) return null;
  return { start, end, text: rest };
}

// Turns Obsidian/Markdown inline syntax into plain display text.
export function cleanInline(text) {
  return text
    .replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, '$2')
    .replace(/\[\[([^\]]+)\]\]/g, (_, target) => target.split('/').pop().replace(/#.*/, ''))
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/(\*\*|__)(.+?)\1/g, '$2')
    .replace(/(?<![\w*])([*_])(?!\s)(.+?)(?<!\s)\1(?![\w*])/g, '$2')
    .replace(/~~(.+?)~~/g, '$1')
    .replace(/==(.+?)==/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripFrontmatter(markdown) {
  return markdown.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
}

/**
 * Reads tasks (- [ ] / - [x]) and timed lines (a leading HH:MM) from a daily note,
 * grouped by heading. Plain bullets without a time are skipped.
 */
export function parseDailyNote(markdown) {
  let title = null;
  const sections = [];
  let current = { heading: null, items: [] };
  let inCode = false;

  for (const line of stripFrontmatter(markdown).split(/\r?\n/)) {
    if (/^\s*(```|~~~)/.test(line)) {
      inCode = !inCode;
      continue;
    }
    if (inCode) continue;

    const heading = HEADING.exec(line);
    if (heading) {
      const text = cleanInline(heading[2]);
      if (heading[1].length === 1 && title === null) {
        title = text;
      } else {
        if (current.items.length) sections.push(current);
        current = { heading: text, items: [] };
      }
      continue;
    }

    const task = TASK.exec(line);
    const bullet = task ? null : BULLET.exec(line);
    const raw = cleanInline(task ? task[2] : bullet ? bullet[1] : '');
    if (!raw) continue;

    const time = parseTime(raw);
    if (task) {
      current.items.push({
        text: time ? time.text : raw,
        done: task[1] !== ' ',
        ...(time && { start: time.start, end: time.end }),
      });
    } else if (time) {
      current.items.push({ text: time.text, done: null, start: time.start, end: time.end });
    }
  }
  if (current.items.length) sections.push(current);

  const timeline = sections
    .flatMap((s) => s.items)
    .filter((item) => item.start)
    .sort((a, b) => a.start.localeCompare(b.start));
  const tasks = sections.flatMap((s) => s.items).filter((item) => item.done !== null);

  return {
    title,
    sections,
    timeline,
    counts: { total: tasks.length, done: tasks.filter((t) => t.done).length },
  };
}

export async function readDailyNote({ vaultPath, folder, date }) {
  const file = path.join(vaultPath, folder, `${date}.md`);
  try {
    const markdown = await fs.readFile(file, 'utf8');
    return { date, found: true, ...parseDailyNote(markdown) };
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
    return { date, found: false, title: null, sections: [], timeline: [], counts: { total: 0, done: 0 } };
  }
}
