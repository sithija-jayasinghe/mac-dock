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

  const img = new Image();
  img.alt = '';
  img.decoding = 'async';
  img.addEventListener('load', () => icon.replaceChildren(img), { once: true });
  img.src = `/api/apps/${encodeURIComponent(id)}/icon`;

  const name = document.createElement('span');
  name.className = 'app-label';
  name.textContent = label;

  button.append(icon, name);
  button.addEventListener('click', () => launch(button, label));
  return button;
}

async function launch(button, label) {
  if (button.disabled) return;
  button.disabled = true;
  try {
    await api(`/apps/${encodeURIComponent(button.dataset.id)}/launch`, { method: 'POST' });
    toast(`Opened ${label}`);
  } catch {
    toast(`Couldn't open ${label}`, { error: true });
  } finally {
    button.disabled = false;
  }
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
