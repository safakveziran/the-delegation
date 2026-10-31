import type { IncomingMessage, Server } from 'node:http';
import { WebSocket, WebSocketServer } from 'ws';
import { isAuthenticated } from './auth';
import type { ServerConfig } from './config';
import { SimulationHost, sharedCoreState, teamState } from './simulationHost';
import {
  CORE_LOCAL_ACTIONS,
  ClientMessage,
  ServerMessage,
  StatePatch,
  StoreName,
  UI_SYNCED_KEYS,
  WS_CLOSE_UNAUTHORIZED,
  WS_PATH,
} from '../src/integration/remote/protocol';
import { useCoreStore } from '../src/integration/store/coreStore';
import { useTeamStore } from '../src/integration/store/teamStore';
import { useUiStore } from '../src/integration/store/uiStore';

/**
 * Keeps every signed-in device in sync: pushes state changes out over a
 * WebSocket and runs the actions devices send back.
 */

type Snapshot = Record<'core' | 'team' | 'ui', Record<string, unknown>>;

function uiState() {
  const s = useUiStore.getState() as unknown as Record<string, unknown>;
  return Object.fromEntries(UI_SYNCED_KEYS.map((k) => [k, s[k]]));
}

const snapshot = (): Snapshot => ({ core: sharedCoreState(), team: teamState(), ui: uiState() });

/** Top-level keys whose value changed (stores replace values immutably). */
function diff(prev: Snapshot, next: Snapshot): StatePatch | null {
  const patch: StatePatch = {};
  let changed = false;
  for (const store of ['core', 'team', 'ui'] as const) {
    for (const [k, v] of Object.entries(next[store])) {
      if (prev[store][k] !== v) {
        (patch[store] ??= {})[k] = v;
        changed = true;
      }
    }
  }
  return changed ? patch : null;
}

const LOCAL_ACTIONS = new Set<string>(CORE_LOCAL_ACTIONS);

function callableAction(store: StoreName, action: string): Function | null {
  const state: Record<string, unknown> =
    store === 'core' ? (useCoreStore.getState() as any) : store === 'team' ? (useTeamStore.getState() as any) : {};
  if (store === 'core' && LOCAL_ACTIONS.has(action)) return null;
  if (!Object.prototype.hasOwnProperty.call(state, action)) return null;
  const fn = state[action];
  return typeof fn === 'function' ? fn : null;
}

function originAllowed(req: IncomingMessage, config: ServerConfig) {
  const origin = req.headers.origin;
  if (!origin) return false;
  if (config.allowedOrigins.includes(origin)) return true;
  try {
    const host = new URL(origin).host;
    const forwarded = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
    return host === req.headers.host || (!!forwarded && host === forwarded);
  } catch {
    return false;
  }
}

export function attachSyncHub(server: Server, config: ServerConfig, host: SimulationHost) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 32 * 1024 * 1024 });
  const alive = new WeakMap<WebSocket, boolean>();

  server.on('upgrade', (req, socket, head) => {
    if (new URL(req.url || '/', 'http://x').pathname !== WS_PATH) return socket.destroy();
    if (!originAllowed(req, config)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n');
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => {
      if (!isAuthenticated(req, config)) return ws.close(WS_CLOSE_UNAUTHORIZED, 'unauthorized');
      wss.emit('connection', ws, req);
    });
  });

  const sendTo = (ws: WebSocket, msg: ServerMessage) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  };
  const broadcast = (msg: ServerMessage) => {
    const data = JSON.stringify(msg);
    wss.clients.forEach((ws) => ws.readyState === WebSocket.OPEN && ws.send(data));
  };

  // Batch store changes into one patch at most every 50 ms.
  let last = snapshot();
  let timer: NodeJS.Timeout | null = null;
  const schedule = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      const next = snapshot();
      const patch = diff(last, next);
      last = next;
      if (patch && wss.clients.size > 0) broadcast({ type: 'state', full: false, patch });
    }, 50);
  };
  useCoreStore.subscribe(schedule);
  useTeamStore.subscribe(schedule);
  useUiStore.subscribe(schedule);

  wss.on('connection', (ws) => {
    alive.set(ws, true);
    ws.on('pong', () => alive.set(ws, true));
    sendTo(ws, { type: 'hello', hasKey: host.hasKey, model: host.model });
    sendTo(ws, { type: 'state', full: true, patch: snapshot() });

    ws.on('message', async (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }
      const id = typeof msg?.id === 'number' ? msg.id : 0;
      try {
        let data: unknown;
        if (msg.type === 'call') {
          const fn = callableAction(msg.store, String(msg.action));
          if (!fn || !Array.isArray(msg.args)) throw new Error(`Action not allowed: ${msg.store}.${msg.action}`);
          fn(...msg.args);
        } else if (msg.type === 'chat') {
          if (typeof msg.text !== 'string' || !msg.text.trim()) throw new Error('Empty message');
          data = await host.chat(Number(msg.agentIndex), msg.text);
        } else if (msg.type === 'generateFinal') {
          const params = msg.params && typeof msg.params === 'object' ? (msg.params as Record<string, unknown>) : {};
          await host.generateFinal(String(msg.prompt ?? ''), params);
        } else {
          throw new Error('Unknown message');
        }
        sendTo(ws, { type: 'result', id, ok: true, data });
      } catch (err) {
        sendTo(ws, { type: 'result', id, ok: false, error: err instanceof Error ? err.message : String(err) });
      }
    });
  });

  const heartbeat = setInterval(() => {
    wss.clients.forEach((ws) => {
      if (!alive.get(ws)) return ws.terminate();
      alive.set(ws, false);
      ws.ping();
    });
  }, 30000);
  wss.on('close', () => clearInterval(heartbeat));

  return { broadcastError: (message: string) => broadcast({ type: 'error', message }) };
}
