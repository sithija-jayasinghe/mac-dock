import crypto from 'node:crypto';
import fs from 'node:fs';

export function generateToken() {
  return crypto.randomBytes(32).toString('base64url');
}

// Returns ACCESS_TOKEN from the environment, or creates one and saves it to the .env file.
export function ensureToken(envPath = '.env') {
  const existing = process.env.ACCESS_TOKEN?.trim();
  if (existing) return existing;

  const token = generateToken();
  const line = `ACCESS_TOKEN=${token}`;
  const current = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
  const next = /^ACCESS_TOKEN=.*$/m.test(current)
    ? current.replace(/^ACCESS_TOKEN=.*$/m, line)
    : `${current}${current && !current.endsWith('\n') ? '\n' : ''}${line}\n`;
  fs.writeFileSync(envPath, next, { mode: 0o600 });
  process.env.ACCESS_TOKEN = token;
  return token;
}

export function tokensMatch(candidate, token) {
  if (typeof candidate !== 'string' || !candidate) return false;
  const a = crypto.createHash('sha256').update(candidate).digest();
  const b = crypto.createHash('sha256').update(token).digest();
  return crypto.timingSafeEqual(a, b);
}
