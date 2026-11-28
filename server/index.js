import { config } from './config.js';
import { createApp } from './app.js';
import { createIconResolver } from './lib/appIcons.js';
import { loadApps } from './lib/apps.js';
import { readBattery } from './lib/battery.js';
import { readDailyNote } from './lib/dailyNote.js';
import { lanAddress } from './lib/network.js';
import { ensureToken } from './lib/token.js';

const token = ensureToken();
const apps = loadApps(config.appsFile);
const appIcon = createIconResolver({ cacheDir: config.iconCacheDir });
const readNote = (date) => readDailyNote({ vaultPath: config.vaultPath, folder: config.dailyFolder, date });
const app = createApp({ token, apps, appIcon, readNote, readBattery });

app.listen(config.port, config.host, (err) => {
  if (err) {
    const reason = err.code === 'EADDRINUSE' ? `port ${config.port} is already in use (set PORT in .env)` : err.message;
    console.error(`mac-dock could not start: ${reason}`);
    process.exit(1);
  }
  const base = `http://${lanAddress()}:${config.port}/`;
  console.log(`mac-dock running (${apps.length} apps)`);
  console.log(`  Local:   http://localhost:${config.port}/`);
  console.log(`  Network: ${base}`);
  console.log('');
  console.log('Open this on your iPhone (same Wi-Fi) to sign in:');
  console.log(`  ${base}?token=${token}`);
});
