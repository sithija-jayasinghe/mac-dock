import { api, UnauthorizedError } from './api.js';
import { currentScreen } from './screens.js';
import { toast } from './toast.js';

// Sessions and approvals are read locally, so they can refresh often; usage is
// cached on the Mac for a few minutes, so asking more often gains nothing.
const REFRESH_MS = 5_000;
const USAGE_MS = 60_000;

const meta = document.getElementById('agent-meta');
const openButton = document.getElementById('agent-open');
const rings = document.getElementById('usage-rings');
const needs = {
  section: document.getElementById('needs'),
  list: document.getElementById('needs-list'),
  count: document.getElementById('needs-count'),
};
const sessions = { list: document.getElementById('sessions-list'), count: document.getElementById('sessions-count') };
const finished = document.getElementById('finished-list');

const ERRORS = {
  claude_missing: 'Claude Code is not installed on the Mac.',
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

// 95_000 -> "1 min", 4_000_000 -> "1 h 7 min"
function duration(ms) {
  const minutes = Math.max(0, Math.round(ms / 60_000));
  if (minutes < 1) return 'under a min';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`;
  return `${Math.floor(hours / 24)} d ${hours % 24} h`;
}

function ago(t, now = Date.now()) {
  const ms = now - t;
  return ms < 60_000 ? 'just now' : `${duration(ms)} ago`;
}

const title = (item) => item.name ?? item.project ?? 'Claude session';
// The project shows under a named session; an unnamed one already shows it as the title.
const subtitle = (item) => (item.name && item.project ? item.project : '');

function row({ dot, name, sub, state, stateClass, side }) {
  const li = el('li', 'agent-row');
  li.append(el('span', `agent-dot ${dot}`));
  const main = el('span', 'agent-main');
  main.append(el('span', 'agent-name', name));
  if (sub) main.append(el('span', 'agent-sub', sub));
  li.append(main);
  const right = el('span', 'agent-side');
  if (state) right.append(el('span', `agent-state ${stateClass ?? ''}`, state));
  for (const s of side) right.append(s);
  li.append(right);
  return li;
}

// Claude's question card arrives as a permission request for this tool.
const QUESTION_TOOLS = new Set(['AskUserQuestion']);

function waitingFor(tool) {
  if (!tool) return 'Waiting for your approval';
  if (QUESTION_TOOLS.has(tool)) return 'Has a question for you';
  return `Wants to use ${tool}`;
}

// Allow needs a second tap within this time, so a stray tap can't run a command.
const ARM_MS = 4_000;
let armed = null; // { id, timer }
let answering = false;

// A new request can take the place of the one just answered, right under a finger
// that is still tapping. Its Allow does nothing until this long has passed without
// a tap, so taps meant for the last request can't allow the next one.
const SETTLE_MS = 1_000;
const settled = new Map(); // approval id -> when its Allow starts working

function disarm() {
  if (armed) clearTimeout(armed.timer);
  armed = null;
}

async function answer(id, decision) {
  disarm();
  answering = true;
  try {
    await api(`/agent/approvals/${encodeURIComponent(id)}`, { method: 'POST', body: JSON.stringify({ decision }) });
    toast(decision === 'allow' ? 'Allowed' : 'Denied');
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    toast(err.status === 410 ? 'Already answered or back on the Mac' : "Couldn't reach the Mac");
  } finally {
    answering = false;
    renderAgent({ force: true }).catch(() => {});
  }
}

function approvalBlock(approval, now) {
  const box = el('div', 'approval');
  if (approval.detail) box.append(el('code', 'approval-detail', approval.detail));
  const actions = el('div', 'approval-actions');
  const deny = el('button', 'approval-btn is-deny', 'Deny');
  deny.type = 'button';
  const allow = el('button', 'approval-btn is-allow', 'Allow');
  allow.type = 'button';
  const isArmed = armed?.id === approval.id;
  allow.classList.toggle('is-armed', isArmed);
  if (isArmed) allow.textContent = 'Tap again to allow';
  deny.addEventListener('click', () => answer(approval.id, 'deny'));
  if (!settled.has(approval.id)) settled.set(approval.id, now + SETTLE_MS);
  let settling;
  const settle = () => {
    clearTimeout(settling);
    const wait = settled.get(approval.id) - Date.now();
    allow.classList.toggle('is-settling', wait > 0);
    if (wait > 0) settling = setTimeout(settle, wait);
  };
  settle();
  allow.addEventListener('click', () => {
    if (Date.now() < settled.get(approval.id)) {
      settled.set(approval.id, Date.now() + SETTLE_MS);
      return settle();
    }
    if (armed?.id === approval.id) return answer(approval.id, 'allow');
    disarm();
    armed = {
      id: approval.id,
      // Redraw rather than touch this button: a refresh may have replaced it.
      timer: setTimeout(() => {
        disarm();
        renderAgent().catch(() => {});
      }, ARM_MS),
    };
    allow.classList.add('is-armed');
    allow.textContent = 'Tap again to allow';
  });
  actions.append(deny, allow);
  box.append(actions);
  const left = Date.parse(approval.expiresAt) - now;
  box.append(el('span', 'approval-note', `Goes back to the Mac in ${duration(left)}`));
  return box;
}

function needsRow(item, now) {
  const tool = waitingFor(item.tool);
  const li = row({
    dot: 'is-waiting',
    name: title(item),
    sub: [subtitle(item), tool].filter(Boolean).join(' · '),
    state: duration(now - item.since),
    stateClass: 'is-waiting',
    side: [],
  });
  if (item.approval) {
    li.classList.add('has-approval');
    li.append(approvalBlock(item.approval, now));
  }
  return li;
}

const STATES = { working: 'Working', waiting: 'Waiting on you', idle: 'Idle' };

function sessionRow(s, now) {
  const side = [];
  if (s.since) side.push(el('span', s.long ? 'agent-long' : '', s.long ? `${duration(now - s.since)} · long run` : duration(now - s.since)));
  return row({
    dot: `is-${s.status}`,
    name: title(s),
    sub: subtitle(s),
    state: STATES[s.status] ?? s.status,
    stateClass: s.status === 'waiting' ? 'is-waiting' : '',
    side,
  });
}

function finishedRow(f, now) {
  return row({
    dot: 'is-done',
    name: title(f),
    sub: [subtitle(f), f.took ? `took ${duration(f.took)}` : ''].filter(Boolean).join(' · '),
    state: 'Done',
    side: [el('span', '', ago(f.at, now))],
  });
}

function empty(text) {
  return el('li', 'dev-empty', text);
}

export async function renderAgent({ force = false } = {}) {
  let data;
  try {
    data = await api('/agent');
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    meta.textContent = '';
    needs.section.hidden = true;
    sessions.count.textContent = '';
    sessions.list.replaceChildren(empty("Couldn't reach the Mac."));
    finished.replaceChildren();
    return;
  }

  // Redrawn every refresh so the durations keep ticking.
  const now = Date.now();

  needs.section.hidden = data.needsYou.length === 0;
  needs.count.textContent = data.needsYou.length > 1 ? String(data.needsYou.length) : '';
  // Don't redraw under a finger mid-tap or while an answer is on its way. Once it's
  // answered, always redraw: an old card left on screen invites more taps.
  if (!answering && (force || !needs.list.matches(':active'))) {
    needs.list.replaceChildren(...data.needsYou.map((n) => needsRow(n, now)));
  }
  if (armed && !data.needsYou.some((n) => n.approval?.id === armed.id)) disarm();
  for (const id of settled.keys()) {
    if (!data.needsYou.some((n) => n.approval?.id === id)) settled.delete(id);
  }

  if (!data.sessions) {
    sessions.count.textContent = '';
    sessions.list.replaceChildren(empty(ERRORS[data.error] ?? "Couldn't list Claude sessions."));
    meta.textContent = '';
  } else {
    const working = data.sessions.filter((s) => s.status === 'working').length;
    sessions.count.textContent = data.sessions.length ? String(data.sessions.length) : '';
    sessions.list.replaceChildren(
      ...(data.sessions.length ? data.sessions.map((s) => sessionRow(s, now)) : [empty('No Claude sessions open.')]),
    );
    const waiting = data.needsYou.length;
    meta.textContent = [
      waiting ? `${waiting} waiting` : '',
      working ? `${working} working` : '',
      !waiting && !working ? 'All quiet' : '',
    ]
      .filter(Boolean)
      .join(' · ');
  }

  if (!data.hooks) {
    finished.replaceChildren(empty('Run "npm run agent:install" on the Mac to see approvals and finished tasks.'));
  } else {
    finished.replaceChildren(
      ...(data.finished.length ? data.finished.map((f) => finishedRow(f, now)) : [empty('Nothing finished in the last 12 hours.')]),
    );
  }
}

const RING_R = 46;
const RING_C = 2 * Math.PI * RING_R;

function ring(label, window, now) {
  const wrap = el('div', 'ring');
  const percent = window.percent;
  wrap.classList.toggle('is-high', percent >= 80 && percent < 95);
  wrap.classList.toggle('is-full', percent >= 95);
  const dial = el('div', 'ring-dial');
  dial.innerHTML = `<svg viewBox="0 0 112 112" aria-hidden="true">
    <circle class="ring-track" cx="56" cy="56" r="${RING_R}"/>
    <circle class="ring-fill" cx="56" cy="56" r="${RING_R}" stroke-dasharray="${RING_C}" stroke-dashoffset="${RING_C}"/>
  </svg>`;
  const value = el('span', 'ring-value', String(percent));
  value.append(el('small', '', '%'));
  dial.append(value);
  wrap.append(dial, el('span', 'ring-label', label));
  const resets = window.resetsAt ? `Resets in ${duration(Date.parse(window.resetsAt) - now)}` : '';
  wrap.append(el('span', 'ring-reset', resets));
  wrap.setAttribute('role', 'img');
  wrap.setAttribute('aria-label', `${label}: ${percent}% used. ${resets}`);
  // Animate from empty on the next frame.
  requestAnimationFrame(() => {
    wrap.querySelector('.ring-fill').style.strokeDashoffset = String(RING_C * (1 - Math.min(100, percent) / 100));
  });
  return wrap;
}

let lastUsage = '';

export async function renderUsage() {
  let usage;
  try {
    usage = await api('/agent/usage');
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    lastUsage = '';
    rings.replaceChildren(el('p', 'dev-empty', ERRORS[err.body?.error] ?? "Couldn't read usage."));
    return;
  }
  const now = Date.now();
  // Redraw only when a number changes (or every few minutes for the countdown).
  const key = JSON.stringify([usage.session, usage.week, Math.floor(now / 300_000)]);
  if (key === lastUsage) return;
  lastUsage = key;
  const parts = [];
  if (usage.session) parts.push(ring('5-hour', usage.session, now));
  if (usage.week) parts.push(ring('Week', usage.week, now));
  rings.replaceChildren(...(parts.length ? parts : [el('p', 'dev-empty', 'No usage limits reported.')]));
}

async function openOnMac() {
  openButton.disabled = true;
  try {
    await api('/agent/open', { method: 'POST' });
    toast('Opened Claude on the Mac');
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    toast("Couldn't open Claude", { error: true });
  } finally {
    openButton.disabled = false;
  }
}

let timer;
let usageTimer;
export function startAgentRefresh() {
  openButton.addEventListener('click', () => openOnMac().catch(() => {}));

  const showing = () => document.visibilityState === 'visible' && currentScreen() === 'screen-agent';
  const tick = () => {
    if (showing()) renderAgent().catch(() => {});
  };
  const tickUsage = () => {
    if (showing()) renderUsage().catch(() => {});
  };
  clearInterval(timer);
  clearInterval(usageTimer);
  timer = setInterval(tick, REFRESH_MS);
  usageTimer = setInterval(tickUsage, USAGE_MS);
  for (const event of ['screenchange', 'visibilitychange']) {
    document.addEventListener(event, tick);
    document.addEventListener(event, tickUsage);
  }
}
