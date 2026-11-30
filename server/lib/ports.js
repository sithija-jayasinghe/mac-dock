import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

// Only language runtimes count as dev servers. System services (AirPlay,
// ControlCenter), databases and other apps never show up and can't be stopped.
const DEV_RUNTIME = /^(node|bun|deno|[Pp]ython[\d.]*|ruby|php|php-fpm|java|go|dotnet|beam\.smp)$/;

/**
 * Parses `lsof -F pcn` output: one "p<pid>" line per process, then "c<command>"
 * and "n<address>" lines (with "f<fd>" lines in between, ignored here).
 */
export function parseLsof(output) {
  const byPid = new Map();
  let current = null;
  for (const line of output.split('\n')) {
    const field = line[0];
    const value = line.slice(1);
    if (field === 'p') {
      const pid = Number(value);
      current = byPid.get(pid) ?? { pid, command: '', names: [] };
      byPid.set(pid, current);
    } else if (current && field === 'c') {
      current.command = value;
    } else if (current && field === 'n') {
      current.names.push(value);
    }
  }
  return [...byPid.values()];
}

// "*:5173", "127.0.0.1:3000", "[::1]:8000" -> 5173, 3000, 8000
function portOf(address) {
  const match = /:(\d+)$/.exec(address);
  return match ? Number(match[1]) : null;
}

export function devServers(processes, { selfPid = process.pid } = {}) {
  return processes
    .filter((p) => p.pid !== selfPid && DEV_RUNTIME.test(p.command))
    .map((p) => ({
      pid: p.pid,
      command: p.command,
      ports: [...new Set(p.names.map(portOf).filter(Boolean))].sort((a, b) => a - b),
    }))
    .filter((s) => s.ports.length)
    .sort((a, b) => a.ports[0] - b.ports[0]);
}

// Shows "~/projects/atlas" as "atlas"; the home folder itself stays "~".
export function projectName(cwd, home = os.homedir()) {
  if (!cwd) return null;
  if (cwd === home) return '~';
  return path.basename(cwd);
}

export async function listDevServers({ exec = run, selfPid = process.pid } = {}) {
  let stdout = '';
  try {
    // +c 0 gives full command names; lsof exits 1 when nothing matches.
    ({ stdout } = await exec('lsof', ['+c', '0', '-nP', '-iTCP', '-sTCP:LISTEN', '-Fpcn'], { timeout: 5_000 }));
  } catch (err) {
    if (err.code === 1 && !err.stderr) return [];
    stdout = String(err.stdout ?? '');
    if (!stdout) throw err;
  }
  const servers = devServers(parseLsof(stdout), { selfPid });
  if (!servers.length) return [];

  // The folder each server was started in names the project.
  const cwds = new Map();
  try {
    const { stdout: out } = await exec('lsof', ['-a', '-p', servers.map((s) => s.pid).join(','), '-d', 'cwd', '-Fpn'], {
      timeout: 5_000,
    });
    for (const p of parseLsof(out)) cwds.set(p.pid, p.names[0]);
  } catch {
    // Project names are optional.
  }
  return servers.map((s) => ({ ...s, project: projectName(cwds.get(s.pid)) }));
}

/** Stops a dev server, but only one that is in the current list. */
export async function stopDevServer(pid, { list = listDevServers, kill = process.kill.bind(process) } = {}) {
  const servers = await list();
  if (!servers.some((s) => s.pid === pid)) return false;
  kill(pid, 'SIGTERM');
  return true;
}
