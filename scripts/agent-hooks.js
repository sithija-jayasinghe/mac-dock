// Adds (or removes) mac-dock's hooks in Claude Code's user settings so the
// Claude screen can see approvals and finished tasks. Answering approvals from the
// phone is a separate choice, since Claude Code waits for that hook.
// Usage: npm run agent:install [-- --approvals] | agent:uninstall
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stableNodePath } from './launch-agent.js';

export const HOOK_EVENTS = [
  'UserPromptSubmit',
  'PermissionRequest',
  'Notification',
  'PostToolUse',
  'Stop',
  'SessionStart',
  'SessionEnd',
];

// Every mac-dock hook command ends with this script name; nothing else is touched.
const MARKER = 'claude-hook.js';
const isOurs = (hook) => typeof hook?.command === 'string' && hook.command.includes(MARKER);

export function hookCommand(node, script) {
  return `"${node}" "${script}"`;
}

/** Returns new settings without any mac-dock hooks; other hooks stay as they are. */
export function removeHooks(settings) {
  const next = structuredClone(settings ?? {});
  if (!next.hooks || typeof next.hooks !== 'object') return next;
  for (const [event, groups] of Object.entries(next.hooks)) {
    if (!Array.isArray(groups)) continue;
    const kept = groups
      .map((group) => (Array.isArray(group?.hooks) ? { ...group, hooks: group.hooks.filter((h) => !isOurs(h)) } : group))
      .filter((group) => !Array.isArray(group?.hooks) || group.hooks.length);
    if (kept.length) next.hooks[event] = kept;
    else delete next.hooks[event];
  }
  if (!Object.keys(next.hooks).length) delete next.hooks;
  return next;
}

// A little longer than the server holds a request (5 min) and the hook waits.
export const APPROVE_TIMEOUT_S = 330;

/**
 * Returns new settings with one async mac-dock hook per event and, only when asked
 * for, the approve hook on PermissionRequest. Running it twice changes nothing;
 * running it without approvals takes an earlier approve hook out.
 */
export function addHooks(settings, command, { approvals = false } = {}) {
  const next = removeHooks(settings);
  next.hooks ??= {};
  for (const event of HOOK_EVENTS) {
    next.hooks[event] ??= [];
    // async: Claude Code doesn't wait for it, so the dock can never slow a session down.
    next.hooks[event].push({ hooks: [{ type: 'command', command, async: true, timeout: 10 }] });
  }
  if (!approvals) return next;
  // Not async: Claude Code waits for the phone's answer. It answers at once while
  // you're at the Mac, so the terminal asks as usual then.
  next.hooks.PermissionRequest.push({ hooks: [{ type: 'command', command: `${command} approve`, timeout: APPROVE_TIMEOUT_S }] });
  return next;
}

function stamp(date = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}-${p(date.getHours())}${p(date.getMinutes())}${p(date.getSeconds())}`;
}

function main(action, approvals) {
  const file = process.env.CLAUDE_SETTINGS ?? path.join(os.homedir(), '.claude', 'settings.json');
  const script = path.join(path.dirname(fileURLToPath(import.meta.url)), 'claude-hook.js');

  let text = '{}';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  const settings = JSON.parse(text);
  const next = action === 'install' ? addHooks(settings, hookCommand(stableNodePath(process.execPath), script), { approvals }) : removeHooks(settings);

  const phone = approvals
    ? 'Phone approvals: on. To turn them off: npm run agent:install'
    : 'Phone approvals: off, so Claude Code asks as usual. To turn them on: npm run agent:install -- --approvals';

  if (JSON.stringify(next) === JSON.stringify(settings)) {
    console.log(action === 'install' ? `mac-dock hooks are already installed.\n${phone}` : 'No mac-dock hooks to remove.');
    return;
  }

  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) {
    const backup = `${file}.mac-dock-backup-${stamp()}`;
    fs.copyFileSync(file, backup);
    console.log(`Backup: ${backup}`);
  }
  const tmp = `${file}.mac-dock.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n');
  JSON.parse(fs.readFileSync(tmp, 'utf8'));
  fs.renameSync(tmp, file);
  console.log(
    action === 'install'
      ? `Installed mac-dock hooks in ${file}. Open Claude Code sessions pick them up on their own.\n${phone}`
      : `Removed mac-dock hooks from ${file}.`,
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [action, ...flags] = process.argv.slice(2);
  const approvals = action === 'install' && flags[0] === '--approvals';
  if ((action !== 'install' && action !== 'uninstall') || flags.length > (approvals ? 1 : 0)) {
    console.error('Usage: node scripts/agent-hooks.js install [--approvals] | uninstall');
    process.exit(1);
  }
  main(action, approvals);
}
