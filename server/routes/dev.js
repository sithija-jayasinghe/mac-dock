import express from 'express';

const KNOWN_ERRORS = new Set(['gh_missing', 'gh_auth']);

/**
 * GET /api/dev/prs: my open pull requests and the ones waiting on my review.
 * Results are cached so the phone can poll without hitting GitHub's rate
 * limits; ?fresh=1 (the refresh button) allows a new fetch after a few seconds.
 */
export function devRouter({ readPullRequests, clock = Date.now, cacheMs = 60_000, freshMs = 10_000 }) {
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

  return router;
}
