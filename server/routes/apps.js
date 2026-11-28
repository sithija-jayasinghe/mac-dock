import express from 'express';

export function appsRouter({ apps, launch, appIcon }) {
  const router = express.Router();
  const byId = new Map(apps.map((a) => [a.id, a]));

  router.get('/', (req, res) => {
    res.json({ apps: apps.map(({ id, label }) => ({ id, label })) });
  });

  router.get('/:id/icon', async (req, res) => {
    const entry = byId.get(req.params.id);
    const file = entry && (await appIcon(entry));
    if (!file) return res.status(404).set('Cache-Control', 'no-store').json({ error: 'no_icon' });
    res.set('Cache-Control', 'private, max-age=86400');
    // The icon cache lives in .cache/, which sendFile would otherwise refuse as a dotfile path.
    res.sendFile(file, { dotfiles: 'allow' });
  });

  router.post('/:id/launch', async (req, res) => {
    const entry = byId.get(req.params.id);
    if (!entry) return res.status(404).json({ error: 'unknown_app' });
    try {
      await launch(entry.app);
      res.json({ ok: true, id: entry.id });
    } catch (err) {
      console.error(`launch failed for ${entry.app}:`, err.stderr?.trim() || err.message);
      res.status(502).json({ error: 'launch_failed' });
    }
  });

  return router;
}
