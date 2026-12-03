import express from 'express';

/**
 * GET  /api/mac          volume, keep-awake state, whether Lock really locks, Claude sessions working
 * POST /api/mac/volume   { level } | { step: 1 | -1 } | { muted }  -> the new volume
 * POST /api/mac/awake    { on }                                    -> the keep-awake state
 * POST /api/mac/lock     turns the display off (locks when the Mac asks for the password at once)
 * POST /api/mac/sleep    answers first, then puts the Mac to sleep
 */
export function macRouter({ mac, listSessions, sleepDelayMs = 1_000 }) {
  const router = express.Router();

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
    const [vol, locks, busy] = await Promise.all([volume(), mac.locksImmediately(), working()]);
    res.json({ volume: vol, awake: mac.keepAwake.status(), locks, claudeWorking: busy });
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
