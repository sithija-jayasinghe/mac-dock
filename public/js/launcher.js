import { api } from './api.js';
import { toast } from './toast.js';

const grid = document.getElementById('app-grid');

function tile({ id, label }) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'app-tile';
  button.dataset.id = id;

  const icon = document.createElement('span');
  icon.className = 'app-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = label.charAt(0).toUpperCase();

  // Overlay for launch feedback (spinner, then a check), kept when the icon loads.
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

const MIN_SPIN_MS = 450;
const DONE_MS = 1100;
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
  await wait(Math.max(0, MIN_SPIN_MS - (Date.now() - started)));
  button.classList.remove('is-launching');
  button.classList.add(ok ? 'is-launched' : 'is-failed');
  if (!ok) toast(`Couldn't open ${label}`, { error: true });
  button.setAttribute('aria-label', ok ? `${label}, opened` : `${label}, couldn't open`);
  await wait(DONE_MS);
  button.classList.remove('is-launched', 'is-failed');
  button.removeAttribute('aria-label');
  button.disabled = false;
}

export async function renderLauncher() {
  const { apps } = await api('/apps');
  grid.replaceChildren(...apps.map(tile));
  if (!apps.length) {
    const empty = document.createElement('p');
    empty.className = 'muted';
    empty.textContent = 'No apps yet. Add some to apps.json.';
    grid.append(empty);
  }
}
