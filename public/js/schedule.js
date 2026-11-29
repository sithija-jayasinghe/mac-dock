import { api, UnauthorizedError } from './api.js';

const root = document.getElementById('schedule');
const count = document.getElementById('schedule-count');
const COLLAPSED_LIMIT = 3;
const REFRESH_MS = 60_000;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// "📝 Log (dump anything here, messy is fine)" → "📝 Log"
function shortHeading(heading) {
  return heading.replace(/\s*\([^)]*\)\s*$/, '');
}

// Puts a leading emoji in its own span so it gets consistent spacing.
function heading(text) {
  const h = el('h3', 'schedule-heading');
  const match = /^(\p{Extended_Pictographic}\uFE0F?)\s*(.*)$/u.exec(text);
  if (match) {
    h.append(el('span', 'schedule-heading-emoji', match[1]), match[2]);
  } else {
    h.textContent = text;
  }
  return h;
}

function timeLabel({ start, end }) {
  return end ? `${start}–${end}` : start;
}

function item(entry) {
  const li = el('li', 'task');
  if (entry.done) li.classList.add('task-done');
  if (entry.done === null) li.classList.add('task-event');

  const mark = el('span', 'task-mark');
  mark.setAttribute('aria-hidden', 'true');
  li.append(mark);

  const body = el('span', 'task-body');
  if (entry.start) body.append(el('span', 'task-time', timeLabel(entry)));
  body.append(el('span', 'task-text', entry.text));
  li.append(body);

  const state = entry.done === null ? 'Event' : entry.done ? 'Done' : 'To do';
  li.setAttribute('aria-label', `${state}: ${entry.start ? `${timeLabel(entry)} ` : ''}${entry.text}`);
  li.addEventListener('click', () => li.classList.toggle('task-expanded'));
  return li;
}

function list(entries, className = 'task-list') {
  const ul = el('ul', className);
  const extra = entries.length - COLLAPSED_LIMIT;
  entries.forEach((entry, i) => {
    const li = item(entry);
    if (extra > 1 && i >= COLLAPSED_LIMIT) li.hidden = true;
    ul.append(li);
  });
  if (extra > 1) {
    const more = el('button', 'show-more', `Show ${extra} more`);
    more.type = 'button';
    more.addEventListener('click', () => {
      ul.querySelectorAll('li[hidden]').forEach((li) => (li.hidden = false));
      more.remove();
    });
    ul.append(more);
  }
  return ul;
}

function message(text) {
  root.replaceChildren(el('p', 'schedule-empty', text));
}

function render(note) {
  count.textContent = note.counts.total ? `${note.counts.done} of ${note.counts.total} done` : '';

  if (!note.found) return message(`No daily note for ${note.date} yet.`);
  if (!note.sections.length) return message('Nothing on the list today.');

  const parts = [];
  if (note.timeline.length) {
    parts.push(heading('🕒 Timeline'), list(note.timeline));
  }
  for (const section of note.sections) {
    const entries = note.timeline.length ? section.items.filter((i) => !i.start) : section.items;
    if (!entries.length) continue;
    parts.push(heading(shortHeading(section.heading ?? 'Tasks')), list(entries));
  }
  root.replaceChildren(...parts);
}

let lastJson = '';

export async function renderSchedule() {
  try {
    const note = await api('/schedule/today');
    const json = JSON.stringify(note);
    if (json === lastJson) return;
    lastJson = json;
    render(note);
  } catch (err) {
    lastJson = '';
    count.textContent = '';
    message("Couldn't read today's note.");
    if (err instanceof UnauthorizedError) throw err;
  }
}

let timer;
export function startScheduleRefresh() {
  clearInterval(timer);
  timer = setInterval(() => renderSchedule().catch(() => {}), REFRESH_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') renderSchedule().catch(() => {});
  });
}
