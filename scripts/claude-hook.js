#!/usr/bin/env node
// Claude Code hook for mac-dock's Agent screen. Claude Code pipes one JSON event
// to stdin; this keeps only what the phone shows (event, session, project, tool)
// and appends it as one line to .cache/agent/events.jsonl. Prompts, tool inputs
// and messages are never stored. It prints nothing and always exits 0, so it
// can never block or change what Claude Code does.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, '.cache', 'agent');
const file = path.join(dir, 'events.jsonl');
const MAX_BYTES = 256 * 1024;

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  input += chunk;
});
process.stdin.on('end', async () => {
  try {
    // Imported here so a checkout without this file (another branch) still exits quietly.
    const { toEvent } = await import('../server/lib/agentEvents.js');
    const event = toEvent(JSON.parse(input), Date.now());
    if (!event) return;
    fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
    // Keep the file small: start over from the newest half when it grows too big.
    try {
      if (fs.statSync(file).size > MAX_BYTES) {
        const lines = fs.readFileSync(file, 'utf8').trim().split('\n');
        const tmp = `${file}.${process.pid}.tmp`;
        fs.writeFileSync(tmp, lines.slice(-Math.floor(lines.length / 2)).join('\n') + '\n', { mode: 0o600 });
        fs.renameSync(tmp, file);
      }
    } catch {
      // No file yet.
    }
    fs.appendFileSync(file, JSON.stringify(event) + '\n', { mode: 0o600 });
  } catch {
    // Never fail a Claude Code session over the dock.
  }
});
