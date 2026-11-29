import { api } from './api.js';

const POLL_MS = 30_000;

const timeEl = document.getElementById('clock-time');
const dateEl = document.getElementById('clock-date');
const batteryEl = document.getElementById('battery');
const batteryText = batteryEl.querySelector('.battery-text');
const batteryLevel = batteryEl.querySelector('.battery-level');
const connection = document.getElementById('connection');
const connectionText = connection.querySelector('.connection-text');

const timeFormat = new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' });
const dateFormat = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

function tickClock() {
  const now = new Date();
  // Keep "PM" as a small suffix so a 12-hour clock never wraps.
  const parts = timeFormat.formatToParts(now);
  const period = parts.find((p) => p.type === 'dayPeriod')?.value;
  timeEl.textContent = parts
    .filter((p) => p.type !== 'dayPeriod')
    .map((p) => p.value)
    .join('')
    .trim();
  if (period) timeEl.append(Object.assign(document.createElement('span'), { className: 'clock-period', textContent: period }));
  timeEl.dateTime = now.toISOString();
  dateEl.textContent = dateFormat.format(now);
  document.documentElement.dataset.daypart = daypart(now.getHours());
}

// Tints the background glow: warm mornings and evenings, cool days, deep nights.
function daypart(hour) {
  if (hour >= 5 && hour < 10) return 'morning';
  if (hour >= 10 && hour < 17) return 'day';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}

function formatRemaining(minutes) {
  if (!minutes) return '';
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return h ? `${h}h ${m}m` : `${m}m`;
}

function renderBattery(battery) {
  batteryEl.hidden = !battery;
  if (!battery) return;
  const { percent, charging, pluggedIn, minutesRemaining } = battery;
  batteryText.textContent = `${percent}%`;
  batteryLevel.style.width = `${percent}%`;
  batteryEl.classList.toggle('battery-charging', charging || pluggedIn);
  batteryEl.classList.toggle('battery-low', !charging && !pluggedIn && percent <= 20);

  const remaining = formatRemaining(minutesRemaining);
  const state = charging ? 'charging' : pluggedIn ? 'plugged in' : 'on battery';
  batteryEl.setAttribute(
    'aria-label',
    `Mac battery ${percent}%, ${state}${remaining ? `, ${remaining} ${charging ? 'until full' : 'left'}` : ''}`,
  );
}

function renderConnection(online) {
  connection.classList.toggle('connection-online', online);
  connection.classList.toggle('connection-offline', !online);
  connectionText.textContent = online ? 'Mac' : 'Offline';
  connection.setAttribute('aria-label', online ? 'Connected to your Mac' : 'Mac is unreachable');
}

export async function refreshStatus() {
  try {
    const status = await api('/status');
    renderConnection(true);
    renderBattery(status.battery);
  } catch {
    renderConnection(false);
  }
}

let clockTimer;
let pollTimer;

export function startStatusBar() {
  tickClock();
  clearTimeout(clockTimer);
  // Tick on the minute boundary, then every minute.
  clockTimer = setTimeout(function tick() {
    tickClock();
    clockTimer = setTimeout(tick, 60_000 - (Date.now() % 60_000));
  }, 60_000 - (Date.now() % 60_000));

  clearInterval(pollTimer);
  pollTimer = setInterval(refreshStatus, POLL_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      tickClock();
      refreshStatus();
    }
  });
  window.addEventListener('online', refreshStatus);
  window.addEventListener('offline', () => renderConnection(false));
  return refreshStatus();
}
