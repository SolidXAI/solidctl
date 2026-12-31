import fs from 'fs';
import os from 'os';
import path from 'path';
import { config as loadDotenv } from 'dotenv';
import { kebabCase } from 'lodash';
import { readAdminApiKeyForProject } from '../../helpers/test-hub-client';

export interface AgentOptions {
  agentId?: string;
  agentName?: string;
  managerUrl?: string;
  apiKey?: string;
  project?: string;
  clients?: string;
  agents?: string;
  name?: string;
  dryRun?: boolean;
  force?: boolean;
  json?: boolean;
  tail?: string | boolean;
  follow?: boolean;
}

export interface AgentConnection { id: number; name: string; title: string; mcpEnabled: boolean; mcpUrl: string; mcpIdUrl: string }
export interface LogEntry { id: string; text: string }
export interface AgentLogs { name: string; processes: Array<{ processId: string; runner: string; status: string; entries: LogEntry[]; error?: string }> }
export interface AgentInfo extends AgentConnection {
  status: string; running: boolean; description?: string; runner: string;
  minProcesses: number; maxProcesses: number; cpu?: number; memory?: number; configVersion: number;
  reasoningModel: string; fastModel: string; stepLimit: number; turnStepLimit: number; costLimit: number;
  tools: number; skills: number; processCounts: Record<string, number>; liveProcesses: number;
  sessions: Record<string, number>; runningSessions: number; jobs: Record<string, number>;
  processes: Array<Record<string, any>>; historicalProcessCount: number;
}

export function agentSelector(options: AgentOptions): { reference: string; by: 'id' | 'name' } {
  if (options.agentId !== undefined && options.agentName !== undefined) throw new Error('Use either --agent-id or --agent-name, not both.');
  if (options.agentId !== undefined) {
    if (!/^[1-9]\d*$/.test(options.agentId) || Number(options.agentId) > 2147483647) throw new Error('--agent-id must be a positive database ID.');
    return { reference: options.agentId, by: 'id' };
  }
  const name = options.agentName === undefined ? 'ozzy' : options.agentName.trim();
  if (!name || name.includes('/')) throw new Error('--agent-name must be a non-empty agent name without slashes.');
  return { reference: name, by: 'name' };
}

export function parseTail(value: string | boolean | undefined, follow = false): { lines: number; follow: boolean } {
  const raw = value === true || value === undefined ? '100' : String(value);
  const match = /^([1-9]\d*)(f)?$/.exec(raw);
  if (!match || Number(match[1]) > 10000) throw new Error('--tail must be 1–10000 lines, optionally followed by f (for example 100f).');
  return { lines: Number(match[1]), follow: follow || !!match[2] };
}

export function resolveAgentSettings(options: AgentOptions, cwd = process.cwd()) {
  agentSelector(options);
  loadDotenv({ path: path.join(cwd, '.env'), quiet: true });
  loadDotenv({ path: path.join(cwd, 'solid-api', '.env'), quiet: true });
  const managerUrl = (options.managerUrl || process.env.AGENT_HUB_URL || process.env.AGENT_HUB_MCP_PUBLIC_URL
    || process.env.AGENT_HUB_MANAGER_URL || `http://127.0.0.1:${process.env.AGENT_HUB_MANAGER_PORT || '9001'}`).replace(/\/+$/, '');
  let parsed: URL;
  try { parsed = new URL(managerUrl); } catch { throw new Error('--manager-url must be an absolute HTTP(S) URL.'); }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.search || parsed.hash) {
    throw new Error('--manager-url must be an HTTP(S) URL without credentials, query parameters or fragments.');
  }
  const projectName = options.project || kebabCase(path.basename(cwd));
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(projectName)) throw new Error('--project must be a kebab-case project name.');
  let apiKey = options.apiKey || process.env.AGENT_HUB_API_KEY || process.env.SOLIDX_API_KEY;
  if (!apiKey) {
    if (options.project) {
      const file = path.join(process.env.HOME || os.homedir(), '.solidx', projectName, 'mcp.json');
      try { apiKey = JSON.parse(fs.readFileSync(file, 'utf8')).solidxAdminApiKey?.apiKey; } catch { /* actionable error below */ }
    } else {
      apiKey = readAdminApiKeyForProject(cwd);
    }
  }
  if (typeof apiKey !== 'string' || !apiKey.trim()) throw new Error('No API key found. Pass --api-key, set AGENT_HUB_API_KEY, or run solid seed in this project.');
  return { managerUrl, apiKey, projectName };
}

export class AgentHubHttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export class AgentHubClient {
  constructor(readonly settings: { managerUrl: string; apiKey: string }, private readonly options: AgentOptions) {}

  async get<T>(operation: 'connection' | 'info' | 'logs', extra: Record<string, string> = {}, signal?: AbortSignal): Promise<T> {
    const selector = agentSelector(this.options);
    const query = new URLSearchParams({ by: selector.by, ...extra });
    const url = `${this.settings.managerUrl}/api/agents/${encodeURIComponent(selector.reference)}/${operation}?${query}`;
    let response: Response;
    try {
      response = await fetch(url, { headers: { 'solidx-api-key': this.settings.apiKey },
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(60000)]) : AbortSignal.timeout(60000) });
    } catch (error) {
      if (signal?.aborted) throw error;
      throw new Error(`Cannot reach AgentHub at ${this.settings.managerUrl}. Start it with solidctl start:dev --agent, or check --manager-url.`);
    }
    if (!response.ok) {
      const messages: Record<number, string> = {
        401: 'AgentHub rejected the API key.',
        403: operation === 'connection' ? 'This user does not have access to the agent.' : 'AgentHub admin access is required for info and logs.',
        404: 'Agent or endpoint not found. Check the agent selector and update the AgentHub runtime.',
      };
      throw new AgentHubHttpError(response.status, messages[response.status] || `AgentHub returned HTTP ${response.status}.`);
    }
    return response.json() as Promise<T>;
  }
}
