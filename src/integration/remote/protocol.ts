/**
 * Shared contract between the self-hosted server (server/) and the browser
 * client when the app is built in "server" mode.
 *
 * The server owns the authoritative copy of the core and team stores and runs
 * the agent simulation. Browsers mirror that state over a WebSocket and send
 * their actions back as RPC calls, so every connected device sees and drives
 * the same project.
 */

export type StoreName = 'core' | 'team';

/** Core store keys that describe per-device UI, never synced. */
export const CORE_LOCAL_KEYS = [
  'isKanbanOpen',
  'viewMode',
  'isLogOpen',
  'isFinalOutputOpen',
  'logFilterAgentIndex',
  'isResizing',
] as const;

/** Core store actions that only touch per-device UI, never forwarded. */
export const CORE_LOCAL_ACTIONS = [
  'setKanbanOpen',
  'setLogOpen',
  'setFinalOutputOpen',
  'setIsResizing',
  'setViewMode',
] as const;

/** UI store keys mirrored from the server (driven by the simulation). */
export const UI_SYNCED_KEYS = ['agentStatuses'] as const;

export type StatePatch = Partial<Record<StoreName | 'ui', Record<string, unknown>>>;

export type ServerMessage =
  | { type: 'hello'; hasKey: boolean; model: string }
  | { type: 'state'; full: boolean; patch: StatePatch }
  | { type: 'result'; id: number; ok: boolean; error?: string; data?: unknown }
  | { type: 'error'; message: string };

export type ClientMessage =
  | { type: 'call'; id: number; store: StoreName; action: string; args: unknown[] }
  | { type: 'chat'; id: number; agentIndex: number; text: string }
  | { type: 'generateFinal'; id: number; prompt: string; params: unknown };

export const WS_PATH = '/ws';
/** Close code the server uses when the session cookie is missing or expired. */
export const WS_CLOSE_UNAUTHORIZED = 4401;

/** True in the browser bundle built with `vite build --mode server`. */
export const IS_REMOTE_CLIENT: boolean =
  typeof window !== 'undefined' && (import.meta as any).env?.MODE === 'server';
