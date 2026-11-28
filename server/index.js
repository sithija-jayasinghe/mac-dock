import { config } from './config.js';
import { createApp } from './app.js';
import { lanAddress } from './lib/network.js';

const app = createApp();

app.listen(config.port, config.host, () => {
  const url = `http://${lanAddress()}:${config.port}/`;
  console.log(`mac-dock running`);
  console.log(`  Local:   http://localhost:${config.port}/`);
  console.log(`  Network: ${url}`);
});
