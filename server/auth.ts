import crypto from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import express, { type Request, type Response, type NextFunction } from 'express';
import type { ServerConfig } from './config';
import { loginPage } from './loginPage';

/**
 * Single-user login: username + password from the environment, and a signed,
 * HttpOnly session cookie. No database needed; changing SESSION_SECRET signs
 * every device out.
 */

const COOKIE = 'dlg_session';
const MAX_FAILURES = 8;
const FAILURE_WINDOW_MS = 15 * 60 * 1000;

const sha256 = (s: string) => crypto.createHash('sha256').update(s).digest();
const safeEqual = (a: string, b: string) => crypto.timingSafeEqual(sha256(a), sha256(b));

function sign(payload: string, secret: string) {
  return crypto.createHmac('sha256', secret).update(payload).digest('base64url');
}

function createToken(config: ServerConfig) {
  const exp = Date.now() + config.sessionDays * 24 * 60 * 60 * 1000;
  const payload = Buffer.from(JSON.stringify({ u: config.username, exp })).toString('base64url');
  return `${payload}.${sign(payload, config.sessionSecret)}`;
}

function verifyToken(token: string | undefined, config: ServerConfig): boolean {
  if (!token) return false;
  const [payload, mac] = token.split('.');
  if (!payload || !mac || !safeEqual(mac, sign(payload, config.sessionSecret))) return false;
  try {
    const { u, exp } = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return u === config.username && typeof exp === 'number' && exp > Date.now();
  } catch {
    return false;
  }
}

function readCookie(header: string | undefined, name: string): string | undefined {
  if (!header) return undefined;
  for (const part of header.split(';')) {
    const [k, ...v] = part.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return undefined;
}

export function isAuthenticated(req: IncomingMessage, config: ServerConfig): boolean {
  return verifyToken(readCookie(req.headers.cookie, COOKIE), config);
}

/** Client IP, honouring Cloudflare's header when the tunnel is in front. */
function clientIp(req: Request): string {
  return (req.headers['cf-connecting-ip'] as string) || req.ip || 'unknown';
}

const failures = new Map<string, { count: number; first: number }>();

function isLockedOut(ip: string) {
  const f = failures.get(ip);
  if (!f) return false;
  if (Date.now() - f.first > FAILURE_WINDOW_MS) {
    failures.delete(ip);
    return false;
  }
  return f.count >= MAX_FAILURES;
}

function recordFailure(ip: string) {
  const f = failures.get(ip);
  if (!f || Date.now() - f.first > FAILURE_WINDOW_MS) failures.set(ip, { count: 1, first: Date.now() });
  else f.count++;
}

export function authRoutes(config: ServerConfig) {
  const router = express.Router();
  const isSecure = (req: Request) => req.secure || req.headers['x-forwarded-proto'] === 'https';

  router.get('/login', (req, res) => {
    if (isAuthenticated(req, config)) return res.redirect('/');
    res.type('html').send(loginPage());
  });

  router.post('/login', express.urlencoded({ extended: false, limit: '4kb' }), async (req, res) => {
    const ip = clientIp(req);
    if (isLockedOut(ip)) {
      return res.status(429).type('html').send(loginPage('Too many attempts. Try again in 15 minutes.'));
    }

    const { username = '', password = '' } = req.body ?? {};
    const ok = safeEqual(String(username), config.username) && safeEqual(String(password), config.password);

    if (!ok) {
      recordFailure(ip);
      await new Promise((r) => setTimeout(r, 800)); // slow down guessing
      return res.status(401).type('html').send(loginPage('Incorrect username or password.'));
    }

    failures.delete(ip);
    res.cookie(COOKIE, createToken(config), {
      httpOnly: true,
      secure: isSecure(req),
      sameSite: 'lax',
      maxAge: config.sessionDays * 24 * 60 * 60 * 1000,
      path: '/',
    });
    res.redirect('/');
  });

  router.post('/logout', (req, res) => {
    res.clearCookie(COOKIE, { path: '/' });
    res.redirect('/login');
  });

  return router;
}

/** Blocks everything behind the login, except the routes registered before it. */
export function requireAuth(config: ServerConfig) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (isAuthenticated(req, config)) return next();
    if (req.method === 'GET' && req.accepts('html')) return res.redirect('/login');
    res.status(401).json({ error: 'unauthorized' });
  };
}
