import { config } from './config.js';
import { createApp } from './app.js';
import { loadApps } from './lib/apps.js';
import { lanAddress } from './lib/network.js';
import { ensureToken } from './lib/token.js';

const token = ensureToken();
const apps = loadApps(config.appsFile);
const app = createApp({ token, apps });

app.listen(config.port, config.host, () => {
  const base = `http://${lanAddress()}:${config.port}/`;
  console.log(`mac-dock running (${apps.length} apps)`);
  console.log(`  Local:   http://localhost:${config.port}/`);
  console.log(`  Network: ${base}`);
  console.log('');
  console.log('Open this on your iPhone (same Wi-Fi) to sign in:');
  console.log(`  ${base}?token=${token}`);
});
