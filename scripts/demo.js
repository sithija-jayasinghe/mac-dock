// Runs the dock on made-up data, for trying it out or recording it.
// Usage: npm run demo
import { config } from '../server/config.js';
import { createDemoApp } from '../server/demo.js';
import { createIconResolver } from '../server/lib/appIcons.js';
import { loadApps } from '../server/lib/apps.js';

const port = Number(process.env.DEMO_PORT) || 4322;
// Not a secret: the demo has nothing to protect, and only this computer can reach it.
const token = 'demo';

const icons = createIconResolver({ cacheDir: config.iconCacheDir });
const { app } = createDemoApp({
  token,
  apps: loadApps(config.appsFile),
  appIcon: (entry) => icons(entry).catch(() => null),
});

app.listen(port, '127.0.0.1', (err) => {
  if (err) {
    console.error(`The demo could not start: ${err.message}`);
    process.exit(1);
  }
  console.log('mac-dock demo (made-up data, controls nothing)');
  console.log(`  http://127.0.0.1:${port}/?token=${token}`);
});
