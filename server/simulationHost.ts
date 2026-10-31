import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { ServerConfig } from './config';
import { writeJsonAtomic } from './fileStorage';
import { CORE_LOCAL_KEYS } from '../src/integration/remote/protocol';
import { useCoreStore } from '../src/integration/store/coreStore';
import { getActiveAgentSet, useTeamStore } from '../src/integration/store/teamStore';
import { useUiStore } from '../src/integration/store/uiStore';
import { AgentSimulation } from '../src/simulation/core/AgentSimulation';
import { DEFAULT_MODELS } from '../src/core/llm/constants';
import { setAssetPostProcessor } from '../src/core/llm/assetHooks';

/**
 * Runs the one shared agent simulation for every connected device, keeps the
 * project on disk so it survives restarts, and stores generated media locally.
 */

const LOCAL = new Set<string>(CORE_LOCAL_KEYS);

/** The parts of the core store that make up "the project" (no functions, no per-device UI). */
export function sharedCoreState(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(useCoreStore.getState())) {
    if (typeof v !== 'function' && !LOCAL.has(k)) out[k] = v;
  }
  return out;
}

export function teamState(): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(useTeamStore.getState())) {
    if (typeof v !== 'function') out[k] = v;
  }
  return out;
}

const EXT: Record<string, string> = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif',
  'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/ogg': 'ogg',
  'audio/L16': 'pcm', 'video/mp4': 'mp4', 'video/webm': 'webm',
};
const DEFAULT_EXT = { image: 'png', audio: 'mp3', video: 'mp4' } as const;

function installMediaStore(config: ServerConfig) {
  const mediaDir = path.join(config.dataDir, 'media');

  setAssetPostProcessor(async (type, content) => {
    const id = crypto.randomUUID();

    const dataUrl = content.match(/^data:([^;,]+)(?:;[^,]*)?;base64,(.+)$/s);
    if (dataUrl) {
      const ext = EXT[dataUrl[1]] || DEFAULT_EXT[type];
      fs.writeFileSync(path.join(mediaDir, `${id}.${ext}`), Buffer.from(dataUrl[2], 'base64'));
      return `/media/${id}.${ext}`;
    }

    // Image and audio arrive as bare base64.
    if (type !== 'video' && content.length > 64 && /^[A-Za-z0-9+/=\r\n]+$/.test(content)) {
      const ext = DEFAULT_EXT[type];
      fs.writeFileSync(path.join(mediaDir, `${id}.${ext}`), Buffer.from(content, 'base64'));
      return `/media/${id}.${ext}`;
    }

    if (/^https?:\/\//.test(content)) {
      // Provider links (e.g. Veo videos) carry the API key; fetch them here
      // so the key never reaches a browser.
      const res = await fetch(content, { redirect: 'follow' });
      if (!res.ok || !res.body) throw new Error(`Could not download generated ${type} (HTTP ${res.status})`);
      const mime = (res.headers.get('content-type') || '').split(';')[0].trim();
      const ext = EXT[mime] || DEFAULT_EXT[type];
      await pipeline(Readable.fromWeb(res.body as any), fs.createWriteStream(path.join(mediaDir, `${id}.${ext}`)));
      return `/media/${id}.${ext}`;
    }

    return content;
  });
}

export class SimulationHost {
  private simulation: AgentSimulation | null = null;
  private saveTimer: NodeJS.Timeout | null = null;
  private readonly projectFile: string;

  constructor(private readonly config: ServerConfig, onError: (message: string) => void) {
    this.projectFile = path.join(config.dataDir, 'project.json');

    useUiStore.getState().setLlmConfig({
      apiKey: config.geminiApiKey,
      model: config.defaultModel || DEFAULT_MODELS.text,
    });

    this.restoreProject();
    installMediaStore(config);

    // Errors that the browser app would show in the API-key dialog.
    useUiStore.subscribe((s) => {
      if (s.isBYOKOpen && s.byokError) {
        const message = s.byokError;
        useUiStore.setState({ isBYOKOpen: false, byokError: null });
        onError(message);
      }
    });

    useCoreStore.subscribe(() => this.scheduleSave());

    // Switching teams needs a fresh set of agents (the project resets itself).
    useTeamStore.subscribe((s, prev) => {
      if (s.selectedAgentSetId !== prev.selectedAgentSetId) this.restart();
    });

    this.restart();
  }

  private restoreProject() {
    try {
      const saved = JSON.parse(fs.readFileSync(this.projectFile, 'utf8'));
      // An interrupted asset generation will not resume on its own.
      useCoreStore.setState({ ...saved, isGeneratingAsset: false });
      console.log(`[host] Restored project (phase: ${saved.phase ?? 'idle'}, tasks: ${saved.tasks?.length ?? 0})`);
    } catch {
      // First start, or no project saved yet.
    }
  }

  private scheduleSave() {
    if (this.saveTimer) return;
    this.saveTimer = setTimeout(() => this.save(), 1000);
  }

  save() {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = null;
    writeJsonAtomic(this.projectFile, sharedCoreState());
  }

  private restart() {
    this.simulation?.dispose();
    useUiStore.setState({ agentStatuses: {} });
    this.simulation = new AgentSimulation(getActiveAgentSet());
    // Pick up tasks that were running when the server last stopped.
    setTimeout(() => this.simulation?.processScheduledTasks(), 2000);
  }

  get hasKey() {
    return !!this.config.geminiApiKey;
  }

  get model() {
    return useUiStore.getState().llmConfig.model;
  }

  /** Same flow as the browser chat panel, run on the server. */
  async chat(agentIndex: number, text: string): Promise<{ closeChat: boolean }> {
    const agent = this.simulation?.getAgent(agentIndex);
    if (!agent) throw new Error('Unknown agent');
    if (!agent.canChat()) throw new Error(`${agent.data.name} is busy right now. Try again when they are idle.`);

    const before = useCoreStore.getState();
    useCoreStore.setState((s) => ({
      agentHistories: {
        ...s.agentHistories,
        [agentIndex]: [...(s.agentHistories[agentIndex] || []), { role: 'user', content: text }],
      },
    }));

    // Keeps the lead from starting work while the user is still briefing it.
    useUiStore.setState({ isChatting: true, selectedNpcIndex: agentIndex });
    try {
      await this.simulation!.handleUserMessage(agentIndex, text);
    } finally {
      useUiStore.getState().setChatting(false);
    }

    const after = useCoreStore.getState();
    return { closeChat: before.userBrief !== after.userBrief || before.phase !== after.phase };
  }

  async generateFinal(prompt: string, params: Record<string, unknown>) {
    const lead = this.simulation?.getAgent(getActiveAgentSet().leadAgent.index);
    if (!lead) throw new Error('No lead agent');
    await lead.brain.processFinalAsset(prompt, params);
  }
}
