import { superviseRuntime } from '../helpers/runtime-supervisor';
import { ChildProcess, spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import { config as loadDotenv, parse as parseDotenv } from 'dotenv';
import {
  checkAgentHubUpdate,
  ensureAgentHubDatabaseDriver,
  ensureAgentHubInstalled,
} from './agenthub-helper';
import { buildBridgedEnv } from './mcp-launch';

export const AGENT_HUB_DEFAULT_PORT = '9001';
export const AGENT_HUB_LOG_LEVELS = ['CRITICAL', 'ERROR', 'WARNING', 'INFO', 'DEBUG'] as const;

export type AgentHubOptions = {
  port: string;
  host?: string;
  local?: boolean;
  plain?: boolean;
  env?: string[];
  logLevel?: string;
};

export type AgentHubLaunchConfig = {
  command: string;
  env: Record<string, string>;
  port: string;
  logLevel?: string;
};

export function parseEnvAssignments(assignments: string[] = [], flag = '--env'): Record<string, string> {
  return assignments.reduce<Record<string, string>>((env, assignment) => {
    const separator = assignment.indexOf('=');
    const key = separator === -1 ? '' : assignment.slice(0, separator);
    const value = separator === -1 ? '' : assignment.slice(separator + 1);

    if (separator === -1 || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) {
      throw new Error(`Invalid ${flag} assignment "${assignment}". Expected KEY=VALUE.`);
    }

    env[key] = value;
    return env;
  }, {});
}

export function buildAgentHubEnv(projectRoot: string, host?: string, overrides: Record<string, string> = {}): Record<string, string> {
  loadDotenv({ path: path.join(projectRoot, '.env'), quiet: true });
  const env = buildBridgedEnv(projectRoot, overrides);
  env.SOLIDX_API_BASE_URL ||= env.BASE_URL;
  env.AGENT_HUB_MANAGER_BIND_HOST = host || env.AGENT_HUB_MANAGER_BIND_HOST || '127.0.0.1';
  const missing = ['DATABASE_URL', 'SOLIDX_API_BASE_URL'].filter((key) => !env[key]);
  if (missing.length) {
    throw new Error(`AgentHub requires ${missing.join(', ')}. Set them in .env, solid-api/.env, or your environment (BASE_URL and DEFAULT_DATABASE_* are also supported).`);
  }
  return env;
}

export function parseAgentHubPort(port: string, flag = '--port'): string {
  if (!/^\d+$/.test(port) || +port < 1 || +port > 65535) {
    throw new Error(`${flag} must be an integer between 1 and 65535.`);
  }
  return port;
}

export function parseAgentHubLogLevel(logLevel: string | undefined, flag = '--log-level'): string | undefined {
  if (!logLevel) return undefined;
  const normalized = logLevel.toUpperCase();
  if (!AGENT_HUB_LOG_LEVELS.includes(normalized as (typeof AGENT_HUB_LOG_LEVELS)[number])) {
    throw new Error(`${flag} must be one of ${AGENT_HUB_LOG_LEVELS.join(', ')}.`);
  }
  return normalized;
}

/** Honor the runtime checkout's AGENT_HUB_LOG_LEVEL when the OS env does not set it. */
export function applyAgentHubRuntimeLogLevel(): void {
  const runtimePath = process.env.AGENT_HUB_RUNTIME_PATH;
  const runtimeEnvPath = runtimePath ? path.join(path.resolve(runtimePath), '.env') : undefined;
  if (runtimeEnvPath && fs.existsSync(runtimeEnvPath) && !process.env.AGENT_HUB_LOG_LEVEL) {
    const runtimeEnv = parseDotenv(fs.readFileSync(runtimeEnvPath));
    if (runtimeEnv.AGENT_HUB_LOG_LEVEL) process.env.AGENT_HUB_LOG_LEVEL = runtimeEnv.AGENT_HUB_LOG_LEVEL;
  }
}

export function assembleAgentHubEnv(
  projectRoot: string,
  options: { host?: string; env?: string[]; logLevel?: string } = {},
): Record<string, string> {
  const overrides = parseEnvAssignments(options.env);
  applyAgentHubRuntimeLogLevel();
  const env = buildAgentHubEnv(projectRoot, options.host, overrides);
  if (options.logLevel) env.AGENT_HUB_LOG_LEVEL = options.logLevel;
  return env;
}

export function agentHubManagerArgs(port: string, logLevel?: string): string[] {
  const args = ['manager', '--port', port];
  if (logLevel) args.push('--log-level', logLevel);
  return args;
}

export function spawnAgentHubManager(
  command: string,
  projectRoot: string,
  env: Record<string, string>,
  port: string,
  logLevel?: string,
): ChildProcess {
  return spawn(command, agentHubManagerArgs(port, logLevel), {
    cwd: projectRoot,
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: process.platform === 'win32',
    detached: process.platform !== 'win32',
  });
}

export async function resolveAgentHubLaunchConfig(
  projectRoot: string,
  options: { port: string; host?: string; local?: boolean; env?: string[]; logLevel?: string },
): Promise<AgentHubLaunchConfig> {
  const port = parseAgentHubPort(options.port);
  const logLevel = parseAgentHubLogLevel(options.logLevel);
  const env = assembleAgentHubEnv(projectRoot, { ...options, logLevel });
  // Python uses this port for worker callbacks. Keep it aligned with the actual listener.
  env.AGENT_HUB_MANAGER_PORT = port;
  let publicHost = env.AGENT_HUB_MANAGER_BIND_HOST;
  if (['0.0.0.0', '::', '[::]'].includes(publicHost)) publicHost = '127.0.0.1';
  else if (publicHost.includes(':') && !publicHost.startsWith('[')) publicHost = `[${publicHost}]`;
  env.AGENT_HUB_MCP_PUBLIC_URL ||= `http://${publicHost}:${port}`;
  await checkAgentHubUpdate({ isLocal: Boolean(options.local) });
  const command = ensureAgentHubInstalled(options);
  ensureAgentHubDatabaseDriver(command, env.DATABASE_URL);
  return { command, env, port, logLevel };
}

export function runAgentHubManager(command: string, projectRoot: string, env: Record<string, string>, port: string,
                                  logLevel?: string, plain?: boolean): Promise<number> {
  return superviseRuntime(command, agentHubManagerArgs(port, logLevel), {
    cwd: projectRoot, env, label: 'AgentHub manager', plain,
  });
}

