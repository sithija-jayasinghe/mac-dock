import express from 'express';

export function statusRouter({ readBattery, now = () => new Date() }) {
  const router = express.Router();

  router.get('/', async (req, res) => {
    let battery = null;
    try {
      battery = await readBattery();
    } catch (err) {
      console.error('reading the battery failed:', err.message);
    }
    res.set('Cache-Control', 'no-store').json({ online: true, time: now().toISOString(), battery });
  });

  return router;
}
