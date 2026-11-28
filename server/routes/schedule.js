import express from 'express';
import { localDateString } from '../lib/dailyNote.js';

export function scheduleRouter({ readNote, now = () => new Date() }) {
  const router = express.Router();

  router.get('/today', async (req, res) => {
    try {
      const note = await readNote(localDateString(now()));
      res.set('Cache-Control', 'no-store').json(note);
    } catch (err) {
      console.error('reading the daily note failed:', err.message);
      res.status(500).json({ error: 'schedule_unavailable' });
    }
  });

  return router;
}
