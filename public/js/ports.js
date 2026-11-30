import { api, UnauthorizedError } from './api.js';
import { currentScreen } from './screens.js';
import { toast } from './toast.js';

// Listing ports is quick and local, so it can refresh more often than GitHub.
const REFRESH_MS = 10_000;
const ARMED_MS = 4_000;

const section = document.getElementById('running');
const list = document.getElementById('running-list');

const STOP_ICON = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg>';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function describe(server) {
  const name = server.project ?? server.command;
  return `${name} on port ${server.ports.join(', ')}`;
}

function resetButton(button) {
  button.classList.remove('is-armed');
  button.innerHTML = STOP_ICON;
}

async function stop(pill, server) {
  pill.classList.add('is-stopping');
  try {
    await api(`/dev/ports/${server.pid}/stop`, { method: 'POST' });
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    pill.classList.remove('is-stopping');
    pill.querySelector('.run-stop').disabled = false;
    toast(`Couldn't stop ${server.project ?? server.command}`, { error: true });
  }
  // Give the server a moment to exit before listing again.
  setTimeout(() => renderPorts().catch(() => {}), 800);
}

function pill(server) {
  const li = el('li', 'glass run-pill');
  li.append(el('span', 'run-dot'));
  if (server.project) li.append(el('span', 'run-project', server.project));
  li.append(el('span', 'run-port', server.ports.map((p) => `:${p}`).join(' ')));
  li.append(el('span', 'run-cmd', server.command));

  const button = el('button', 'run-stop');
  button.type = 'button';
  button.setAttribute('aria-label', `Stop ${describe(server)}`);
  resetButton(button);

  let disarm;
  button.addEventListener('click', () => {
    if (!button.classList.contains('is-armed')) {
      button.classList.add('is-armed');
      button.textContent = 'Stop';
      button.setAttribute('aria-label', `Tap again to stop ${describe(server)}`);
      disarm = setTimeout(() => {
        resetButton(button);
        button.setAttribute('aria-label', `Stop ${describe(server)}`);
      }, ARMED_MS);
      return;
    }
    clearTimeout(disarm);
    resetButton(button);
    button.disabled = true;
    stop(li, server).catch(() => {});
  });

  li.append(button);
  return li;
}

let lastJson = '';

export async function renderPorts() {
  let servers = [];
  try {
    ({ servers } = await api('/dev/ports'));
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    servers = [];
  }
  // Don't replace a pill that is waiting for its second tap; the next refresh catches up.
  if (list.querySelector('.run-stop.is-armed')) return;
  const json = JSON.stringify(servers);
  if (json === lastJson) return;
  lastJson = json;
  list.replaceChildren(...servers.map(pill));
  section.hidden = servers.length === 0;
}

let timer;
export function startPortsRefresh() {
  const tick = () => {
    if (document.visibilityState === 'visible' && currentScreen() === 'screen-dev') renderPorts().catch(() => {});
  };
  clearInterval(timer);
  timer = setInterval(tick, REFRESH_MS);
  document.addEventListener('screenchange', tick);
  document.addEventListener('visibilitychange', tick);
  document.getElementById('dev-refresh').addEventListener('click', tick);
}
