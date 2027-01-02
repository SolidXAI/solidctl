import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { Command } from 'commander';
import { AgentHubClient, agentSelector, parseTail } from './agent-client';
import { executeAgentCommand, formatAgentInfo, registerAgentCommand } from './agent.command';
import { activateMcpRegistration } from '../mcp/activation/activation';
import { loadRegistry } from '../mcp/activation/registry';

const settings = { managerUrl: 'http://localhost:9001', apiKey: 'sldx_fixture', projectName: 'demo' };
const agent = { id: 7, name: 'ozzy', title: 'Ozzy', mcpEnabled: true,
  mcpUrl: 'http://localhost:9001/mcp/agents/ozzy', mcpIdUrl: 'http://localhost:9001/mcp/agents/7' };
const info: any = { ...agent, status: 'active', running: false, runner: 'docker', minProcesses: 0,
  maxProcesses: 4, configVersion: 1, tools: 3, skills: 2, sessions: { running: 2 }, runningSessions: 2,
  jobs: { queued: 1 }, processCounts: {}, liveProcesses: 0, processes: [], historicalProcessCount: 0 };

describe('agent selectors and log options', () => {
  it('defaults all three commands to ozzy', async () => {
    expect(agentSelector({})).toEqual({ reference: 'ozzy', by: 'name' });
    const fetchMock = jest.spyOn(globalThis, 'fetch').mockResolvedValue({ ok: true, json: async () => ({}) } as Response);
    try {
      for (const operation of ['connection', 'info', 'logs'] as const) {
        await new AgentHubClient(settings, {}).get(operation);
        expect(String(fetchMock.mock.calls.at(-1)![0])).toContain(`/api/agents/ozzy/${operation}?by=name`);
      }
    } finally { fetchMock.mockRestore(); }
  });
  it('validates mutually exclusive selectors and positive IDs', () => {
    expect(() => agentSelector({ agentId: '1', agentName: 'ozzy' })).toThrow('not both');
    for (const agentId of ['0', '-1', 'abc', '2147483648']) expect(() => agentSelector({ agentId })).toThrow();
    expect(agentSelector({ agentId: '7' })).toEqual({ reference: '7', by: 'id' });
    expect(agentSelector({ agentName: '123' })).toEqual({ reference: '123', by: 'name' });
  });
  it('supports default/bare --tail, Nf and separate --follow', () => {
    expect(parseTail(undefined)).toEqual({ lines: 100, follow: false });
    expect(parseTail(true)).toEqual({ lines: 100, follow: false });
    expect(parseTail('1000f')).toEqual({ lines: 1000, follow: true });
    expect(parseTail('100', true)).toEqual({ lines: 100, follow: true });
    for (const value of ['0', '-1', '10001', 'abc', '1.5']) expect(() => parseTail(value)).toThrow();
  });
  it('registers the real agent subcommands with helpful defaults', () => {
    const program = new Command();
    registerAgentCommand(program);
    const command = program.commands.find(c => c.name() === 'agent')!;
    expect(command.commands.map(c => c.name())).toEqual(['start', 'upgrade', 'searxng', 'install', 'info', 'logs']);
    for (const sub of command.commands.filter(c => ['install', 'info', 'logs'].includes(c.name()))) expect(sub.helpInformation()).toContain('ozzy');
  });
});

describe('agent client installation', () => {
  let home: string;
  beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-install-')); });
  afterEach(() => { fs.removeSync(home); });
  const activate: typeof activateMcpRegistration = (request, options) => activateMcpRegistration({
    ...request, detect: () => true, platform: 'darwin',
  }, options);
  it('keeps the agents of a project together and switches them off for another project', async () => {
    const install = (record: any) => executeAgentCommand('install', {}, { settings, homeDir: home, activate,
      client: { get: async () => record }, log: () => undefined });
    expect(await install(agent)).toBe(0);
    const other = { ...agent, id: 8, name: 'reviewer', mcpUrl: 'http://localhost:9001/mcp/agents/reviewer' };
    expect(await install(other)).toBe(0);
    const codex = fs.readFileSync(path.join(home, '.codex', 'config.toml'), 'utf8');
    expect(codex).toContain(agent.mcpUrl);
    expect(codex).toContain(other.mcpUrl);
    expect(codex).toContain('solidx-api-key = "sldx_fixture"');
    expect(codex).not.toContain('enabled = false');
    expect(Object.keys(loadRegistry(home).agents!)).toHaveLength(2);
    expect(loadRegistry(home).projects).toEqual({});
    await activate({ target: { projectName: 'standalone', serverName: 'solidx-standalone-mcp',
      url: 'http://localhost:9000/mcp', apiKey: 'sldx_other' }, targetMode: 'install', source: 'install', homeDir: home });
    const cursor = fs.readJsonSync(path.join(home, '.cursor', 'mcp.json')).mcpServers;
    expect(Object.keys(cursor)).toEqual(['solidx-standalone-mcp']);
    // Nothing is lost: the definitions are kept for the next time the project runs.
    expect(Object.keys(loadRegistry(home).archived.cursor!).sort()).toEqual(['solidx-demo-ozzy-agent', 'solidx-demo-reviewer-agent']);
  });
  it('previews without creating files and refuses a disabled bridge', async () => {
    expect(await executeAgentCommand('install', { dryRun: true }, { settings, homeDir: home, activate,
      client: { get: async () => agent as any }, log: () => undefined })).toBe(0);
    expect(fs.readdirSync(home)).toEqual([]);
    const errors: string[] = [];
    expect(await executeAgentCommand('install', {}, { settings, homeDir: home, activate,
      client: { get: async () => ({ ...agent, mcpEnabled: false }) as any }, error: s => errors.push(s) })).toBe(1);
    expect(errors.join()).toContain('bridge is disabled');
  });
});

it('prints readable status without declaring an idle agent unavailable', () => {
  const text = formatAgentInfo(info, settings.managerUrl).join('\n');
  expect(text).toContain('NOT RUNNING');
  expect(text).toContain('docker');
  expect(text).toContain('running: 2');
  expect(text).toContain('MCP can start a worker on demand');
});

it('prints JSON status and returns a nonzero exit for API failures', async () => {
  const output: string[] = [];
  expect(await executeAgentCommand('info', { json: true }, { settings, client: { get: async () => info },
    log: s => output.push(s) })).toBe(0);
  expect(JSON.parse(output[0]).name).toBe('ozzy');
  expect(await executeAgentCommand('info', {}, { settings, client: { get: async () => { throw new Error('refused'); } },
    error: () => undefined })).toBe(1);
});

it('follows logs without replaying history, notices new workers and stops on abort', async () => {
  const controller = new AbortController();
  const output: string[] = [];
  let calls = 0;
  const entries = (ids: string[]) => ids.map(id => ({ id, text: `line-${id}` }));
  const get = async () => {
    calls++;
    if (calls === 1) return { name: 'ozzy', processes: [{ processId: 'p1', runner: 'local', entries: entries(['old', 'a', 'b']) }] } as any;
    controller.abort();
    return { name: 'ozzy', processes: [{ processId: 'p1', runner: 'local', entries: entries(['old', 'a', 'b', 'c']) },
      { processId: 'p2', runner: 'docker', entries: entries(['x']) }] } as any;
  };
  const code = await executeAgentCommand('logs', { tail: '2f' }, { settings, client: { get },
    signal: controller.signal, pollMs: 1, log: s => output.push(s) });
  expect(code).toBe(0);
  expect(output.filter(s => s.includes('line-a'))).toHaveLength(1);
  expect(output.join('\n')).not.toContain('line-old');
  expect(output.join('\n')).toContain('line-c');
  expect(output.join('\n')).toContain('[p2 docker] line-x');
});
