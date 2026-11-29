// Runs mac-dock as a macOS LaunchAgent so it starts at login with no terminal open.
// Usage: npm run service:install | service:uninstall | service:status | service:restart | service:logs
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { config } from '../server/config.js';
import { dockUrls } from '../server/lib/network.js';
import { ensureToken } from '../server/lib/token.js';
import { agentPaths, buildPlist, LABEL, parseLaunchctlPrint, stableNodePath } from './launch-agent.js';

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const domain = `gui/${process.getuid()}`;
const target = `${domain}/${LABEL}`;
const paths = agentPaths();

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function portInUse(port) {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once('error', (err) => resolve(err.code === 'EADDRINUSE'));
    probe.once('listening', () => probe.close(() => resolve(false)));
    probe.listen(port, config.host);
  });
}

async function launchctl(...args) {
  try {
    const { stdout } = await run('launchctl', args);
    return { ok: true, stdout };
  } catch (err) {
    return { ok: false, stdout: err.stdout ?? '', stderr: err.stderr ?? err.message };
  }
}

async function status() {
  const res = await launchctl('print', target);
  if (!res.ok) return null;
  return parseLaunchctlPrint(res.stdout);
}

async function install() {
  const loaded = await status();
  if (!loaded && (await portInUse(config.port))) {
    console.error(`Port ${config.port} is in use. Stop \`npm run dev\` / \`npm start\` first (Ctrl+C), then run this again.`);
    process.exit(1);
  }

  ensureToken(path.join(root, '.env'));
  fs.mkdirSync(path.dirname(paths.plist), { recursive: true });
  fs.mkdirSync(path.dirname(paths.log), { recursive: true });
  fs.writeFileSync(
    paths.plist,
    buildPlist({ node: stableNodePath(process.execPath), script: path.join(root, 'server', 'index.js'), cwd: root, log: paths.log }),
  );

  await launchctl('bootout', target);
  const boot = await launchctl('bootstrap', domain, paths.plist);
  if (!boot.ok) {
    console.error(`launchctl bootstrap failed: ${boot.stderr.trim()}`);
    process.exit(1);
  }
  await sleep(1500);

  const s = await status();
  if (s?.state !== 'running') {
    console.error(`mac-dock did not start (state: ${s?.state ?? 'not loaded'}). See ${paths.log}`);
    process.exit(1);
  }
  console.log(`mac-dock is running in the background (pid ${s.pid}) and will start at every login.`);
  console.log(`  iPhone: ${dockUrls(config.port).stable}`);
  console.log(`  Logs:   ${paths.log}`);
  console.log('Run `npm run link` for the sign-in link.');
}

async function uninstall() {
  await launchctl('bootout', target);
  fs.rmSync(paths.plist, { force: true });
  console.log('mac-dock background service removed. It will no longer start at login.');
}

async function printStatus() {
  const s = await status();
  if (!s) {
    console.log('mac-dock service: not installed (run `npm run service:install`).');
    return;
  }
  console.log(`mac-dock service: ${s.state}${s.pid ? ` (pid ${s.pid})` : ''}`);
  if (s.state !== 'running' && s.lastExit) console.log(`  last exit: ${s.lastExit}`);
  console.log(`  iPhone: ${dockUrls(config.port).stable}`);
  console.log(`  Logs:   ${paths.log}`);
}

async function restart() {
  const res = await launchctl('kickstart', '-k', target);
  if (!res.ok) {
    console.error('mac-dock service is not installed (run `npm run service:install`).');
    process.exit(1);
  }
  console.log('mac-dock restarted.');
}

function logs() {
  if (!fs.existsSync(paths.log)) return console.log('No log yet.');
  const lines = fs.readFileSync(paths.log, 'utf8').trimEnd().split('\n');
  console.log(lines.slice(-40).join('\n'));
}

const commands = { install, uninstall, status: printStatus, restart, logs };
const command = commands[process.argv[2]];
if (!command) {
  console.error(`Usage: node scripts/service.js <${Object.keys(commands).join('|')}>`);
  process.exit(1);
}
await command();
