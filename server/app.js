import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { requireAuth, tokenLink, tokenLogin } from './auth.js';
import { launchApp } from './lib/launcher.js';
import { agentRouter } from './routes/agent.js';
import { appsRouter } from './routes/apps.js';
import { captureRouter } from './routes/capture.js';
import { devRouter } from './routes/dev.js';
import { macRouter } from './routes/mac.js';
import { scheduleRouter } from './routes/schedule.js';
import { statusRouter } from './routes/status.js';

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

export function createApp({
  token,
  apps = [],
  launch = launchApp,
  appIcon = async () => null,
  readBattery = async () => null,
  readPullRequests = async () => ({ mine: [], review: [] }),
  listDevServers = async () => [],
  stopDevServer = async () => false,
  listSessions = async () => [],
  readAgentEvents = async () => ({ installed: false, events: [] }),
  readUsage = async () => null,
  approvals = null,
  capture = null,
  mac = null,
  shortcuts = [],
  readHealth,
  clock,
  readNote = async (date) => ({ date, found: false, title: null, sections: [], timeline: [], counts: { total: 0, done: 0 } }),
  now,
}) {
  if (!token) throw new Error('createApp needs an access token');

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '10kb' }));

  app.use(tokenLink(token));
  app.post('/auth/token', tokenLogin(token));

  // Static shell, manifest and icons stay public so iOS can fetch them without the cookie.
  app.use(
    express.static(publicDir, {
      setHeaders(res, file) {
        if (file.endsWith('.webmanifest')) res.type('application/manifest+json');
        // Revalidate the shell, scripts and styles on every load so the home-screen
        // app never runs stale code after an update; images may be cached for a day.
        res.set('Cache-Control', file.endsWith('.png') ? 'public, max-age=86400' : 'no-cache');
      },
    }),
  );

  const api = express.Router();
  api.use(requireAuth(token));
  api.get('/session', (req, res) => res.json({ ok: true }));
  api.use('/apps', appsRouter({ apps, launch, appIcon }));
  api.use('/schedule', scheduleRouter({ readNote, now }));
  if (capture) api.use('/capture', captureRouter({ capture }));
  api.use('/status', statusRouter({ readBattery, now }));
  api.use('/dev', devRouter({ readPullRequests, listDevServers, stopDevServer, clock }));
  api.use('/agent', agentRouter({ listSessions, readEvents: readAgentEvents, readUsage, launch, approvals, clock }));
  if (mac) api.use('/mac', macRouter({ mac, listSessions, readHealth, shortcuts, clock }));
  api.use((req, res) => res.status(404).json({ error: 'not_found' }));
  app.use('/api', api);

  return app;
}
