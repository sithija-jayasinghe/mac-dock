// Prints the iPhone sign-in links. Usage: npm run link
import { config } from '../server/config.js';
import { dockUrls, signInUrl } from '../server/lib/network.js';
import { ensureToken } from '../server/lib/token.js';

const token = ensureToken();
const urls = dockUrls(config.port);

console.log('Open on your iPhone (same Wi-Fi) to sign in:');
console.log(`  ${signInUrl(urls.stable, token)}`);
console.log('');
console.log('If the .local address does not load, use the IP address instead:');
console.log(`  ${signInUrl(urls.ip, token)}`);
console.log('');
console.log('In the home-screen app, paste just the token:');
console.log(`  ${token}`);
