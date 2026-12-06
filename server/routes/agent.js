import express from 'express';
import { agentState } from '../lib/agentEvents.js';

/**
 * GET  /api/agent        open Claude Code sessions, approvals waiting on me, finished tasks
 * GET  /api/agent/usage  plan usage (5-hour session and week), cached for a few minutes
 * POST /api/agent/open   brings the Claude app forward on the Mac
 * POST /api/agent/approvals/hold   from the PermissionRequest hook on this Mac only:
 *                                  waits for the phone, answers { decision }
 * POST /api/agent/approvals/:id    { decision: 'allow' | 'deny' } from the phone, once
 * Approving is the only thing the phone can send to a session: allow or deny one
 * waiting request, as it is. It can't change the request or add permission rules.
 */
export function agentRouter({ listSessions, readEvents, readUsage, launch, approvals = null, clock = Date.now, usageMs = 3 * 60_000 }) {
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
      const state = agentState({ sessions, events, now: clock() });
      const waiting = approvals?.list() ?? [];
      // A request the phone can answer shows on that session's "Needs you" row.
      const card = (a) => ({ id: a.id, tool: a.tool, detail: a.detail, expiresAt: a.expiresAt });
      const needsYou = state.needsYou.map((n) => {
        const approval = waiting.find((a) => a.session === n.id);
        return approval ? { ...n, approval: card(approval) } : n;
      });
      // One the event log hasn't caught up with still gets its own row.
      for (const a of waiting) {
        if (!needsYou.some((n) => n.id === a.session)) {
          needsYou.push({ id: a.session, project: a.project, name: null, tool: a.tool, since: clock(), approval: card(a) });
        }
      }
      res.json({ ...state, needsYou, hooks: installed, approvals: Boolean(approvals), error });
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

  if (approvals) {
    router.post('/approvals/hold', async (req, res) => {
      // Only the hook on this Mac may hold a request; the phone can only answer one.
      if (!LOOPBACK.has(req.socket.remoteAddress)) return res.status(403).json({ error: 'local_only' });
      const { session_id: session, cwd, tool_name: tool, tool_input: input } = req.body ?? {};
      const controller = new AbortController();
      // The hook gave up (timeout, or the session ended): stop holding.
      res.on('close', () => {
        if (!res.writableEnded) controller.abort();
      });
      const decision = await approvals.hold({ session, cwd, tool, input }, controller.signal);
      if (!res.writableEnded && !controller.signal.aborted) res.json({ decision });
    });

    router.post('/approvals/:id', (req, res) => {
      const decision = req.body?.decision;
      if (decision !== 'allow' && decision !== 'deny') return res.status(400).json({ error: 'bad_decision' });
      if (!approvals.decide(req.params.id, decision)) return res.status(410).json({ error: 'approval_gone' });
      res.status(204).end();
    });
  }

  return router;
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
