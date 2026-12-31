import { Command } from 'commander';
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { config as loadDotenv } from 'dotenv';
import { activateAgentsForRuntime } from './agent-activation';
import { AgentCommandExit } from '../agent-helper';
import { ensureAgentHubInstalled, getAgentHubVersion } from '../agenthub-helper';
import { AGENT_HUB_DEFAULT_PORT, AgentHubOptions, parseAgentHubPort, parseAgentHubLogLevel,
  parseEnvAssignments, resolveAgentHubLaunchConfig, runAgentHubManager } from '../agenthub.command';

export async function executeAgentStart(options: AgentHubOptions): Promise<number> {
  try {
    parseAgentHubPort(options.port);
    parseAgentHubLogLevel(options.logLevel);
    parseEnvAssignments(options.env);
    const projectRoot = process.cwd();
    for (const file of ['solid-api/package.json', 'solid-ui/package.json']) {
      if (!fs.existsSync(path.join(projectRoot, file))) {
        throw new Error(`Run solidctl agent start from the SolidX project root. Missing ${file}.`);
      }
    }
    const launch = await resolveAgentHubLaunchConfig(projectRoot, options);
    console.log(`solidx-agenthub-runtime v${getAgentHubVersion(launch.command)}`);
    console.log(`Starting shared AgentHub runtime manager on ${launch.env.AGENT_HUB_MANAGER_BIND_HOST}:${launch.port} (log level ${launch.env.AGENT_HUB_LOG_LEVEL || 'INFO'})`);
    let running = true;
    void activateAgentsForRuntime({
      projectRoot, bindHost: launch.env.AGENT_HUB_MANAGER_BIND_HOST, port: launch.port,
      log: message => console.log(message), isAlive: () => running,
    });
    try {
      return await runAgentHubManager(launch.command, projectRoot, launch.env, launch.port, launch.logLevel, options.plain);
    } finally {
      running = false;
    }
  } catch (error) {
    if (error instanceof AgentCommandExit) return error.exitCode;
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

const collectEnv = (value: string, previous: string[] = []) => [...previous, value];

export function registerAgentStartCommand(agent: Command) {
  agent.command('start')
    .description('Start the shared AgentHub runtime manager.')
    .option('-p, --port <port>', 'Manager port', AGENT_HUB_DEFAULT_PORT)
    .option('-H, --host <host>', 'Manager bind host (default: AGENT_HUB_MANAGER_BIND_HOST or 127.0.0.1)')
    .option('--local', 'Use the editable runtime checkout specified by AGENT_HUB_RUNTIME_PATH')
    .option('-l, --log-level <level>', 'Logging verbosity: CRITICAL, ERROR, WARNING, INFO, DEBUG (default: environment or INFO)')
    .option('--env <KEY=VALUE>', 'Pass a runtime environment variable (repeatable)', collectEnv, [])
    .option('--plain', 'Disable interactive terminal controls')
    .addHelpText('after', '\nStarts the shared manager for all configured agents.\n' +
      'Agent ID/name selectors apply to install, info and logs.\n' +
      'Interactive controls: q quit, c clear, r restart; Ctrl+C stops the manager and local descendants.\n\n' +
      'Examples:\n' +
      '  solidctl agent start\n' +
      '  solidctl agent start --local --port 9002 --log-level DEBUG\n' +
      '  solidctl agent start --env AGENT_HUB_MCP_ENABLED=true\n' +
      '  solidctl agent start --local --env AGENT_HUB_SEARXNG_AUTOSTART=1\n')
    .action(async (options: AgentHubOptions) => {
      const code = await executeAgentStart(options);
      if (code) process.exitCode = code;
    });
}

export type SearxngOptions = { local?: boolean; env?: string[]; wait?: string; tail?: string };

export function buildSearxngEnv(projectRoot: string, assignments: string[] = []): Record<string, string> {
  const overrides = parseEnvAssignments(assignments);
  loadDotenv({ path: path.join(projectRoot, '.env'), quiet: true });
  loadDotenv({ path: path.join(projectRoot, 'solid-api', '.env'), quiet: true });
  return { ...(process.env as Record<string, string>), ...overrides };
}

export function runAgentSearxng(command: string, args: string[], env: Record<string, string>): number {
  const probe = spawnSync(command, ['searxng', '--help'], { env, stdio: 'pipe', timeout: 15000 });
  if (probe.status !== 0) {
    throw new Error(`AgentHub runtime v${getAgentHubVersion(command)} does not support SearXNG commands. Upgrade it or use --local with AGENT_HUB_RUNTIME_PATH.`);
  }
  const result = spawnSync(command, ['searxng', ...args], { env, stdio: 'inherit' });
  if (result.error) throw new Error(`Failed to run AgentHub SearXNG: ${result.error.message}`);
  return result.status ?? 1;
}

function nonNegative(value: string, flag: string): string {
  if (!/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) throw new Error(`${flag} must be a non-negative integer.`);
  return value;
}

export function executeAgentSearxng(operation: 'up' | 'down' | 'status' | 'logs', options: SearxngOptions): number {
  try {
    const args: string[] = [operation];
    if (operation === 'up') args.push('--wait', nonNegative(options.wait ?? '60', '--wait'));
    if (operation === 'logs') args.push('--tail', nonNegative(options.tail ?? '100', '--tail'));
    const env = buildSearxngEnv(process.cwd(), options.env);
    const command = ensureAgentHubInstalled(options);
    return runAgentSearxng(command, args, env);
  } catch (error) {
    if (error instanceof AgentCommandExit) return error.exitCode;
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

export function registerAgentSearxngCommands(agent: Command) {
  const searxng = agent.command('searxng').description('Manage the local SearXNG container used by AgentHub web search (requires Docker)');
  for (const operation of ['up', 'down', 'status', 'logs'] as const) {
    const descriptions = { up: 'Start SearXNG and wait for health', down: 'Remove the SearXNG container, keeping its settings',
      status: 'Show container state and health; exits nonzero if unhealthy', logs: 'Print recent SearXNG container logs' };
    const command = searxng.command(operation).description(descriptions[operation])
      .option('--local', 'Use the editable runtime from AGENT_HUB_RUNTIME_PATH')
      .option('--env <KEY=VALUE>', 'Pass a runtime environment variable (repeatable)', collectEnv, []);
    if (operation === 'up') command.option('--wait <seconds>', 'Health wait timeout; 0 skips the wait', '60');
    if (operation === 'logs') command.option('--tail <lines>', 'Number of recent lines', '100');
    command.action((options: SearxngOptions) => {
      const code = executeAgentSearxng(operation, options);
      if (code) process.exitCode = code;
    });
  }
}
