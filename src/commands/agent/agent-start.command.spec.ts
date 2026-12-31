import { Command } from 'commander';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawnSync } from 'child_process';
import { AgentCommandExit } from '../agent-helper';
import { ensureAgentHubInstalled, getAgentHubVersion } from '../agenthub-helper';
import { resolveAgentHubLaunchConfig, runAgentHubManager } from '../agenthub.command';
import { activateAgentsForRuntime } from './agent-activation';
import { executeAgentStart, executeAgentSearxng, registerAgentStartCommand, registerAgentSearxngCommands } from './agent-start.command';
import { registerLegacyRuntimeCommands } from '../legacy-runtime.command';

jest.mock('../agenthub.command', () => ({ ...jest.requireActual('../agenthub.command'),
  resolveAgentHubLaunchConfig: jest.fn(), runAgentHubManager: jest.fn() }));
jest.mock('./agent-activation', () => ({ activateAgentsForRuntime: jest.fn(async () => 'skipped') }));
jest.mock('../agenthub-helper', () => ({ ensureAgentHubInstalled: jest.fn(), getAgentHubVersion: jest.fn() }));
jest.mock('child_process', () => ({ spawn: jest.fn(), spawnSync: jest.fn() }));

let project: string;
let oldCwd: string;
let oldEnv: NodeJS.ProcessEnv;
beforeEach(() => {
  jest.resetAllMocks();
  oldCwd = process.cwd();
  oldEnv = process.env;
  process.env = { ...oldEnv };
  process.exitCode = 0;
  project = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'agent-manager-start-')));
  for (const folder of ['solid-api', 'solid-ui']) {
    fs.mkdirSync(path.join(project, folder));
    fs.writeFileSync(path.join(project, folder, 'package.json'), '{}');
  }
  process.chdir(project);
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
  jest.mocked(resolveAgentHubLaunchConfig).mockImplementation(async (_root, options) => ({
    command: '/runtime', env: { AGENT_HUB_MANAGER_BIND_HOST: options.host || '127.0.0.1' },
    port: options.port, logLevel: options.logLevel,
  }));
  jest.mocked(runAgentHubManager).mockResolvedValue(0);
  jest.mocked(ensureAgentHubInstalled).mockReturnValue('/runtime');
  jest.mocked(getAgentHubVersion).mockReturnValue('0.1.9');
  jest.mocked(spawnSync).mockReturnValue({ status: 0 } as any);
});
afterEach(() => {
  process.exitCode = 0;
  process.chdir(oldCwd);
  process.env = oldEnv;
  fs.rmSync(project, { recursive: true, force: true });
  jest.restoreAllMocks();
});

function cli() {
  const program = new Command().exitOverride().configureOutput({ writeErr: () => undefined });
  const agent = program.command('agent');
  registerAgentStartCommand(agent);
  registerAgentSearxngCommands(agent);
  return program;
}

it('uses the exact shared-manager help description and exposes no agent selectors or process commands', () => {
  const agent = cli().commands[0];
  const start = agent.commands.find(c => c.name() === 'start')!;
  expect(start.description()).toBe('Start the shared AgentHub runtime manager.');
  expect(start.helpInformation()).toContain('Start the shared AgentHub runtime manager.');
  expect(start.options.map(o => o.long)).not.toContain('--agent-id');
  expect(start.options.map(o => o.long)).not.toContain('--agent-name');
  expect(agent.commands.map(c => c.name())).not.toContain('process');
});

it.each(['--agent-id', '--agent-name'])('rejects %s before launching anything', async flag => {
  await expect(cli().parseAsync(['agent', 'start', flag, '7'], { from: 'user' })).rejects.toMatchObject({ code: 'commander.unknownOption' });
  expect(resolveAgentHubLaunchConfig).not.toHaveBeenCalled();
  expect(runAgentHubManager).not.toHaveBeenCalled();
});

it('starts the shared manager with the default port and forwards every retained start option', async () => {
  await cli().parseAsync(['agent', 'start'], { from: 'user' });
  expect(resolveAgentHubLaunchConfig).toHaveBeenLastCalledWith(project, expect.objectContaining({ port: '9001', env: [] }));
  await cli().parseAsync(['agent', 'start', '-p', '9002', '-H', '0.0.0.0', '--local', '-l', 'DEBUG', '--plain',
    '--env', 'AGENT_HUB_MCP_ENABLED=true', '--env', 'AGENT_HUB_SEARXNG_AUTOSTART=1'], { from: 'user' });
  expect(resolveAgentHubLaunchConfig).toHaveBeenLastCalledWith(project, expect.objectContaining({
    port: '9002', host: '0.0.0.0', local: true, logLevel: 'DEBUG', plain: true,
    env: ['AGENT_HUB_MCP_ENABLED=true', 'AGENT_HUB_SEARXNG_AUTOSTART=1'],
  }));
  expect(runAgentHubManager).toHaveBeenLastCalledWith('/runtime', project,
    { AGENT_HUB_MANAGER_BIND_HOST: '0.0.0.0' }, '9002', 'DEBUG', true);
});

it('validates options and the project before resolving/installing a runtime', async () => {
  for (const options of [{ port: '0' }, { port: '9001', logLevel: 'noisy' }, { port: '9001', env: ['broken'] }]) {
    expect(await executeAgentStart(options)).toBe(1);
  }
  fs.unlinkSync(path.join(project, 'solid-ui/package.json'));
  expect(await executeAgentStart({ port: '9001' })).toBe(1);
  expect(resolveAgentHubLaunchConfig).not.toHaveBeenCalled();
});

it('returns supervisor failure codes and handles runtime upgrade exits', async () => {
  jest.mocked(runAgentHubManager).mockResolvedValueOnce(7);
  expect(await executeAgentStart({ port: '9001' })).toBe(7);
  jest.mocked(resolveAgentHubLaunchConfig).mockRejectedValueOnce(new AgentCommandExit(0, 'Upgrade finished'));
  expect(await executeAgentStart({ port: '9001' })).toBe(0);
});

it('keeps agenthub retired and prints guidance instead of dispatching to start', async () => {
  const program = cli();
  registerLegacyRuntimeCommands(program);
  await program.parseAsync(['agenthub', 'start', '--local'], { from: 'user' });
  expect(resolveAgentHubLaunchConfig).not.toHaveBeenCalled();
  expect(console.log).toHaveBeenCalledWith(expect.stringContaining('solidctl agent start --local'));
});

it.each([
  ['up', [], ['up', '--wait', '60']],
  ['up', ['--wait', '0'], ['up', '--wait', '0']],
  ['down', [], ['down']], ['status', [], ['status']],
  ['logs', [], ['logs', '--tail', '100']],
  ['logs', ['--tail', '200'], ['logs', '--tail', '200']],
] as const)('supports searxng %s with its retained defaults and overrides', async (operation, options, expected) => {
  process.chdir(os.tmpdir()); // SearXNG is machine-wide: no project root is required.
  await cli().parseAsync(['agent', 'searxng', operation, ...options, '--local', '--env', 'AGENT_HUB_SEARXNG_PORT=8899'], { from: 'user' });
  expect(ensureAgentHubInstalled).toHaveBeenCalledWith(expect.objectContaining({ local: true }));
  expect(spawnSync).toHaveBeenLastCalledWith('/runtime', ['searxng', ...expected], expect.objectContaining({
    stdio: 'inherit', env: expect.objectContaining({ AGENT_HUB_SEARXNG_PORT: '8899' }),
  }));
});

it('rejects invalid SearXNG arguments before installation and propagates runtime errors', () => {
  expect(executeAgentSearxng('up', { wait: '-1' })).toBe(1);
  expect(executeAgentSearxng('logs', { tail: 'invalid' })).toBe(1);
  expect(ensureAgentHubInstalled).not.toHaveBeenCalled();
  jest.mocked(spawnSync).mockReturnValueOnce({ status: 1 } as any);
  expect(executeAgentSearxng('status', {})).toBe(1);
  expect(console.error).toHaveBeenCalledWith(expect.stringContaining('does not support SearXNG'));
  jest.mocked(spawnSync).mockReturnValueOnce({ status: 0 } as any).mockReturnValueOnce({ status: 3 } as any);
  expect(executeAgentSearxng('status', {})).toBe(3);
});

it('switches MCP clients for the started project and ends the wait when the manager stops', async () => {
  let alive: boolean | undefined;
  jest.mocked(runAgentHubManager).mockImplementation(async () => {
    alive = jest.mocked(activateAgentsForRuntime).mock.calls[0][0].isAlive();
    return 0;
  });
  await cli().parseAsync(['agent', 'start', '--port', '9002'], { from: 'user' });
  const request = jest.mocked(activateAgentsForRuntime).mock.calls[0][0];
  expect(request).toMatchObject({ projectRoot: project, port: '9002', bindHost: '127.0.0.1' });
  expect(alive).toBe(true);
  expect(request.isAlive()).toBe(false);
});
