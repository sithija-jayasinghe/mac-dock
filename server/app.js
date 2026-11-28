import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

const publicDir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json());

  app.use(express.static(publicDir));

  app.use('/api', (req, res) => res.status(404).json({ error: 'not_found' }));

  return app;
}
