import { create } from 'zustand';
import { useCoreStore } from '../store/coreStore';
import { useTeamStore } from '../store/teamStore';
import { useUiStore } from '../store/uiStore';
import {
  CORE_LOCAL_ACTIONS,
  ClientMessage,
  IS_REMOTE_CLIENT,
  ServerMessage,
  StatePatch,
  StoreName,
  WS_CLOSE_UNAUTHORIZED,
  WS_PATH,
} from './protocol';

/**
 * Browser side of the self-hosted mode: mirrors server state into the local
 * Zustand stores and turns store actions into RPC calls.
 */

type ConnectionStatus = 'connecting' | 'online' | 'offline';

interface RemoteState {
  status: ConnectionStatus;
  serverHasKey: boolean;
  serverModel: string;
}

export const useRemoteStore = create<RemoteState>(() => ({
  status: 'connecting',
  serverHasKey: false,
  serverModel: '',
}));

let socket: WebSocket | null = null;
let nextId = 1;
let retryDelay = 1000;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();

type Outgoing = ClientMessage extends infer M ? (M extends { id: number } ? Omit<M, 'id'> : never) : never;

function send(msg: Outgoing): Promise<any> {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      reject(new Error('Not connected to the server'));
      return;
    }
    pending.set(id, { resolve, reject });
    socket.send(JSON.stringify({ ...msg, id }));
  });
}

/** Sends a chat message to an agent; resolves when the agent has answered. */
export function remoteChat(agentIndex: number, text: string): Promise<{ closeChat: boolean }> {
  return send({ type: 'chat', agentIndex, text });
}

/** Asks the server to produce the final asset after manual output review. */
export function remoteGenerateFinal(prompt: string, params: unknown): Promise<void> {
  return send({ type: 'generateFinal', prompt, params });
}

function applyPatch(patch: StatePatch) {
  if (patch.team) useTeamStore.setState(patch.team as any);
  if (patch.ui) useUiStore.setState(patch.ui as any);
  if (patch.core) {
    const prev = useCoreStore.getState();
    useCoreStore.setState(patch.core as any);
    const next = useCoreStore.getState();
    // The server cannot open modals on this device; do it when results land.
    if (prev.phase !== 'done' && next.phase === 'done' && next.finalOutput) {
      next.setFinalOutputOpen(true);
    }
    if (next.phase === 'idle' && prev.phase !== 'idle') {
      next.setFinalOutputOpen(false);
    }
  }
}

function handleMessage(raw: string) {
  let msg: ServerMessage;
  try {
    msg = JSON.parse(raw);
  } catch {
    return;
  }
  switch (msg.type) {
    case 'hello':
      useRemoteStore.setState({ serverHasKey: msg.hasKey, serverModel: msg.model });
      break;
    case 'state':
      applyPatch(msg.patch);
      break;
    case 'result': {
      const p = pending.get(msg.id);
      if (!p) break;
      pending.delete(msg.id);
      if (msg.ok) p.resolve(msg.data);
      else p.reject(new Error(msg.error || 'Server error'));
      break;
    }
    case 'error':
      useUiStore.getState().setBYOKOpen(true, msg.message);
      break;
  }
}

function connect() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  const ws = new WebSocket(`${proto}//${location.host}${WS_PATH}`);
  socket = ws;
  useRemoteStore.setState({ status: 'connecting' });

  ws.onopen = () => {
    retryDelay = 1000;
    useRemoteStore.setState({ status: 'online' });
  };
  ws.onmessage = (e) => handleMessage(typeof e.data === 'string' ? e.data : '');
  ws.onclose = (e) => {
    socket = null;
    pending.forEach((p) => p.reject(new Error('Connection lost')));
    pending.clear();
    if (e.code === WS_CLOSE_UNAUTHORIZED) {
      location.href = '/login';
      return;
    }
    useRemoteStore.setState({ status: 'offline' });
    setTimeout(connect, retryDelay);
    retryDelay = Math.min(retryDelay * 2, 15000);
  };
}

/** Replaces shared store actions with functions that run them on the server. */
function forwardActions(store: StoreName, optimistic: boolean) {
  const api: any = store === 'core' ? useCoreStore : useTeamStore;
  const local = new Set<string>(store === 'core' ? CORE_LOCAL_ACTIONS : []);
  const state = api.getState();
  const wrapped: Record<string, unknown> = {};

  for (const [name, fn] of Object.entries(state)) {
    if (typeof fn !== 'function' || local.has(name)) continue;
    wrapped[name] = (...args: unknown[]) => {
      // Team edits apply locally at once so editors stay responsive; the
      // server's broadcast then confirms (or corrects) the result.
      const result = optimistic ? (fn as Function)(...args) : undefined;
      send({ type: 'call', store, action: name, args }).catch((err) => {
        console.error(`[remote] ${store}.${name} failed:`, err);
        useUiStore.getState().setBYOKOpen(true, err.message);
      });
      return result;
    };
  }
  api.setState(wrapped);
}

let started = false;

/** Starts mirroring the server. No-op unless built with `--mode server`. */
export function startRemoteClient() {
  if (!IS_REMOTE_CLIENT || started) return;
  started = true;
  forwardActions('core', false);
  forwardActions('team', true);
  connect();
}
