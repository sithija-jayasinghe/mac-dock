import express from 'express';

/**
 * POST /api/capture   { text, task }  adds one line ("- text" or "- [ ] text") to
 *                     the Log section of today's daily note, making the note if needed
 */
export function captureRouter({ capture }) {
  const router = express.Router();

  router.post('/', async (req, res) => {
    const { text, task } = req.body ?? {};
    try {
      res.json(await capture({ text, task }));
    } catch (err) {
      if (err.code === 'bad_capture') return res.status(400).json({ error: 'bad_capture' });
      if (err.code === 'note_busy') return res.status(409).json({ error: 'note_busy' });
      console.error('adding to the daily note failed:', err.message);
      res.status(500).json({ error: 'capture_failed' });
    }
  });

  return router;
}
