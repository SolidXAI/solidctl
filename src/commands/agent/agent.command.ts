import { Command } from 'commander';
import chalk from 'chalk';
import { setTimeout as delay } from 'node:timers/promises';
import { AgentConnection, AgentHubClient, AgentInfo, AgentLogs, AgentOptions, agentSelector, parseTail, resolveAgentSettings } from './agent-client';
import { activateMcpRegistration } from '../mcp/activation/activation';
import { clientsNeedingReload, formatActivationReport } from '../mcp/activation/report';
import { registerAgentStartCommand, registerAgentSearxngCommands } from './agent-start.command';
import { parseAgentsList } from '../mcp/installers/types';
import { upgradeAgentHub } from '../agenthub-helper';

export function formatAgentInfo(info: AgentInfo, managerUrl: string): string[] {
  const lines: string[] = [];
  const row = (label: string, value: unknown) => lines.push(`  ${label.padEnd(23)} ${value ?? '—'}`);
  const heading = (text: string) => lines.push('', chalk.bold(text));
  const counts = (values: Record<string, number>) => Object.entries(values).map(([key, n]) => `${key}: ${n}`).join(' · ') || 'none';
  heading(`${info.title} (${info.name}, ID ${info.id})`);
  row('Runtime', info.running ? 'RUNNING (manager-reported)' : info.liveProcesses ? 'STARTING / NO READY WORKER' : 'NOT RUNNING');
  row('Agent status', info.status);
  row('Manager', managerUrl);
  row('MCP', info.mcpEnabled ? info.mcpUrl : 'DISABLED — set AGENT_HUB_MCP_ENABLED=true and APP_ENCRYPTION_KEY on the manager');
  row('MCP by ID', info.mcpIdUrl);
  heading('Configuration');
  row('Runner', info.runner);
  row('Process pool min / max', `${info.minProcesses} / ${info.maxProcesses}`);
  row('CPU / memory', `${info.cpu ?? 'default'} CPU units / ${info.memory ?? 'default'} MiB`);
  row('Config version', info.configVersion);
  row('Reasoning model', info.reasoningModel || 'not configured');
  row('Fast model', info.fastModel || 'not configured');
  row('Tools / skills', `${info.tools} / ${info.skills}`);
  row('Step / turn limits', `${info.stepLimit} / ${info.turnStepLimit}`);
  row('Cost limit', info.costLimit);
  heading('Activity');
  row('Live processes', info.liveProcesses);
  row('Process states', counts(info.processCounts));
  row('Running sessions', info.runningSessions);
  row('Sessions by state', counts(info.sessions));
  row('Jobs by state', counts(info.jobs));
  heading(`Processes (${info.historicalProcessCount} total; showing ${info.processes.length})`);
  for (const p of info.processes) {
    lines.push(`  ${p.id}  ${p.status}${p.stale ? ' [STALE HEARTBEAT]' : ''}  ${p.runner}`);
    row('  Worker listener', p.internalUrl);
    if (p.publicUrl) row('  Client URL', p.publicUrl);
    row('  Host / port', `${p.host}:${p.port}`);
    row('  PID / runner ref', `${p.pid ?? '—'} / ${p.runnerRef ?? '—'}`);
    row('  Sessions / turns', `${p.openSessions}/${p.maxSessions} sessions · ${p.runningTurns}/${p.maxRunningTurns} turns`);
    row('  Version', `config ${p.configVersion} · runtime ${p.runtimeVersion ?? 'unknown'}${p.restartNeeded ? ' · restart needed' : ''}`);
    row('  Heartbeat', p.heartbeatAt ? `${p.heartbeatAt} (${Math.round(p.heartbeatAgeSeconds)}s ago)` : 'not received');
    row('  Started', p.startedAt);
    if (p.stoppedAt) row('  Stopped', p.stoppedAt);
    lines.push('');
  }
  if (!info.processes.length) row('Workers', 'No process has been started. MCP can start a worker on demand.');
  return lines;
}

export interface AgentCommandDeps {
  log?: (line: string) => void;
  error?: (line: string) => void;
  client?: Pick<AgentHubClient, 'get'>;
  settings?: { managerUrl: string; apiKey: string; projectName: string };
  activate?: typeof activateMcpRegistration;
  signal?: AbortSignal;
  pollMs?: number;
  homeDir?: string;
}

export async function executeAgentCommand(action: 'install' | 'info' | 'logs', options: AgentOptions, deps: AgentCommandDeps = {}): Promise<number> {
  const log = deps.log ?? console.log;
  const error = deps.error ?? console.error;
  try {
    agentSelector(options);
    const tail = action === 'logs' ? parseTail(options.tail, options.follow) : undefined;
    const clients = action === 'install' ? parseAgentsList(options.clients ?? options.agents) : undefined;
    const settings = deps.settings ?? resolveAgentSettings(options);
    const client = deps.client ?? new AgentHubClient(settings, options);
    if (action === 'install') {
      const agent = await client.get<AgentConnection>('connection');
      if (!agent.mcpEnabled) throw new Error('The AgentHub MCP bridge is disabled. Set AGENT_HUB_MCP_ENABLED=true and APP_ENCRYPTION_KEY, then restart AgentHub.');
      const serverName = options.name || `solidx-${settings.projectName}-${agent.name}-agent`;
      const result = await (deps.activate ?? activateMcpRegistration)({
        target: { projectName: settings.projectName, serverName, url: agent.mcpUrl, apiKey: settings.apiKey,
          kind: 'agent', agentId: agent.id, agentName: agent.name, managerUrl: settings.managerUrl },
        targetMode: 'install', source: 'install', clients, force: options.force, homeDir: deps.homeDir,
      }, { dryRun: options.dryRun });
      log(chalk.bold(`Agent MCP install — ${agent.title} (${agent.name}, ID ${agent.id})`));
      log(`  URL: ${agent.mcpUrl}`);
      for (const line of formatActivationReport(result)) log(`  ${line}`);
      if (options.dryRun) log('Dry run — no files were modified.');
      const reload = clientsNeedingReload(result);
      if (reload.length) log(`Restart or reload: ${reload.join(', ')}`);
      if (result.clients.every(p => p.status === 'not-detected')) log('No supported clients detected. Install or launch a supported client first.');
      return result.hadError ? 1 : 0;
    }
    if (action === 'info') {
      const info = await client.get<AgentInfo>('info');
      if (options.json) log(JSON.stringify(info, null, 2));
      else for (const line of formatAgentInfo(info, settings.managerUrl)) log(line);
      return 0;
    }
    const controller = new AbortController();
    const signal = deps.signal ?? controller.signal;
    const stop = () => controller.abort();
    if (!deps.signal) process.once('SIGINT', stop);
    const seen = new Set<string>();
    const errors = new Set<string>();
    const knownProcesses = new Set<string>();
    let first = true;
    try {
      do {
        const window = tail!.follow ? Math.max(1000, tail!.lines) : tail!.lines;
        const snapshot = await client.get<AgentLogs>('logs', { tail: String(window) }, signal);
        if (first) log(chalk.bold(`${snapshot.name} — ${tail!.follow ? 'following logs (Ctrl+C to stop)' : `last ${tail!.lines} lines per process`}`));
        if (first && !snapshot.processes.length) log('No processes or retained logs found for this agent.');
        for (const p of snapshot.processes) {
          if (p.error && !errors.has(`${p.processId}:${p.error}`)) {
            log(`[${p.processId} ${p.runner}] ${p.error}`);
            errors.add(`${p.processId}:${p.error}`);
          }
          const overlap = p.entries.some(e => seen.has(`${p.processId}:${e.id}`));
          const visible = !knownProcesses.has(p.processId) ? p.entries.slice(-tail!.lines) : p.entries;
          const fresh = visible.filter(e => !seen.has(`${p.processId}:${e.id}`));
          if (!first && knownProcesses.has(p.processId) && !overlap && fresh.length === window) {
            log(`[${p.processId}] Log window advanced beyond the previous poll; some earlier lines may no longer be available.`);
          }
          for (const entry of fresh) {
            log(`[${p.processId} ${p.runner}] ${entry.text}`);
            seen.add(`${p.processId}:${entry.id}`);
          }
          for (const entry of p.entries) seen.add(`${p.processId}:${entry.id}`);
          knownProcesses.add(p.processId);
        }
        // Bounded de-duplication memory. Keep the most recent snapshot IDs.
        if (seen.size > 100000) {
          seen.clear();
          for (const p of snapshot.processes) for (const e of p.entries) seen.add(`${p.processId}:${e.id}`);
        }
        first = false;
        if (!tail!.follow) return snapshot.processes.length && snapshot.processes.every(p => !!p.error) ? 1 : 0;
        await delay(deps.pollMs ?? 2000, undefined, { signal });
      } while (!signal.aborted);
    } catch (err) {
      if (!signal.aborted) throw err;
    } finally {
      if (!deps.signal) process.removeListener('SIGINT', stop);
    }
    return 0;
  } catch (err) {
    error(chalk.red(`Agent ${action} failed: ${err instanceof Error ? err.message : String(err)}`));
    return 1;
  }
}

export function registerAgentCommand(program: Command) {
  const agent = program.command('agent').description('Start and upgrade the shared AgentHub manager, install agents in MCP clients, inspect agents, and manage SearXNG');
  registerAgentStartCommand(agent);
  agent.command('upgrade')
    .description('Upgrade the shared AgentHub runtime to the latest release (never prompts)')
    .addHelpText('after', `
Installs the latest beta when solidctl itself is a beta, otherwise the latest stable release.
The runtime is shared by all projects on this machine and is installed if it is missing.
Restart AgentHub afterwards. Checkouts used with --local are not changed.`)
    .action(async () => {
      try {
        await upgradeAgentHub();
      } catch (err) {
        console.error(chalk.red(`Agent upgrade failed: ${err instanceof Error ? err.message : String(err)}`));
        process.exitCode = 1;
      }
    });
  registerAgentSearxngCommands(agent);
  for (const action of ['install', 'info', 'logs'] as const) {
    const command = agent.command(action)
      .description(action === 'install' ? 'Register the agent in detected MCP clients (default: ozzy)' : action === 'info' ? 'Show agent configuration, process health and session counts (default: ozzy)' : 'Read worker logs (default: ozzy, last 100 lines per process)')
      .option('--agent-id <id>', 'Agent database ID; mutually exclusive with --agent-name')
      .option('--agent-name <name>', 'Unique agent name (default: ozzy)')
      .option('--manager-url <url>', 'AgentHub manager URL (default: http://127.0.0.1:9001; respects AGENT_HUB_URL)')
      .option('--api-key <key>', 'SolidX API key (default: environment or ~/.solidx/<project>/mcp.json)')
      .option('--project <name>', 'Project name for saved API-key lookup and client entry naming');
    if (action === 'install') {
      command.option('--clients <list>', 'Comma-separated clients: claude-code,cursor,codex,claude-desktop')
        .option('--agents <list>', 'Alias for --clients (matches the former mcp install option)')
        .option('--name <server>', 'Override the MCP client entry name')
        .option('--dry-run', 'Preview client changes without writing files')
        .option('--force', 'Rewrite client entries even if unchanged');
    } else if (action === 'info') command.option('--json', 'Print the complete status as JSON');
    else command.option('--tail [lines]', 'Last N lines per process; append f to follow (e.g. 100f); maximum 10000', '100')
      .option('-f, --follow', 'Follow new logs until Ctrl+C');
    command.action(async (options: AgentOptions) => {
      const code = await executeAgentCommand(action, options);
      if (code) process.exitCode = code;
    });
  }
}
