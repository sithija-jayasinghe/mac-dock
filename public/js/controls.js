import { api, UnauthorizedError } from './api.js';
import { currentScreen } from './screens.js';
import { toast } from './toast.js';

const REFRESH_MS = 10_000;
const ARMED_MS = 4_000;

const meta = document.getElementById('mac-meta');
const volumeCard = document.querySelector('.volume');
const volumeValue = document.getElementById('volume-value');
const volumeFill = document.getElementById('volume-fill');
const down = document.getElementById('volume-down');
const mute = document.getElementById('volume-mute');
const up = document.getElementById('volume-up');
const awake = document.getElementById('awake');
const awakeState = document.getElementById('awake-state');
const lock = document.getElementById('lock');
const lockLabel = document.getElementById('lock-label');
const lockSub = document.getElementById('lock-sub');
const sleep = document.getElementById('sleep');
const sleepSub = document.getElementById('sleep-sub');
const micButton = document.getElementById('mic');
const micState = document.getElementById('mic-state');
const shortcutsCard = document.getElementById('shortcuts');
const shortcutList = document.getElementById('shortcut-list');

const BOLT = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M13.5 2L4 13.5h6.5L9.5 22 20 9.5h-6.5z"/></svg>';

let state = { volume: null, mic: null, awake: { on: false, until: null }, locks: true, claudeWorking: 0 };

function timeOf(iso) {
  return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function showVolume(volume) {
  state.volume = volume;
  const has = Boolean(volume);
  for (const button of [down, mute, up]) button.disabled = !has;
  if (!has) {
    volumeValue.textContent = '–';
    volumeFill.style.width = '0';
    volumeCard.classList.remove('is-muted');
    return;
  }
  volumeValue.textContent = volume.muted ? 'Muted' : `${volume.level}%`;
  volumeValue.classList.toggle('is-muted', volume.muted);
  volumeCard.classList.toggle('is-muted', volume.muted);
  volumeFill.style.width = `${volume.level}%`;
  mute.setAttribute('aria-pressed', String(volume.muted));
  mute.setAttribute('aria-label', volume.muted ? 'Unmute' : 'Mute');
}

function showMic(mic) {
  state.mic = mic;
  micButton.disabled = !mic;
  const muted = Boolean(mic?.muted);
  micButton.setAttribute('aria-pressed', String(muted));
  micState.textContent = !mic ? 'Not available' : muted ? 'Muted' : 'On';
  micButton.setAttribute('aria-label', muted ? 'Unmute the microphone' : 'Mute the microphone');
}

let lastShortcuts = '';
function showShortcuts(list) {
  shortcutsCard.hidden = list.length === 0;
  // Don't redraw while one is running, or its spinner would disappear.
  const json = JSON.stringify(list);
  if (json === lastShortcuts || shortcutList.querySelector('.is-running')) return;
  lastShortcuts = json;
  shortcutList.replaceChildren(
    ...list.map((item) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `shortcut${item.ready ? '' : ' is-missing'}`;
      button.innerHTML = BOLT;
      button.append(document.createTextNode(item.label));
      button.setAttribute('aria-label', item.ready ? `Run ${item.label}` : `${item.label}: no shortcut named "${item.name}" on the Mac`);
      button.addEventListener('click', () => runShortcut(button, item).catch(() => {}));
      return button;
    }),
  );
}

async function runShortcut(button, item) {
  // Ask the Mac anyway: the shortcut may have been made since the last refresh.
  if (button.classList.contains('is-running')) return;
  button.classList.add('is-running');
  try {
    await post(`/mac/shortcuts/${encodeURIComponent(item.id)}/run`);
    toast(`Ran ${item.label}`);
    lastShortcuts = '';
    renderControls().catch(() => {});
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    toast(err.body?.error === 'shortcut_missing' ? `No shortcut named "${item.name}" on the Mac` : `${item.label} didn't finish`, {
      error: true,
    });
  } finally {
    button.classList.remove('is-running');
  }
}

function showAwake(value) {
  state.awake = value;
  awake.setAttribute('aria-pressed', String(value.on));
  awakeState.textContent = value.on && value.until ? `On until ${timeOf(value.until)}` : 'Off';
}

function showRest(data) {
  state.locks = data.locks;
  state.claudeWorking = data.claudeWorking;
  // Turning the display off only locks when the Mac asks for the password straight away.
  lockLabel.textContent = data.locks ? 'Lock' : 'Display off';
  lockSub.textContent = data.locks ? 'Screen off' : 'Without locking';
  if (!sleep.classList.contains('is-armed')) sleepSub.textContent = 'Tap twice';
  meta.textContent = data.claudeWorking ? `Claude is working in ${data.claudeWorking} session${data.claudeWorking > 1 ? 's' : ''}` : '';
}

export async function renderControls() {
  let data;
  try {
    data = await api('/mac');
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    showVolume(null);
    showMic(null);
    meta.textContent = "Couldn't reach the Mac.";
    return;
  }
  showVolume(data.volume);
  showMic(data.mic);
  showShortcuts(data.shortcuts ?? []);
  showAwake(data.awake);
  showRest(data);
}

async function post(path, body) {
  return api(path, { method: 'POST', ...(body ? { body: JSON.stringify(body) } : {}) });
}

async function changeVolume(body) {
  try {
    const { volume } = await post('/mac/volume', body);
    showVolume(volume);
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    toast("Couldn't change the volume", { error: true });
  }
}

async function onMic() {
  try {
    const { mic } = await post('/mac/mic', { muted: !state.mic?.muted });
    showMic(mic);
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    toast("Couldn't change the microphone", { error: true });
  }
}

let armTimer;
function disarm() {
  clearTimeout(armTimer);
  sleep.classList.remove('is-armed');
  sleepSub.textContent = 'Tap twice';
}

async function onSleep() {
  if (!sleep.classList.contains('is-armed')) {
    sleep.classList.add('is-armed');
    // A working Claude session stops while the Mac sleeps, so say so before it happens.
    sleepSub.textContent = state.claudeWorking ? 'Claude is working. Tap again' : 'Tap again to sleep';
    armTimer = setTimeout(disarm, ARMED_MS);
    return;
  }
  disarm();
  sleep.disabled = true;
  try {
    await post('/mac/sleep');
    toast('Mac is going to sleep');
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    toast("Couldn't put the Mac to sleep", { error: true });
  } finally {
    setTimeout(() => {
      sleep.disabled = false;
    }, 3_000);
  }
}

async function onLock() {
  lock.disabled = true;
  try {
    await post('/mac/lock');
    toast(state.locks ? 'Mac locked' : 'Mac display off');
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    toast("Couldn't lock the Mac", { error: true });
  } finally {
    lock.disabled = false;
  }
}

async function onAwake() {
  try {
    const { awake: value } = await post('/mac/awake', { on: !state.awake.on });
    showAwake(value);
  } catch (err) {
    if (err instanceof UnauthorizedError) throw err;
    toast("Couldn't change keep awake", { error: true });
  }
}

let timer;
export function startControlsRefresh() {
  const safe = (fn) => () => fn().catch(() => {});
  down.addEventListener('click', safe(() => changeVolume({ step: -1 })));
  up.addEventListener('click', safe(() => changeVolume({ step: 1 })));
  mute.addEventListener('click', safe(() => changeVolume({ muted: !state.volume?.muted })));
  micButton.addEventListener('click', safe(onMic));
  awake.addEventListener('click', safe(onAwake));
  lock.addEventListener('click', safe(onLock));
  sleep.addEventListener('click', safe(onSleep));

  const tick = () => {
    if (document.visibilityState === 'visible' && currentScreen() === 'screen-mac') renderControls().catch(() => {});
  };
  clearInterval(timer);
  timer = setInterval(tick, REFRESH_MS);
  document.addEventListener('screenchange', tick);
  document.addEventListener('visibilitychange', tick);
}
