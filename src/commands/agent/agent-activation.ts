import { setTimeout as delay } from 'node:timers/promises';
import { activateMcpRegistration, type ActivationRequest } from '../mcp/activation/activation';
import { agentsOfProject, defaultHomeDir, loadRegistry } from '../mcp/activation/registry';
import { clientsNeedingReload, formatActivationReport } from '../mcp/activation/report';
import { fetchHealth, probeHost, projectFingerprint } from '../mcp/mcp-lifecycle';
import { AgentConnection, AgentHubClient, AgentHubHttpError, resolveAgentSettings } from './agent-client';

export interface AgentActivationOptions {
  projectRoot: string;
  bindHost: string;
  port: string;
  log: (message: string) => void;
  /** false once the manager stopped; ends the wait */
  isAlive: () => boolean;
  homeDir?: string;
  timeoutMs?: number;
  pollMs?: number;
  settings?: { managerUrl: string; apiKey: string; projectName: string };
  connect?: (agentName: string) => Promise<AgentConnection>;
  activation?: Pick<ActivationRequest, 'detect' | 'platform' | 'appData' | 'clients'>;
}

/**
 * Once this project's manager answers, make its installed agents the only active
 * local SolidX entries in the MCP clients. Agents that were never installed are not
 * added, but entries of other projects are switched off either way. Never throws.
 */
export async function activateAgentsForRuntime(opts: AgentActivationOptions): Promise<'activated' | 'skipped' | 'failed'> {
  const { log } = opts;
  const deadline = Date.now() + (opts.timeoutMs ?? 120_000);
  const pollMs = opts.pollMs ?? 1000;
  const waiting = () => opts.isAlive() && Date.now() < deadline;
  const failed = (reason: string) => {
    if (!opts.isAlive()) return 'skipped' as const;
    log(`MCP clients were not switched: ${reason}`);
    return 'failed' as const;
  };
  try {
    let health = await fetchHealth(opts.bindHost, opts.port);
    while (health?.status !== 'ready' && waiting()) {
      await delay(pollMs);
      health = await fetchHealth(opts.bindHost, opts.port);
    }
    if (!opts.isAlive()) return 'skipped';
    if (health?.status !== 'ready') return failed(`AgentHub did not become ready on port ${opts.port}.`);
    // An older runtime reports no project; there the key check below decides.
    if (health.projectFingerprint && health.projectFingerprint !== projectFingerprint(opts.projectRoot)) {
      return failed(`port ${opts.port} is served by the AgentHub of a different SolidX project.`);
    }

    const host = probeHost(opts.bindHost);
    const managerUrl = `http://${host.includes(':') && !host.startsWith('[') ? `[${host}]` : host}:${opts.port}`;
    const settings = opts.settings ?? resolveAgentSettings({ managerUrl }, opts.projectRoot);
    const connect = opts.connect ?? ((agentName: string) =>
      new AgentHubClient(settings, { agentName }).get<AgentConnection>('connection'));
    // The manager checks the key against the SolidX API, which may still be starting.
    const connection = async (agentName: string) => {
      for (;;) {
        try { return await connect(agentName); }
        catch (err) {
          if ((err instanceof AgentHubHttpError && [401, 403, 404].includes(err.status)) || !waiting()) throw err;
          await delay(pollMs);
        }
      }
    };

    const homeDir = opts.homeDir ?? defaultHomeDir();
    const installed = agentsOfProject(loadRegistry(homeDir), settings.projectName);
    const targets = installed.length ? installed
      : [{ agentName: 'ozzy', serverName: `solidx-${settings.projectName}-ozzy-agent` }];
    let active = false;
    let hadError = false;
    const reload = new Set<string>();
    for (const { agentName, serverName } of targets) {
      let agent: AgentConnection;
      try { agent = await connection(agentName); }
      catch (err) {
        hadError = true;
        failed(`${serverName}: ${err instanceof Error ? err.message : String(err)}`);
        continue;
      }
      if (!opts.isAlive()) return 'skipped';
      if (!agent.mcpEnabled) return failed('the AgentHub MCP bridge is disabled.');
      const result = await activateMcpRegistration({
        ...opts.activation,
        target: { projectName: settings.projectName, serverName, url: agent.mcpUrl, apiKey: settings.apiKey,
          kind: 'agent', agentId: agent.id, agentName: agent.name, managerUrl: settings.managerUrl },
        targetMode: 'if-present', source: 'runtime', homeDir,
      });
      active ||= result.clients.some(client => client.targetActive && client.status !== 'error');
      hadError ||= result.hadError;
      const changed = result.clients.filter(client => ['changed', 'error', 'skipped'].includes(client.status));
      if (changed.length) {
        log(`Updated MCP clients for ${settings.projectName}:`);
        for (const line of formatActivationReport({ ...result, clients: changed })) log(`  ${line}`);
      }
      for (const client of clientsNeedingReload(result)) reload.add(client);
    }
    if (!active && !hadError) log(`No agent of ${settings.projectName} is installed in an MCP client. Run \`solidctl agent install\` to add Ozzy.`);
    if (reload.size) log(`Restart or reload to apply: ${[...reload].join(', ')}`);
    return hadError ? 'failed' : active ? 'activated' : 'skipped';
  } catch (err) {
    return failed(err instanceof Error ? err.message : String(err));
  }
}
