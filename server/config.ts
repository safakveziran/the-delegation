import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** Settings read from the environment (or the `.env` file next to package.json). */
export interface ServerConfig {
  port: number;
  host: string;
  dataDir: string;
  staticDir: string;
  username: string;
  password: string;
  sessionSecret: string;
  sessionDays: number;
  geminiApiKey: string;
  defaultModel: string | undefined;
  /** Extra origins allowed to open the WebSocket, besides the page's own host. */
  allowedOrigins: string[];
}

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    console.error(`\n[config] Missing ${name}. Copy .env.example to .env and fill it in.\n`);
    process.exit(1);
  }
  return value;
}

/** Uses SESSION_SECRET, or creates one in the data dir on first start. */
function loadSessionSecret(dataDir: string): string {
  const fromEnv = process.env.SESSION_SECRET?.trim();
  if (fromEnv) return fromEnv;
  const file = path.join(dataDir, 'session-secret');
  if (fs.existsSync(file)) return fs.readFileSync(file, 'utf8').trim();
  const secret = crypto.randomBytes(48).toString('base64url');
  fs.writeFileSync(file, secret, { mode: 0o600 });
  return secret;
}

export function loadConfig(): ServerConfig {
  try {
    process.loadEnvFile?.('.env');
  } catch {
    // No .env file; rely on the real environment.
  }

  const root = process.cwd();
  const dataDir = path.resolve(root, process.env.DATA_DIR || 'data');
  fs.mkdirSync(path.join(dataDir, 'media'), { recursive: true });

  const password = required('APP_PASSWORD');
  if (password.length < 12) {
    console.error('\n[config] APP_PASSWORD must be at least 12 characters.\n');
    process.exit(1);
  }

  return {
    port: Number(process.env.PORT || 8080),
    host: process.env.HOST || '0.0.0.0',
    dataDir,
    staticDir: path.resolve(root, process.env.STATIC_DIR || 'dist-server'),
    username: required('APP_USERNAME'),
    password,
    sessionSecret: loadSessionSecret(dataDir),
    sessionDays: Number(process.env.SESSION_DAYS || 30),
    geminiApiKey: process.env.GEMINI_API_KEY?.trim() || '',
    defaultModel: process.env.GEMINI_MODEL?.trim() || undefined,
    allowedOrigins: (process.env.ALLOWED_ORIGINS || '')
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean),
  };
}
