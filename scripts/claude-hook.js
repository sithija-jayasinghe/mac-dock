#!/usr/bin/env node
// Claude Code hook for mac-dock's Agent screen. Claude Code pipes one JSON event
// to stdin.
//
// Without arguments (every event, async): keeps only what the phone shows (event,
// session, project, tool) and appends it as one line to .cache/agent/events.jsonl.
// Prompts, tool inputs and messages are never stored. It prints nothing.
//
// With "approve" (PermissionRequest only): asks mac-dock to hold the request for
// the phone and prints the phone's allow or deny. With no answer, or if anything
// goes wrong, it prints nothing, so Claude Code asks in the terminal as usual. It
// never allows anything on its own and never changes the request.
//
// It always exits 0.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, '.cache', 'agent');
const file = path.join(dir, 'events.jsonl');
const MAX_BYTES = 256 * 1024;

let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  input += chunk;
});
process.stdin.on('end', () => (process.argv[2] === 'approve' ? approve() : record()));

// Only the fields the phone shows (see DETAIL_FIELDS in server/lib/approvals.js),
// cut just past the longest it shows, so a big edit can't overflow the request.
function detailFields(input) {
  const out = {};
  for (const key of ['command', 'file_path', 'notebook_path', 'url', 'query', 'pattern']) {
    if (typeof input?.[key] === 'string') out[key] = input[key].slice(0, 1_001);
  }
  return out;
}

// Just under the hook's own timeout in scripts/agent-hooks.js.
const APPROVE_WAIT_MS = 5 * 60_000 + 10_000;

async function approve() {
  // Never outlive the hook timeout, whatever happens.
  setTimeout(() => process.exit(0), APPROVE_WAIT_MS + 5_000).unref();
  try {
    const request = JSON.parse(input);
    if (request?.hook_event_name !== 'PermissionRequest') return;
    // MAC_DOCK_ENV is for the tests.
    const env = parseEnv(fs.readFileSync(process.env.MAC_DOCK_ENV || path.join(root, '.env'), 'utf8'));
    if (!env.ACCESS_TOKEN) return;
    const port = Number(env.PORT) || 4321;
    const res = await fetch(`http://127.0.0.1:${port}/api/agent/approvals/hold`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${env.ACCESS_TOKEN}` },
      body: JSON.stringify({
        session_id: request.session_id,
        cwd: request.cwd,
        tool_name: request.tool_name,
        tool_input: detailFields(request.tool_input),
      }),
      signal: AbortSignal.timeout(APPROVE_WAIT_MS),
    });
    if (!res.ok) return;
    const { decision } = await res.json();
    if (decision === 'allow') {
      process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PermissionRequest', decision: { behavior: 'allow' } } }));
    } else if (decision === 'deny') {
      process.stdout.write(
        JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'PermissionRequest',
            decision: { behavior: 'deny', message: 'Denied from mac-dock on the phone.' },
          },
        }),
      );
    }
  } catch {
    // mac-dock not running, no .env, timed out: the terminal asks as usual.
  }
}

async function record() {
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
}
