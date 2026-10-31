/**
 * Self-hosted entry point: one server that runs the agents, keeps the project
 * on disk and serves the app behind a login to every device.
 */
import path from 'node:path';
import { loadConfig } from './config';
import { FileStorage } from './fileStorage';

const config = loadConfig();

// The app's stores persist through `localStorage`; give them a file instead.
// This must exist before any store module is imported.
const storage = new FileStorage(path.join(config.dataDir, 'storage.json'));
(globalThis as any).localStorage = storage;

const { start } = await import('./main');
start(config, storage);
