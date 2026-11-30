import express from 'express';
import { agentState } from '../lib/agentEvents.js';

/**
 * GET  /api/agent        open Claude Code sessions, approvals waiting on me, finished tasks
 * GET  /api/agent/usage  plan usage (5-hour session and week), cached for a few minutes
 * POST /api/agent/open   brings the Claude app forward on the Mac
 * Show-only: nothing here can approve, deny or send anything to a session.
 */
export function agentRouter({ listSessions, readEvents, readUsage, launch, clock = Date.now, usageMs = 3 * 60_000 }) {
  const router = express.Router();

  router.get('/', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    let sessions = null;
    let error = null;
    try {
      sessions = await listSessions();
    } catch (err) {
      console.error('listing Claude sessions failed:', err.message);
      error = err.code === 'claude_missing' ? 'claude_missing' : 'claude_failed';
    }
    try {
      const { installed, events } = await readEvents();
      res.json({ ...agentState({ sessions, events, now: clock() }), hooks: installed, error });
    } catch (err) {
      console.error('reading agent events failed:', err.message);
      res.status(503).json({ error: 'agent_failed' });
    }
  });

  let usage = null;
  let pending = null;
  router.get('/usage', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!usage || clock() - usage.at >= usageMs) {
      pending ??= readUsage().finally(() => {
        pending = null;
      });
      try {
        usage = { at: clock(), data: await pending };
      } catch (err) {
        console.error('reading Claude usage failed:', err.message);
        if (!usage) return res.status(503).json({ error: err.code === 'claude_missing' ? 'claude_missing' : 'usage_failed' });
      }
    }
    // A window whose reset time has passed is stale; leave it out until the next check.
    const now = clock();
    const fresh = (w) => (w && (!w.resetsAt || Date.parse(w.resetsAt) > now) ? w : null);
    res.json({
      session: fresh(usage.data?.session),
      week: fresh(usage.data?.week),
      checkedAt: new Date(usage.at).toISOString(),
    });
  });

  router.post('/open', async (req, res) => {
    try {
      await launch('Claude');
      res.status(204).end();
    } catch (err) {
      console.error('opening Claude failed:', err.stderr?.trim() || err.message);
      res.status(502).json({ error: 'launch_failed' });
    }
  });

  return router;
}
