import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

/**
 * Parses `pmset -g batt` output, e.g.
 *   Now drawing from 'Battery Power'
 *    -InternalBattery-0 (id=1234)	59%; discharging; 7:21 remaining present: true
 * Returns null when there is no battery (desktop Macs).
 */
export function parsePmset(output) {
  const line = output.split('\n').find((l) => /InternalBattery/.test(l));
  if (!line) return null;

  const percent = /(\d{1,3})%/.exec(line);
  if (!percent) return null;

  const state = /%;\s*([^;]+);/.exec(line)?.[1].trim().toLowerCase() ?? 'unknown';
  const remaining = /(\d+):(\d{2}) remaining/.exec(line);
  const onAc = /'AC Power'/.test(output);

  return {
    percent: Math.min(100, Number(percent[1])),
    charging: state === 'charging' || state === 'finishing charge',
    pluggedIn: onAc,
    state,
    minutesRemaining: remaining ? Number(remaining[1]) * 60 + Number(remaining[2]) : null,
  };
}

export async function readBattery() {
  const { stdout } = await run('pmset', ['-g', 'batt'], { timeout: 5_000 });
  return parsePmset(stdout);
}
