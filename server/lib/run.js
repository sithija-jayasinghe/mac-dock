import os from 'node:os';
import { spawn } from 'node:child_process';

/**
 * Runs a command with stdin closed. Some CLIs (claude, shortcuts) wait for input
 * on an open stdin, which execFile leaves open, and would never finish.
 */
export function runCommand(file, args, { timeout = 10_000, cwd = os.homedir() } = {}) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = spawn(file, args, { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    } catch (err) {
      return reject(err);
    }
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => child.kill('SIGTERM'), timeout);
    child.stdout.on('data', (c) => (stdout += c));
    child.stderr.on('data', (c) => (stderr += c));
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code === 0) resolve({ stdout, stderr });
      else reject(Object.assign(new Error(stderr.trim() || `exit ${code}`), { code, stdout, stderr }));
    });
  });
}
