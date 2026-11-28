import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

const run = promisify(execFile);

// Opens a Mac app by name. execFile runs `open` directly (no shell), and the name
// only ever comes from the validated allowlist.
export async function launchApp(appName) {
  await run('open', ['-a', appName], { timeout: 10_000 });
}
