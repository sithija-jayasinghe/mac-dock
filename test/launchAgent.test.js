import { test } from 'node:test';
import assert from 'node:assert/strict';
import { agentPaths, buildPlist, LABEL, parseLaunchctlPrint, stableNodePath } from '../scripts/launch-agent.js';

test('buildPlist runs node on the server with the project as working directory', () => {
  const plist = buildPlist({
    node: '/opt/node/bin/node',
    script: '/Users/me/My & Code/server/index.js',
    cwd: '/Users/me/My & Code',
    log: '/Users/me/Library/Logs/mac-dock.log',
  });
  assert.match(plist, new RegExp(`<string>${LABEL}</string>`));
  assert.match(plist, /<string>\/opt\/node\/bin\/node<\/string>\s*<string>\/Users\/me\/My &amp; Code\/server\/index\.js<\/string>/);
  assert.match(plist, /<key>WorkingDirectory<\/key>\s*<string>\/Users\/me\/My &amp; Code<\/string>/);
  assert.match(plist, /<key>RunAtLoad<\/key>\s*<true\/>/);
  assert.match(plist, /<key>KeepAlive<\/key>\s*<true\/>/);
});

test('agentPaths uses the user LaunchAgents and Logs folders', () => {
  assert.deepEqual(agentPaths('/Users/me'), {
    plist: `/Users/me/Library/LaunchAgents/${LABEL}.plist`,
    log: '/Users/me/Library/Logs/mac-dock.log',
  });
});

test('parseLaunchctlPrint reads state, pid and last exit code', () => {
  const out = `${LABEL} = {\n\tactive count = 1\n\tstate = running\n\tpid = 4242\n\tlast exit code = (never exited)\n}`;
  assert.deepEqual(parseLaunchctlPrint(out), { state: 'running', pid: 4242, lastExit: '(never exited)' });
  assert.deepEqual(parseLaunchctlPrint('state = not running\n\tlast exit code = 1'), {
    state: 'not running',
    pid: null,
    lastExit: '1',
  });
});

test('stableNodePath swaps a Homebrew Cellar path for its opt link', () => {
  const cellar = '/opt/homebrew/Cellar/node@22/22.23.2/bin/node';
  assert.equal(stableNodePath(cellar, () => true), '/opt/homebrew/opt/node@22/bin/node');
  assert.equal(stableNodePath(cellar, () => false), cellar);
  assert.equal(stableNodePath('/usr/local/bin/node', () => true), '/usr/local/bin/node');
});
