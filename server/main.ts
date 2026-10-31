import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { authRoutes, requireAuth } from './auth';
import type { ServerConfig } from './config';
import type { FileStorage } from './fileStorage';
import { SimulationHost } from './simulationHost';
import { attachSyncHub } from './syncHub';

export function start(config: ServerConfig, storage: FileStorage) {
  const indexHtml = path.join(config.staticDir, 'index.html');
  if (!fs.existsSync(indexHtml)) {
    console.error(`\n[server] ${indexHtml} not found. Run "npm run build:server" first.\n`);
    process.exit(1);
  }

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', true);

  app.use((_req, res, next) => {
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    next();
  });

  // Public: health check and what the sign-in page itself needs.
  app.get('/healthz', (_req, res) => res.json({ ok: true }));
  app.get(['/favicon.ico', '/images/the-delegation.svg'], (req, res) =>
    res.sendFile(path.join(config.staticDir, req.path)),
  );
  app.use(authRoutes(config));

  // Everything below requires a signed-in session.
  app.use(requireAuth(config));
  app.use('/media', express.static(path.join(config.dataDir, 'media'), {
    immutable: true,
    maxAge: '365d',
    setHeaders: (res) => res.setHeader('Cache-Control', 'private, max-age=31536000, immutable'),
  }));
  app.use(express.static(config.staticDir, { index: false }));
  app.get('*', (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.sendFile(indexHtml);
  });

  const server = http.createServer(app);
  let broadcastError: (message: string) => void = () => {};
  const host = new SimulationHost(config, (message) => broadcastError(message));
  ({ broadcastError } = attachSyncHub(server, config, host));

  server.listen(config.port, config.host, () => {
    console.log(`[server] The Delegation is running on http://localhost:${config.port}`);
    if (!config.geminiApiKey) console.warn('[server] GEMINI_API_KEY is not set; agents cannot think yet.');
  });

  const shutdown = () => {
    console.log('[server] Saving and shutting down…');
    host.save();
    storage.flush();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}
