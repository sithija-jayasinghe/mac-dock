import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const LABEL = 'com.mac-dock.server';

export function agentPaths(home = os.homedir()) {
  return {
    plist: path.join(home, 'Library', 'LaunchAgents', `${LABEL}.plist`),
    log: path.join(home, 'Library', 'Logs', 'mac-dock.log'),
  };
}

// Homebrew's versioned path (…/Cellar/node@22/22.23.2/bin/node) disappears on upgrade;
// its …/opt/node@22/bin/node link stays put, so the LaunchAgent survives `brew upgrade`.
export function stableNodePath(execPath, exists = fs.existsSync) {
  const match = /^(.*)\/Cellar\/([^/]+)\/[^/]+\/bin\/node$/.exec(execPath);
  if (!match) return execPath;
  const linked = `${match[1]}/opt/${match[2]}/bin/node`;
  return exists(linked) ? linked : execPath;
}

function xml(value) {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// A per-user LaunchAgent: starts at login, restarts after a crash (at most every 10s).
export function buildPlist({ node, script, cwd, log }) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${LABEL}</string>
  <key>ProgramArguments</key>
  <array>
    <string>${xml(node)}</string>
    <string>${xml(script)}</string>
  </array>
  <key>WorkingDirectory</key>
  <string>${xml(cwd)}</string>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ThrottleInterval</key>
  <integer>10</integer>
  <key>ProcessType</key>
  <string>Interactive</string>
  <key>StandardOutPath</key>
  <string>${xml(log)}</string>
  <key>StandardErrorPath</key>
  <string>${xml(log)}</string>
</dict>
</plist>
`;
}

// Reads "state = running" and "pid = 123" from `launchctl print` output.
export function parseLaunchctlPrint(output) {
  const state = /^\s*state = (.+)$/m.exec(output)?.[1].trim() ?? 'unknown';
  const pid = /^\s*pid = (\d+)$/m.exec(output)?.[1];
  const lastExit = /^\s*last exit code = (.+)$/m.exec(output)?.[1].trim();
  return { state, pid: pid ? Number(pid) : null, lastExit: lastExit ?? null };
}
