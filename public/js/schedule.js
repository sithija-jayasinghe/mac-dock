import { api, UnauthorizedError } from './api.js';

const REFRESH_MS = 60_000;
const RING_LENGTH = 97.4; // 2πr for r = 15.5

const root = document.getElementById('schedule');
const count = document.getElementById('schedule-count');
const upNext = document.getElementById('up-next');
const todayCard = document.getElementById('today-card');
const todaySummary = document.getElementById('today-summary');
const sheet = document.getElementById('sheet');

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// "📝 Log (dump anything here, messy is fine)" → "Log": the UI uses no emoji.
function shortHeading(heading) {
  return heading
    .replace(/^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|\uFE0F|\u200D)+\s*/u, '')
    .replace(/\s*\([^)]*\)\s*$/, '');
}

function heading(text) {
  return el('h3', 'schedule-heading', text);
}

function timeLabel({ start, end }) {
  return end ? `${start}–${end}` : start;
}

function minutesOf(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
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

function list(entries) {
  const ul = el('ul', 'task-list');
  ul.append(...entries.map(item));
  return ul;
}

function message(text) {
  root.replaceChildren(el('p', 'schedule-empty', text));
}

// ---------- Full list (in the sheet) ----------

function renderList(note) {
  count.textContent = note.counts.total ? `${note.counts.done} of ${note.counts.total} done` : '';
  if (!note.found) return message(`No daily note for ${note.date} yet.`);
  if (!note.sections.length) return message('Nothing on the list today.');

  const parts = [];
  if (note.timeline.length) parts.push(heading('Timeline'), list(note.timeline));
  for (const section of note.sections) {
    const entries = note.timeline.length ? section.items.filter((i) => !i.start) : section.items;
    if (!entries.length) continue;
    parts.push(heading(shortHeading(section.heading ?? 'Tasks')), list(entries));
  }
  root.replaceChildren(...parts);
}

// ---------- Today card ----------

function openTasks(note) {
  return note.sections.flatMap((s) => s.items).filter((i) => i.done === false);
}

function renderTodayCard(note) {
  const { total, done } = note.counts;
  const open = total - done;
  const fraction = total ? done / total : 0;
  todayCard.style.setProperty('--ring-offset', String(RING_LENGTH * (1 - fraction)));

  if (!note.found) {
    todaySummary.textContent = 'No note yet';
  } else if (!total) {
    todaySummary.textContent = 'No tasks';
  } else {
    todaySummary.textContent = open ? `${open} open · ${done} done` : `All ${total} done`;
  }
  todayCard.setAttribute('aria-label', `Today, ${todaySummary.textContent}. Show all tasks`);
}

// ---------- Up next ----------

function setUpNext(label, title, meta, clear = false) {
  upNext.querySelector('.up-next-label').textContent = label;
  upNext.querySelector('.up-next-title').textContent = title;
  upNext.querySelector('.up-next-meta').textContent = meta;
  upNext.classList.toggle('is-clear', clear);
}

function inMinutes(minutes) {
  if (minutes < 60) return `in ${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `in ${h} h ${m} min` : `in ${h} h`;
}

function renderUpNext(note, now = new Date()) {
  if (!note) return;
  if (!note.found) return setUpNext('Today', 'No daily note yet', 'Create one in Obsidian to see it here.');

  const nowMin = now.getHours() * 60 + now.getMinutes();
  const timed = note.timeline.filter((i) => i.done !== true);
  const current = timed.find((i) => i.end && minutesOf(i.start) <= nowMin && nowMin < minutesOf(i.end));
  if (current) return setUpNext(`Now · until ${current.end}`, current.text, `Started ${current.start}`);

  const next = timed.find((i) => minutesOf(i.start) >= nowMin);
  const open = openTasks(note);
  if (next) {
    const others = open.filter((t) => t !== next).length;
    return setUpNext(
      `Up next · ${inMinutes(minutesOf(next.start) - nowMin)}`,
      `${next.start} ${next.text}`,
      others ? `then ${others} open task${others === 1 ? '' : 's'}` : 'Nothing else open',
    );
  }
  if (open.length) {
    const rest = open.length - 1;
    return setUpNext('Next task', open[0].text, rest ? `${rest} more open` : 'Last one today');
  }
  const { done } = note.counts;
  return setUpNext('All clear', 'Nothing left today', done ? `${done} done` : 'Enjoy the quiet', true);
}

// ---------- Sheet ----------

function openSheet() {
  sheet.hidden = false;
  sheet.classList.remove('is-closing');
  sheet.querySelector('.sheet-close').focus({ preventScroll: true });
}

function closeSheet() {
  if (sheet.hidden) return;
  sheet.classList.add('is-closing');
  setTimeout(() => {
    sheet.hidden = true;
    sheet.classList.remove('is-closing');
    todayCard.focus({ preventScroll: true });
  }, 240);
}

todayCard.addEventListener('click', openSheet);
sheet.addEventListener('click', (event) => {
  if (event.target.closest('[data-close]')) closeSheet();
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeSheet();
});

// ---------- Loading ----------

let lastJson = '';
let lastNote = null;

export async function renderSchedule() {
  try {
    const note = await api('/schedule/today');
    const json = JSON.stringify(note);
    if (json !== lastJson) {
      lastJson = json;
      lastNote = note;
      renderList(note);
      renderTodayCard(note);
    }
    renderUpNext(lastNote);
  } catch (err) {
    lastJson = '';
    count.textContent = '';
    message("Couldn't read today's note.");
    setUpNext('Today', "Couldn't read today's note", 'Check that the Mac is on.');
    todaySummary.textContent = 'Unavailable';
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
