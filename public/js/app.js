import { api, signIn, UnauthorizedError } from './api.js';
import { renderDev, startDevRefresh } from './dev.js';
import { startHaptics } from './haptics.js';
import { renderLauncher } from './launcher.js';
import { renderPorts, startPortsRefresh } from './ports.js';
import { renderSchedule, startScheduleRefresh } from './schedule.js';
import { startScreens } from './screens.js';
import { startStatusBar } from './status.js';

const dock = document.getElementById('dock');
const signin = document.getElementById('signin');
const form = document.getElementById('signin-form');
const input = document.getElementById('signin-token');
const error = document.getElementById('signin-error');

function show(view) {
  dock.hidden = view !== dock;
  signin.hidden = view !== signin;
}

async function boot() {
  try {
    await api('/session');
    show(dock);
    startScreens();
    await Promise.all([startStatusBar(), renderSchedule(), renderLauncher(), renderDev(), renderPorts()]);
    startScheduleRefresh();
    startDevRefresh();
    startPortsRefresh();
  } catch (err) {
    if (!(err instanceof UnauthorizedError)) throw err;
    show(signin);
    input.focus();
  }
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  error.hidden = true;
  if (await signIn(input.value.trim())) {
    input.value = '';
    await boot();
  } else {
    error.hidden = false;
  }
});

startHaptics();
boot();
