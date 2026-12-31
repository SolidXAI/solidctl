import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { executeAgentCommand } from './agent.command';
import { activateMcpRegistration } from '../mcp/activation/activation';
import { CLIENT_SPECS } from '../mcp/activation/clients';
import { AGENT_NAMES, AgentName } from '../mcp/installers/types';
import { emptyRegistry, loadRegistry, registryPath, saveRegistry } from '../mcp/activation/registry';
import { parseCodexServers } from '../mcp/activation/codex-toml';
import { atomicWriteFile } from '../mcp/activation/fs-utils';

const legacy = 'solidx-demo-mcp';
const custom = 'custom.demo';
const other = 'solidx-other-mcp';
const reviewer = 'solidx-demo-reviewer-agent';
const target = 'solidx-demo-ozzy-agent';
const agent = { id: 7, name: 'ozzy', title: 'Ozzy', mcpEnabled: true,
  mcpUrl: 'http://localhost:9001/mcp/agents/ozzy', mcpIdUrl: 'http://localhost:9001/mcp/agents/7' };
const settings = { managerUrl: 'http://localhost:9001', apiKey: 'sldx_new', projectName: 'demo' };
let home: string;
const configPath = (client: AgentName) => CLIENT_SPECS[client].configPath({ homeDir: home, platform: 'darwin' });
const contents = () => Object.fromEntries(AGENT_NAMES.map(client => [client, fs.readFileSync(configPath(client), 'utf8')]));

function jsonEntry(client: AgentName, url: string) {
  return client === 'claude-desktop'
    ? { command: 'npx', args: ['-y', 'mcp-remote', url, '--header', 'solidx-api-key:sldx_old'] }
    : { type: 'http', url, headers: { 'solidx-api-key': 'sldx_old' } };
}
function writeFixture() {
  for (const client of AGENT_NAMES) {
    fs.ensureDirSync(path.dirname(configPath(client)));
    if (client === 'codex') {
      fs.writeFileSync(configPath(client), [
        'model = "gpt-5"', '', `[mcp_servers.${legacy}]`, 'enabled = false', 'url = "http://localhost:9000/mcp"', '',
        '# Keep these profile settings', '[profiles.kept]', 'model = "kept-model"', '',
        `[mcp_servers."${custom}"]`, 'url = "https://legacy.example/custom"', '',
        `[mcp_servers.${other}]`, 'url = "http://localhost:9000/mcp"', '',
        `[mcp_servers.${reviewer}]`, 'url = "http://localhost:9001/mcp/agents/reviewer"', '',
        `[mcp_servers.${legacy}.http_headers]`, 'solidx-api-key = "sldx_old"', '',
        `[mcp_servers."${custom}".http_headers]`, 'solidx-api-key = "sldx_custom"', '',
        `[mcp_servers.${legacy}.env]`, 'OLD_SETTING = "remove-me"', '',
      ].join('\r\n'));
    } else {
      fs.writeJsonSync(configPath(client), { numStartups: 3, mcpServers: {
        [legacy]: jsonEntry(client, 'http://localhost:9000/mcp'),
        [custom]: jsonEntry(client, 'https://legacy.example/custom'),
        [other]: jsonEntry(client, 'http://localhost:9000/mcp'),
        [reviewer]: jsonEntry(client, 'http://localhost:9001/mcp/agents/reviewer'),
        unrelated: { command: 'unrelated-tool' },
      } }, { spaces: 2 });
    }
  }
  const registry = emptyRegistry();
  registry.projects.demo = { serverName: custom, url: 'https://legacy.example/custom', clients: [...AGENT_NAMES], updatedAt: 'before' };
  registry.active = { projectName: 'demo', serverName: custom, source: 'install', pid: 1, activatedAt: 'before' };
  for (const client of AGENT_NAMES) registry.archived[client] = {
    [legacy]: { entry: jsonEntry(client, 'http://localhost:9000/mcp'), archivedAt: 'before' },
    [custom]: { entry: jsonEntry(client, 'https://legacy.example/custom'), archivedAt: 'before' },
    [other]: { entry: jsonEntry(client, 'http://localhost:9000/mcp'), archivedAt: 'before' },
  };
  saveRegistry(home, registry);
}

beforeEach(() => { home = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-legacy-migration-')); writeFixture(); });
afterEach(() => fs.removeSync(home));
const activate: typeof activateMcpRegistration = (request, options) => activateMcpRegistration({
  ...request, detect: () => true, platform: 'darwin',
}, options);
const install = (options = {}, override: typeof activateMcpRegistration = activate, output: string[] = []) =>
  executeAgentCommand('install', options, { settings, homeDir: home, activate: override,
    client: { get: async () => agent as any }, log: line => output.push(line), error: line => output.push(line) });

it('replaces default/custom legacy definitions across all clients, switches off other projects and is idempotent', async () => {
  const before = contents();
  const output: string[] = [];
  expect(await install({}, activate, output)).toBe(0);
  for (const client of AGENT_NAMES) {
    const text = fs.readFileSync(configPath(client), 'utf8');
    if (client === 'codex') {
      // This fixture's `other` has no solidx-api-key header, so solidctl cannot be sure it owns it.
      expect(parseCodexServers(text).map(s => [s.name, s.enabled !== false])).toEqual([[other, true], [reviewer, true], [target, true]]);
      expect(text).not.toContain('OLD_SETTING');
      expect(text).not.toContain('sldx_custom');
      expect(text).toContain('# Keep these profile settings\r\n[profiles.kept]\r\nmodel = "kept-model"');
    } else {
      const json = JSON.parse(text);
      expect(Object.keys(json.mcpServers)).toEqual([reviewer, 'unrelated', target]);
      expect(json.mcpServers[reviewer]).toEqual(JSON.parse(before[client]).mcpServers[reviewer]);
      expect(json.numStartups).toBe(3);
    }
    expect(text).toContain(agent.mcpUrl);
    const backup = fs.readdirSync(path.dirname(configPath(client))).find(f => f.startsWith(`${path.basename(configPath(client))}.solidx-bak-`))!;
    expect(fs.readFileSync(path.join(path.dirname(configPath(client)), backup), 'utf8')).toBe(before[client]);
  }
  expect(output.join('\n')).toContain(`remove legacy ${legacy}`);
  expect(output.join('\n')).toContain(`remove legacy ${custom}`);
  const registry = loadRegistry(home);
  for (const client of AGENT_NAMES) {
    expect(registry.archived[client]?.[legacy]).toBeUndefined();
    expect(registry.archived[client]?.[custom]).toBeUndefined();
    expect(registry.archived[client]?.[other]).toBeDefined();
  }
  expect(registry.active).toBeUndefined();
  expect(registry.projects.demo.clients).toEqual([]);
  const after = contents();
  const mtimes = AGENT_NAMES.map(c => fs.statSync(configPath(c)).mtimeMs);
  expect(await install()).toBe(0);
  expect(contents()).toEqual(after);
  expect(AGENT_NAMES.map(c => fs.statSync(configPath(c)).mtimeMs)).toEqual(mtimes);
  const runtime = await activate({ target: { projectName: 'demo', serverName: custom,
    url: 'http://localhost:9000/mcp', apiKey: 'sldx_old' }, source: 'runtime', targetMode: 'if-present',
    requireTargetSomewhere: true, homeDir: home });
  expect(runtime.notRegistered).toBe(true);
  expect(contents()).toEqual(after);
});

it('previews removals without changing configs, archives or the registry', async () => {
  const before = contents();
  const registry = fs.readFileSync(registryPath(home), 'utf8');
  const output: string[] = [];
  expect(await install({ dryRun: true }, activate, output)).toBe(0);
  expect(output.join('\n')).toContain(`remove legacy ${legacy}`);
  expect(contents()).toEqual(before);
  expect(fs.readFileSync(registryPath(home), 'utf8')).toBe(registry);
  for (const client of AGENT_NAMES) expect(fs.readdirSync(path.dirname(configPath(client))).some(f => f.includes('.solidx-bak-'))).toBe(false);
});

it('cleans only the explicitly selected harness and retains the remaining legacy client metadata', async () => {
  const before = contents();
  expect(await install({ clients: 'codex' })).toBe(0);
  const after = contents();
  expect(parseCodexServers(after.codex).map(s => s.name)).not.toContain(legacy);
  for (const client of AGENT_NAMES.filter(c => c !== 'codex')) expect(after[client]).toBe(before[client]);
  const registry = loadRegistry(home);
  expect(registry.projects.demo.clients).toEqual(AGENT_NAMES.filter(c => c !== 'codex'));
  expect(registry.archived.cursor?.[legacy]).toBeDefined();
});

it('preserves existing AgentHub connections that already use a legacy-shaped name', async () => {
  for (const client of AGENT_NAMES) {
    if (client === 'codex') {
      fs.writeFileSync(configPath(client), `[mcp_servers.${legacy}]\nurl = "http://localhost:9001/mcp/agents/reviewer"\n`);
    } else {
      fs.writeJsonSync(configPath(client), { mcpServers: { [legacy]: jsonEntry(client, 'http://localhost:9001/mcp/agents/reviewer') } });
    }
  }
  expect(await install()).toBe(0);
  for (const client of AGENT_NAMES) {
    const text = fs.readFileSync(configPath(client), 'utf8');
    expect(text).toContain('mcp/agents/reviewer');
    expect(client === 'codex' ? parseCodexServers(text).map(s => s.name) : Object.keys(JSON.parse(text).mcpServers)).toContain(legacy);
  }
});

it('updates in place when the new entry explicitly reuses the legacy server name', async () => {
  expect(await install({ name: legacy })).toBe(0);
  for (const client of AGENT_NAMES) {
    const text = fs.readFileSync(configPath(client), 'utf8');
    const names = client === 'codex' ? parseCodexServers(text).map(s => s.name) : Object.keys(JSON.parse(text).mcpServers);
    expect(names.filter(n => n === legacy)).toHaveLength(1);
    expect(text).toContain(agent.mcpUrl);
    expect(names).not.toContain(target);
    expect(names).not.toContain(custom);
  }
  const after = contents();
  const runtime = await activate({ target: { projectName: 'demo', serverName: legacy,
    url: 'http://localhost:9000/mcp', apiKey: 'sldx_old' }, source: 'runtime', targetMode: 'if-present',
    requireTargetSomewhere: true, homeDir: home });
  expect(runtime.notRegistered).toBe(true);
  expect(contents()).toEqual(after);
});

it('rolls back config removals and retains legacy archives when a later client write fails', async () => {
  const before = contents();
  const registry = fs.readFileSync(registryPath(home), 'utf8');
  const failing: typeof activateMcpRegistration = (request, options) => activateMcpRegistration({
    ...request, detect: () => true, platform: 'darwin',
  }, { ...options, writeFile: (file, text) => {
    if (file === configPath('codex')) throw new Error('simulated write failure');
    atomicWriteFile(file, text);
  } });
  expect(await install({}, failing)).toBe(1);
  expect(contents()).toEqual(before);
  // Archive copies are saved before any client is written; nothing else may change.
  const undated = (data: any) => JSON.parse(JSON.stringify(data, (key, value) => key === 'archivedAt' ? undefined : value));
  expect(undated(loadRegistry(home))).toEqual(undated(JSON.parse(registry)));
});


it('preserves a custom legacy name also registered to another consuming project', async () => {
  const registry = loadRegistry(home);
  registry.projects.other = { serverName: custom, url: 'https://legacy.example/custom', clients: [...AGENT_NAMES], updatedAt: 'before' };
  saveRegistry(home, registry);
  expect(await install()).toBe(0);
  for (const client of AGENT_NAMES) {
    const text = fs.readFileSync(configPath(client), 'utf8');
    const names = client === 'codex' ? parseCodexServers(text).map(s => s.name) : Object.keys(JSON.parse(text).mcpServers);
    expect(names).toContain(custom);
    expect(names).not.toContain(legacy);
  }
});


it.each([undefined, 'solidx-demo-ozzy-agent'])('does not migrate legacy entries or metadata when installing another agent (entry override: %s)', async name => {
  const before = contents();
  const beforeRegistry = loadRegistry(home);
  const otherAgent = { ...agent, id: 8, name: 'reviewer', title: 'Ozzy',
    mcpUrl: 'http://localhost:9001/mcp/agents/reviewer', mcpIdUrl: 'http://localhost:9001/mcp/agents/8' };
  expect(await executeAgentCommand('install', { agentId: '8', ...(name ? { name } : {}) }, {
    settings, homeDir: home, activate, client: { get: async () => otherAgent as any }, log: () => undefined,
  })).toBe(0);
  for (const client of AGENT_NAMES) {
    const after = fs.readFileSync(configPath(client), 'utf8');
    if (client === 'codex') {
      const tables = (text: string, name: string) => {
        const lines = text.split('\n');
        return parseCodexServers(text).find(s => s.name === name)!.segments
          .map(segment => lines.slice(segment.start, segment.end).join('\n'));
      };
      expect(tables(after, legacy)).toEqual(tables(before.codex, legacy));
      expect(tables(after, custom)).toEqual(tables(before.codex, custom));
      expect(parseCodexServers(after).map(s => s.name)).toContain(legacy);
      expect(parseCodexServers(after).map(s => s.name)).toContain(custom);
      expect(after).toContain('OLD_SETTING = "remove-me"');
    } else {
      const oldServers = JSON.parse(before[client]).mcpServers;
      const newServers = JSON.parse(after).mcpServers;
      expect(newServers[legacy]).toEqual(oldServers[legacy]);
      expect(newServers[custom]).toEqual(oldServers[custom]);
    }
    expect(after).toContain(otherAgent.mcpUrl);
  }
  const afterRegistry = loadRegistry(home);
  expect(afterRegistry.projects).toEqual(beforeRegistry.projects);
  for (const client of AGENT_NAMES) for (const name of [legacy, custom]) {
    expect(afterRegistry.archived[client]?.[name]).toEqual(beforeRegistry.archived[client]?.[name]);
  }
  expect(afterRegistry.active).toEqual(beforeRegistry.active);
});

it('migrates legacy entries when Ozzy is selected by ID rather than name', async () => {
  expect(await install({ agentId: '7' })).toBe(0);
  for (const client of AGENT_NAMES) {
    const text = fs.readFileSync(configPath(client), 'utf8');
    const names = client === 'codex' ? parseCodexServers(text).map(s => s.name) : Object.keys(JSON.parse(text).mcpServers);
    expect(names).not.toContain(legacy);
    expect(names).not.toContain(custom);
    expect(text).toContain(agent.mcpUrl);
  }
});
