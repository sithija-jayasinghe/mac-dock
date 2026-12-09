import os from 'node:os';
import path from 'node:path';

// Load .env if present (Node 22 built-in, no dotenv dependency).
try {
  process.loadEnvFile();
} catch {
  // No .env yet; defaults below apply.
}

function expandHome(p) {
  return p.startsWith('~') ? path.join(os.homedir(), p.slice(1)) : p;
}

export const config = {
  port: Number(process.env.PORT) || 4321,
  host: process.env.HOST || '0.0.0.0',
  appsFile: path.resolve(process.env.APPS_FILE || 'apps.json'),
  shortcutsFile: path.resolve(process.env.SHORTCUTS_FILE || 'shortcuts.json'),
  iconCacheDir: path.resolve('.cache', 'icons'),
  // Written by scripts/claude-hook.js (npm run agent:install).
  agentEventsFile: path.resolve('.cache', 'agent', 'events.jsonl'),
  vaultPath: expandHome(process.env.VAULT_PATH || '~/Documents/Brain'),
  dailyFolder: process.env.DAILY_FOLDER || '01 Daily',
  // Quick capture: new daily notes start from this template (inside the vault).
  dailyTemplate: process.env.DAILY_TEMPLATE || '99 Templates/Daily.md',
  captureHeading: process.env.CAPTURE_HEADING || '📝 Log',
};
