// The dock on made-up data: nothing here reads or controls the Mac, so it is
// safe to show, record or try on any computer. Started by `npm run demo`.
import { createApp } from './app.js';
import { createApprovals } from './lib/approvals.js';
import { captureLine, insertUnder } from './lib/capture.js';
import { localDateString, parseDailyNote } from './lib/dailyNote.js';
import { steppedLevel } from './lib/mac.js';

const MIN = 60_000;
const HOUR = 60 * MIN;

// Times sit around now, so "Up next" always has something to show.
export function demoNote(now) {
  const at = (minutes) => {
    const d = new Date(Math.ceil(now / (30 * MIN)) * 30 * MIN + minutes * MIN);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };
  return `# Today

## 🎯 Top 3 today
- [x] Write the release notes
- [ ] ${at(0)} Design review
- [ ] Fix the flaky login test

## 🎓 Uni
- [x] Read chapter 4
- [ ] ${at(120)} Study group

## 🏋️ Gym
- [ ] ${at(210)} Leg day

## 📝 Log
- [x] Book the dentist
`;
}

function pr(repo, number, title, checks, review, draft = false) {
  return { repo: `example/${repo}`, number, title, url: `https://github.com/example/${repo}/pull/${number}`, draft, updatedAt: null, checks, review };
}

const SHORTCUTS = [
  { id: 'dark-mode', label: 'Dark mode', shortcut: 'Dark Mode' },
  { id: 'focus', label: 'Do Not Disturb', shortcut: 'Do Not Disturb' },
];

function demoMac() {
  let volume = { level: 50, muted: false };
  let mic = { level: 70, muted: false };
  let awakeUntil = null;
  const awake = () => ({ on: awakeUntil !== null, until: awakeUntil });
  return {
    steppedLevel,
    readVolume: async () => volume,
    setVolume: async (level) => {
      volume = { level, muted: false };
    },
    setMuted: async (muted) => {
      volume = { ...volume, muted };
    },
    mic: {
      status: async () => mic,
      set: async (muted) => (mic = { level: muted ? 0 : 70, muted }),
    },
    keepAwake: {
      status: awake,
      set: (on) => {
        awakeUntil = on ? new Date(Date.now() + 2 * HOUR).toISOString() : null;
        return awake();
      },
    },
    locksImmediately: async () => true,
    displayOff: async () => {},
    sleepNow: async () => {},
    installedShortcuts: async () => new Set(SHORTCUTS.map((s) => s.shortcut)),
    runShortcut: async () => {},
  };
}

export function createDemoApp({ token, apps, appIcon = async () => null }) {
  const start = Date.now();
  let note = demoNote(start);

  const events = [
    { t: start - 65 * MIN, e: 'UserPromptSubmit', s: 'docs' },
    { t: start - 48 * MIN, e: 'Stop', s: 'docs' },
    { t: start - 30 * MIN, e: 'UserPromptSubmit', s: 'api' },
    { t: start - 12 * MIN, e: 'Stop', s: 'api' },
    { t: start - 7 * MIN, e: 'UserPromptSubmit', s: 'shop' },
    { t: start - 4 * MIN, e: 'UserPromptSubmit', s: 'app' },
    { t: start - MIN, e: 'PermissionRequest', s: 'shop', tool: 'Bash' },
  ];
  const sessions = () => {
    const waiting = events.findLast((e) => e.s === 'shop').e === 'PermissionRequest';
    return [
      { id: 'shop', name: 'Fix checkout totals', project: 'storefront', status: waiting ? 'waiting' : 'working' },
      { id: 'app', name: 'Add offline mode', project: 'mobile-app', status: 'working' },
      { id: 'api', name: 'Speed up search', project: 'api', status: 'idle' },
      { id: 'docs', name: 'Tidy the docs', project: 'handbook', status: 'idle' },
    ];
  };

  // One request to answer from the phone; answering it lets the session carry on.
  // Unanswered, it comes back, as there is no terminal to hand it to.
  const approvals = createApprovals({ idle: async () => 600 });
  (async () => {
    const request = { session: 'shop', cwd: '/demo/storefront', tool: 'Bash', input: { command: 'npm test -- checkout' } };
    while (!(await approvals.hold(request)));
    events.push({ t: Date.now(), e: 'PostToolUse', s: 'shop' });
  })();

  let servers = [
    { pid: 101, ports: [5173], command: 'vite', project: 'storefront' },
    { pid: 102, ports: [8080], command: 'node', project: 'api' },
  ];

  const app = createApp({
    token,
    apps,
    appIcon,
    launch: async () => {},
    readBattery: async () => ({ percent: 82, charging: true, pluggedIn: true, state: 'charging', minutesRemaining: 40 }),
    readNote: async (date) => ({ date, found: true, ...parseDailyNote(note) }),
    capture: async ({ text, task }) => {
      const line = captureLine(text, { task: task === true });
      if (!line) throw Object.assign(new Error('nothing to add'), { code: 'bad_capture' });
      note = insertUnder(note, '📝 Log', line);
      return { date: localDateString(), created: false };
    },
    readPullRequests: async () => ({
      mine: [
        pr('storefront', 214, 'Round checkout totals per line item', 'passing', 'approved'),
        pr('mobile-app', 87, 'Cache the last synced lists offline', 'running', 'required'),
        pr('api', 341, 'Add an index for product search', 'failing', null, true),
      ],
      review: [pr('handbook', 52, 'Explain the release checklist', 'passing', 'required')],
    }),
    listDevServers: async () => servers,
    stopDevServer: async (pid) => {
      const before = servers.length;
      servers = servers.filter((s) => s.pid !== pid);
      return servers.length < before;
    },
    listSessions: async () => sessions(),
    readAgentEvents: async () => ({ installed: true, events }),
    readUsage: async () => ({
      session: { percent: 38, resetsAt: new Date(start + 2.6 * HOUR).toISOString() },
      week: { percent: 54, resetsAt: new Date(start + 76 * HOUR).toISOString() },
    }),
    approvals,
    mac: demoMac(),
    shortcuts: SHORTCUTS,
    readHealth: async () => ({
      cpu: 18,
      memory: 46,
      disk: { freeBytes: 212e9, totalBytes: 494e9, percent: 57 },
      battery: { percent: 82, charging: true, cycles: 121, condition: 'Normal', maxCapacity: 96 },
      uptimeSeconds: 3 * 86_400 + 5 * 3_600,
    }),
  });
  return { app, approvals };
}
