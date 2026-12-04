import express from 'express';

/**
 * GET  /api/mac          volume, mic, shortcuts, keep-awake state, whether Lock really locks,
 *                        and how many Claude sessions are working
 * GET  /api/mac/health   CPU, memory, disk, battery health and uptime
 * POST /api/mac/volume   { level } | { step: 1 | -1 } | { muted }  -> the new volume
 * POST /api/mac/mic      { muted }                                 -> the new mic state
 * POST /api/mac/shortcuts/:id/run   runs a shortcut from shortcuts.json, by id
 * POST /api/mac/awake    { on }                                    -> the keep-awake state
 * POST /api/mac/lock     turns the display off (locks when the Mac asks for the password at once)
 * POST /api/mac/sleep    answers first, then puts the Mac to sleep
 */
export function macRouter({ mac, listSessions, readHealth = async () => null, shortcuts = [], clock = Date.now, sleepDelayMs = 1_000, installedMs = 60_000 }) {
  const router = express.Router();
  const byId = new Map(shortcuts.map((s) => [s.id, s]));

  // Which shortcuts exist in the Shortcuts app, checked at most once a minute.
  let installed = null;
  async function installedNames({ fresh = false } = {}) {
    if (fresh || !installed || clock() - installed.at >= installedMs) {
      try {
        installed = { at: clock(), names: await mac.installedShortcuts() };
      } catch (err) {
        console.error('listing shortcuts failed:', err.message);
        return installed?.names ?? null;
      }
    }
    return installed.names;
  }

  async function shortcutList() {
    if (!shortcuts.length) return [];
    const names = await installedNames();
    // When the list can't be read, assume they exist and let a run report the problem.
    return shortcuts.map((s) => ({ id: s.id, label: s.label, name: s.shortcut, ready: names ? names.has(s.shortcut) : true }));
  }

  async function mic() {
    try {
      return await mac.mic.status();
    } catch (err) {
      console.error('reading the mic failed:', err.message);
      return null;
    }
  }

  async function volume() {
    try {
      return await mac.readVolume();
    } catch (err) {
      console.error('reading the volume failed:', err.message);
      return null;
    }
  }

  async function working() {
    try {
      return (await listSessions()).filter((s) => s.status === 'working').length;
    } catch {
      return 0;
    }
  }

  router.get('/', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    const [vol, micState, list, locks, busy] = await Promise.all([volume(), mic(), shortcutList(), mac.locksImmediately(), working()]);
    res.json({ volume: vol, mic: micState, shortcuts: list, awake: mac.keepAwake.status(), locks, claudeWorking: busy });
  });

  router.get('/health', async (req, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      res.json(await readHealth());
    } catch (err) {
      console.error('reading Mac health failed:', err.message);
      res.status(503).json({ error: 'health_failed' });
    }
  });

  router.post('/volume', async (req, res) => {
    const { level, step, muted } = req.body ?? {};
    try {
      if (typeof muted === 'boolean') {
        await mac.setMuted(muted);
      } else if (step === 1 || step === -1) {
        const now = await mac.readVolume();
        if (!now) return res.status(409).json({ error: 'no_volume' });
        await mac.setVolume(mac.steppedLevel(now.level, step));
      } else if (Number.isInteger(level) && level >= 0 && level <= 100) {
        await mac.setVolume(level);
      } else {
        return res.status(400).json({ error: 'bad_volume' });
      }
      res.json({ volume: await volume() });
    } catch (err) {
      console.error('changing the volume failed:', err.message);
      res.status(500).json({ error: 'volume_failed' });
    }
  });

  router.post('/mic', async (req, res) => {
    const muted = req.body?.muted;
    if (typeof muted !== 'boolean') return res.status(400).json({ error: 'bad_mic' });
    try {
      const state = await mac.mic.set(muted);
      if (!state) return res.status(409).json({ error: 'no_mic' });
      res.json({ mic: state });
    } catch (err) {
      console.error('changing the mic failed:', err.message);
      res.status(500).json({ error: 'mic_failed' });
    }
  });

  router.post('/shortcuts/:id/run', async (req, res) => {
    const entry = byId.get(req.params.id);
    if (!entry) return res.status(404).json({ error: 'unknown_shortcut' });
    // Check again before refusing, in case the shortcut was made in the last minute. A missing
    // shortcut is never started: it fails fast now, but there is nothing to run.
    let names = await installedNames();
    if (names && !names.has(entry.shortcut)) names = await installedNames({ fresh: true });
    if (names && !names.has(entry.shortcut)) return res.status(404).json({ error: 'shortcut_missing' });
    try {
      await mac.runShortcut(entry.shortcut);
      res.json({ ok: true, id: entry.id });
    } catch (err) {
      const message = String(err.stderr || err.message);
      console.error(`shortcut "${entry.shortcut}" failed:`, message.trim());
      const missing = /couldn.t find shortcut/i.test(message);
      res.status(missing ? 404 : 502).json({ error: missing ? 'shortcut_missing' : 'shortcut_failed' });
    }
  });

  router.post('/awake', (req, res) => {
    const on = req.body?.on;
    if (typeof on !== 'boolean') return res.status(400).json({ error: 'bad_awake' });
    try {
      res.json({ awake: mac.keepAwake.set(on) });
    } catch (err) {
      console.error('keep awake failed:', err.message);
      res.status(500).json({ error: 'awake_failed' });
    }
  });

  router.post('/lock', async (req, res) => {
    try {
      await mac.displayOff();
      res.status(204).end();
    } catch (err) {
      console.error('turning the display off failed:', err.message);
      res.status(500).json({ error: 'lock_failed' });
    }
  });

  router.post('/sleep', (req, res) => {
    // Answer before sleeping, or the phone would only ever see a dropped connection.
    res.status(202).json({ ok: true });
    setTimeout(() => {
      mac.sleepNow().catch((err) => console.error('sleep failed:', err.message));
    }, sleepDelayMs);
  });

  return router;
}
