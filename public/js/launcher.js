import { api } from './api.js';
import { toast } from './toast.js';

const pager = document.getElementById('app-grid');
const dots = document.getElementById('app-dots');

// Apps per page: 4 x 3 in portrait, 4 x 2 in landscape (StandBy).
const landscape = window.matchMedia('(orientation: landscape) and (max-height: 600px)');
const perPage = () => (landscape.matches ? 8 : 12);
let tiles = [];

function tile({ id, label }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'app-tile';
  button.dataset.id = id;

  const icon = document.createElement('span');
  icon.className = 'app-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = label.charAt(0).toUpperCase();

  // The running dot shown under the icon after a launch, kept when the icon loads.
  const state = document.createElement('span');
  state.className = 'tile-state';
  icon.append(state);

  const img = new Image();
  img.alt = '';
  img.decoding = 'async';
  img.addEventListener('load', () => icon.replaceChildren(img, state), { once: true });
  img.src = `/api/apps/${encodeURIComponent(id)}/icon`;

  const name = document.createElement('span');
  name.className = 'app-label';
  name.textContent = label;

  button.append(icon, name);
  button.addEventListener('click', () => launch(button, label));
  return button;
}

// One bounce of the CSS dock-bounce animation. The icon stops only after
// whole bounces, so it never freezes in mid-air.
const BOUNCE_MS = 760;
const DONE_MS = 1600;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function launch(button, label) {
  if (button.disabled) return;
  button.disabled = true;
  button.classList.remove('is-launched', 'is-failed');
  button.classList.add('is-launching');
  const started = Date.now();
  let ok = false;
  try {
    await api(`/apps/${encodeURIComponent(button.dataset.id)}/launch`, { method: 'POST' });
    ok = true;
  } catch {
    ok = false;
  }
  const elapsed = Date.now() - started;
  await wait(Math.max(1, Math.ceil(elapsed / BOUNCE_MS)) * BOUNCE_MS - elapsed);
  button.classList.remove('is-launching');
  button.classList.add(ok ? 'is-launched' : 'is-failed');
  if (!ok) toast(`Couldn't open ${label}`, { error: true });
  button.setAttribute('aria-label', ok ? `${label}, opened` : `${label}, couldn't open`);
  await wait(DONE_MS);
  button.classList.remove('is-launched', 'is-failed');
  button.removeAttribute('aria-label');
  button.disabled = false;
}

// ---------- Pages ----------

function currentPage() {
  return pager.clientWidth ? Math.round(pager.scrollLeft / pager.clientWidth) : 0;
}

function showPage(index, behavior = 'smooth') {
  pager.scrollTo({ left: index * pager.clientWidth, behavior });
}

function updateDots() {
  const active = currentPage();
  [...dots.children].forEach((dot, i) => {
    const on = i === active;
    dot.classList.toggle('is-active', on);
    dot.setAttribute('aria-current', on ? 'true' : 'false');
  });
}

// Splits the tiles into pages. Reuses the same buttons, so a launch in
// progress keeps its state when the phone rotates.
function layout() {
  const size = perPage();
  const keep = currentPage();
  const pages = [];
  for (let i = 0; i < tiles.length; i += size) {
    const page = document.createElement('div');
    page.className = 'app-page';
    page.append(...tiles.slice(i, i + size));
    pages.push(page);
  }
  pager.replaceChildren(...pages);

  dots.replaceChildren(
    ...pages.map((_, i) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'page-dot';
      dot.setAttribute('aria-label', `Apps page ${i + 1} of ${pages.length}`);
      dot.addEventListener('click', () => showPage(i));
      return dot;
    }),
  );
  dots.hidden = pages.length < 2;
  showPage(Math.min(keep, pages.length - 1), 'instant');
  updateDots();
}

let scrollFrame = 0;
pager.addEventListener('scroll', () => {
  cancelAnimationFrame(scrollFrame);
  scrollFrame = requestAnimationFrame(updateDots);
}, { passive: true });
landscape.addEventListener('change', () => tiles.length && layout());

export async function renderLauncher() {
  const { apps } = await api('/apps');
  tiles = apps.map(tile);
  if (tiles.length) return layout();
  const empty = document.createElement('p');
  empty.className = 'muted';
  empty.textContent = 'No apps yet. Add some to apps.json.';
  pager.replaceChildren(empty);
  dots.replaceChildren();
  dots.hidden = true;
}
