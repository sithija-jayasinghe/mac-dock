import { api, UnauthorizedError } from './api.js';
import { currentScreen } from './screens.js';

// Matches the server's 30 s cache of GitHub, so polling faster gains nothing.
const REFRESH_MS = 30_000;

const meta = document.getElementById('dev-meta');
const refresh = document.getElementById('dev-refresh');
const lists = {
  mine: { list: document.getElementById('pr-mine'), count: document.getElementById('pr-mine-count') },
  review: { list: document.getElementById('pr-review'), count: document.getElementById('pr-review-count') },
};

const EMPTY = {
  mine: 'No open pull requests.',
  review: 'Nothing waiting on you.',
};

const ERRORS = {
  gh_missing: 'Install the GitHub CLI (gh) on the Mac to see pull requests.',
  gh_auth: 'Run "gh auth login" on the Mac to see pull requests.',
};

const CHECKS = { passing: 'Checks passing', failing: 'Checks failing', running: 'Checks running' };
const REVIEWS = { approved: 'Approved', changes: 'Changes requested', required: 'Needs review' };

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function ago(iso, now = Date.now()) {
  const minutes = Math.round((now - new Date(iso).getTime()) / 60_000);
  if (!Number.isFinite(minutes)) return '';
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} d ago`;
}

function chip(kind, text) {
  return el('span', `chip chip-${kind}`, text);
}

function row(pr) {
  const li = el('li');
  const link = el('a', 'pr-row');
  link.href = pr.url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';

  const where = el('span', 'pr-where');
  where.append(el('span', 'pr-repo', pr.repo.split('/').pop()), el('span', '', `#${pr.number}`));
  if (pr.updatedAt) where.append(el('span', '', ago(pr.updatedAt)));

  const chips = el('span', 'pr-chips');
  if (pr.checks) {
    // Landscape hides the word "Checks" to leave room for the repo's name.
    const [word, state] = CHECKS[pr.checks].split(' ');
    const node = chip(pr.checks, '');
    node.append(el('span', 'chip-word', word), el('span', 'chip-state', state));
    chips.append(node);
  }
  if (pr.review) chips.append(chip(pr.review, REVIEWS[pr.review]));
  if (pr.draft) chips.append(chip('draft', 'Draft'));

  link.append(where, el('span', 'pr-title', pr.title));
  if (chips.childElementCount) link.append(chips);

  const state = [pr.checks && CHECKS[pr.checks], pr.review && REVIEWS[pr.review], pr.draft && 'Draft'].filter(Boolean);
  link.setAttribute('aria-label', `${pr.repo} #${pr.number}: ${pr.title}. ${state.join(', ')}`);
  li.append(link);
  return li;
}

function renderGroup(key, prs) {
  const { list, count } = lists[key];
  count.textContent = prs.length ? String(prs.length) : '';
  list.replaceChildren(...(prs.length ? prs.map(row) : [el('li', 'dev-empty', EMPTY[key])]));
}

function showMessage(text) {
  for (const { list, count } of Object.values(lists)) {
    count.textContent = '';
    list.replaceChildren(el('li', 'dev-empty', text));
  }
}

function timeOf(iso) {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

let lastJson = '';
let loading = false;

export async function renderDev({ fresh = false } = {}) {
  if (loading) return;
  loading = true;
  refresh.classList.add('is-loading');
  try {
    const data = await api(`/dev/prs${fresh ? '?fresh=1' : ''}`);
    meta.textContent = `Updated ${timeOf(data.fetchedAt)}`;
    const json = JSON.stringify([data.mine, data.review]);
    if (json !== lastJson) {
      lastJson = json;
      renderGroup('mine', data.mine);
      renderGroup('review', data.review);
    }
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    lastJson = '';
    meta.textContent = '';
    showMessage(ERRORS[err.body?.error] ?? "Couldn't reach GitHub. Check that the Mac is online.");
  } finally {
    loading = false;
    refresh.classList.remove('is-loading');
  }
}

let timer;
export function startDevRefresh() {
  refresh.addEventListener('click', () => renderDev({ fresh: true }).catch(() => {}));

  const tick = () => {
    if (document.visibilityState === 'visible' && currentScreen() === 'screen-dev') renderDev().catch(() => {});
  };
  clearInterval(timer);
  timer = setInterval(tick, REFRESH_MS);
  document.addEventListener('screenchange', tick);
  document.addEventListener('visibilitychange', tick);
}
