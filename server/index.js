import path from 'node:path';
import { config } from './config.js';
import { createApp } from './app.js';
import { createIconResolver } from './lib/appIcons.js';
import { loadApps } from './lib/apps.js';
import { readEvents } from './lib/agentEvents.js';
import { readBattery } from './lib/battery.js';
import { listSessions, readUsage } from './lib/claude.js';
import * as macControls from './lib/mac.js';
import { installedShortcuts, loadShortcuts, runShortcut } from './lib/shortcuts.js';
import { createHealth } from './lib/health.js';
import { createApprovals } from './lib/approvals.js';
import { readDailyNote } from './lib/dailyNote.js';
import { createCapture } from './lib/capture.js';
import { readPullRequests } from './lib/github.js';
import { listDevServers, stopDevServer } from './lib/ports.js';
import { dockUrls, signInUrl } from './lib/network.js';
import { ensureToken } from './lib/token.js';

const token = ensureToken();
const apps = loadApps(config.appsFile);
const appIcon = createIconResolver({ cacheDir: config.iconCacheDir });
const readNote = (date) => readDailyNote({ vaultPath: config.vaultPath, folder: config.dailyFolder, date });
// Default arguments (the real commands) are used, so the module's functions can be passed as they are.
const mac = {
  ...macControls,
  keepAwake: macControls.createKeepAwake(),
  mic: macControls.createMic(),
  installedShortcuts: () => installedShortcuts(),
  runShortcut: (name) => runShortcut(name),
};
const shortcuts = loadShortcuts(config.shortcutsFile);
const readHealth = createHealth({ battery: readBattery });
const app = createApp({
  token,
  apps,
  appIcon,
  readNote,
  readBattery,
  readPullRequests,
  listDevServers: () => listDevServers(),
  stopDevServer: (pid) => stopDevServer(pid),
  listSessions: () => listSessions(),
  readAgentEvents: () => readEvents(config.agentEventsFile),
  readUsage: () => readUsage(),
  approvals: createApprovals(),
  capture: createCapture({
    vaultPath: config.vaultPath,
    folder: config.dailyFolder,
    templateFile: path.join(config.vaultPath, config.dailyTemplate),
    heading: config.captureHeading,
  }),
  mac,
  shortcuts,
  readHealth,
});

app.listen(config.port, config.host, (err) => {
  if (err) {
    const reason = err.code === 'EADDRINUSE' ? `port ${config.port} is already in use (set PORT in .env)` : err.message;
    console.error(`mac-dock could not start: ${reason}`);
    process.exit(1);
  }
  const urls = dockUrls(config.port);
  console.log(`mac-dock running (${apps.length} apps)`);
  console.log(`  iPhone:  ${urls.stable}  (stable, use this one)`);
  console.log(`  IP:      ${urls.ip}`);
  console.log(`  Local:   ${urls.local}`);
  console.log('');
  // Only show the token in an interactive terminal, never in a background service's log file.
  if (process.stdout.isTTY) {
    console.log('Open this on your iPhone (same Wi-Fi) to sign in:');
    console.log(`  ${signInUrl(urls.stable, token)}`);
  } else {
    console.log('Run `npm run link` to print the sign-in link.');
  }
});
