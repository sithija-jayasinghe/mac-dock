import express from 'express';

const KNOWN_ERRORS = new Set(['gh_missing', 'gh_auth']);

/**
 * GET /api/dev/prs: my open pull requests and the ones waiting on my review.
 * Results are cached so the phone can poll without hitting GitHub's rate
 * limits; ?fresh=1 (the refresh button) allows a new fetch after a few seconds.
 */
export function devRouter({
  readPullRequests,
  listDevServers,
  stopDevServer,
  clock = Date.now,
  cacheMs = 30_000,
  freshMs = 10_000,
}) {
  const router = express.Router();
  let cache = null;
  let pending = null;

  router.get('/prs', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const maxAge = req.query.fresh === '1' ? freshMs : cacheMs;

    if (!cache || clock() - cache.at >= maxAge) {
      pending ??= readPullRequests().finally(() => {
        pending = null;
      });
      try {
        cache = { at: clock(), data: await pending };
      } catch (err) {
        console.error('reading pull requests failed:', err.message);
        return res.status(503).json({ error: KNOWN_ERRORS.has(err.code) ? err.code : 'gh_failed' });
      }
    }

    res.json({ ...cache.data, fetchedAt: new Date(cache.at).toISOString() });
  });

  // GET /api/dev/ports: dev servers listening on a port (empty when none).
  router.get('/ports', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      res.json({ servers: await listDevServers() });
    } catch (err) {
      console.error('listing ports failed:', err.message);
      res.status(503).json({ error: 'ports_failed' });
    }
  });

  // POST /api/dev/ports/:pid/stop: only stops a process from that list.
  router.post('/ports/:pid/stop', async (req, res) => {
    const pid = Number(req.params.pid);
    if (!Number.isInteger(pid) || pid <= 1) return res.status(400).json({ error: 'bad_pid' });
    try {
      if (!(await stopDevServer(pid))) return res.status(404).json({ error: 'not_a_dev_server' });
      res.status(204).end();
    } catch (err) {
      console.error('stopping a dev server failed:', err.message);
      res.status(500).json({ error: 'stop_failed' });
    }
  });

  return router;
}
