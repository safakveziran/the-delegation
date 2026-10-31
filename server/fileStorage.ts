import fs from 'node:fs';
import path from 'node:path';

/**
 * A `localStorage` stand-in backed by a JSON file, so the app's existing
 * Zustand `persist` stores (teams, settings) survive server restarts.
 * Writes are debounced and atomic (write to temp file, then rename).
 */
export class FileStorage implements Storage {
  private data: Record<string, string> = {};
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly file: string) {
    try {
      this.data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      this.data = {};
    }
  }

  get length() {
    return Object.keys(this.data).length;
  }

  key(index: number): string | null {
    return Object.keys(this.data)[index] ?? null;
  }

  getItem(key: string): string | null {
    return key in this.data ? this.data[key] : null;
  }

  setItem(key: string, value: string): void {
    this.data[key] = String(value);
    this.scheduleFlush();
  }

  removeItem(key: string): void {
    delete this.data[key];
    this.scheduleFlush();
  }

  clear(): void {
    this.data = {};
    this.scheduleFlush();
  }

  private scheduleFlush() {
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), 500);
  }

  flush() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    writeJsonAtomic(this.file, this.data);
  }
}

export function writeJsonAtomic(file: string, value: unknown) {
  const tmp = path.join(path.dirname(file), `.${path.basename(file)}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(value));
  fs.renameSync(tmp, file);
}
