import { tokensMatch } from './lib/token.js';

export const COOKIE_NAME = 'macdock_token';

const cookieOptions = {
  httpOnly: true,
  sameSite: 'strict',
  path: '/',
  maxAge: 365 * 24 * 60 * 60 * 1000,
  // No `secure`: the server runs over plain HTTP on the local network.
};

function readCookie(req, name) {
  for (const part of (req.headers.cookie ?? '').split(';')) {
    const [key, ...rest] = part.trim().split('=');
    if (key === name) return decodeURIComponent(rest.join('='));
  }
  return undefined;
}

function tokenFromRequest(req) {
  const header = req.get('authorization');
  if (header?.startsWith('Bearer ')) return header.slice(7);
  return readCookie(req, COOKIE_NAME);
}

// `GET /any/page?token=...` with a valid token sets the cookie and redirects to the clean URL.
export function tokenLink(token) {
  return (req, res, next) => {
    if (req.method !== 'GET' || !('token' in req.query)) return next();
    const url = new URL(req.originalUrl, 'http://localhost');
    url.searchParams.delete('token');
    if (tokensMatch(String(req.query.token), token)) {
      res.cookie(COOKIE_NAME, token, cookieOptions);
    }
    res.redirect(302, url.pathname + url.search);
  };
}

// `POST /auth/token { token }`: fallback for the home-screen app, which may not share Safari's cookies.
export function tokenLogin(token) {
  return (req, res) => {
    if (!tokensMatch(req.body?.token, token)) return res.status(401).json({ error: 'unauthorized' });
    res.cookie(COOKIE_NAME, token, cookieOptions);
    res.status(204).end();
  };
}

export function requireAuth(token) {
  return (req, res, next) => {
    if (tokensMatch(tokenFromRequest(req), token)) return next();
    res.status(401).json({ error: 'unauthorized' });
  };
}
