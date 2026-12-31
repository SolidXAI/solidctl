import fs from 'fs-extra';
import http from 'http';
import type { AddressInfo } from 'net';
import os from 'os';
import path from 'path';
import { activateMcpRegistration } from '../mcp/activation/activation';
import { parseCodexServers } from '../mcp/activation/codex-toml';
import { loadRegistry, saveRegistry } from '../mcp/activation/registry';
import { projectFingerprint } from '../mcp/mcp-lifecycle';
import { activateAgentsForRuntime } from './agent-activation';
import { AgentHubHttpError } from './agent-client';

let home: string;
let root: string;
let server: http.Server;
let port: string;
let health: Record<string, unknown>;
const logs: string[] = [];
const seams = { detect: () => true, platform: 'darwin' as const };
const url = (name: string) => `http://127.0.0.1:${port}/mcp/agents/${name}`;
const cursor = () => fs.readJsonSync(path.join(home, '.cursor', 'mcp.json')).mcpServers;
const codex = () => Object.fromEntries(parseCodexServers(fs.readFileSync(path.join(home, '.codex', 'config.toml'), 'utf8'))
  .map(s => [s.name, s.enabled !== false]));

const install = (projectName: string, agentName = 'ozzy', serverName = `solidx-${projectName}-${agentName}-agent`) =>
  activateMcpRegistration({ ...seams, homeDir: home, targetMode: 'install', source: 'install',
    target: { projectName, serverName, url: url(agentName), apiKey: `key-${projectName}`, kind: 'agent',
      agentId: 1, agentName, managerUrl: `http://127.0.0.1:${port}` } });
const start = (projectName: string, extra = {}) => activateAgentsForRuntime({
  projectRoot: root, bindHost: '127.0.0.1', port, homeDir: home, log: line => logs.push(line), isAlive: () => true,
  timeoutMs: 200, pollMs: 5, activation: seams,
  settings: { managerUrl: `http://127.0.0.1:${port}`, apiKey: `key-${projectName}`, projectName },
  connect: async name => ({ id: 1, name, title: name, mcpEnabled: true, mcpUrl: url(name), mcpIdUrl: url('1') }),
  ...extra,
});

beforeEach(async () => {
  logs.length = 0;
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'agent-activation-'));
  root = path.join(home, 'beta');
  fs.mkdirSync(root);
  health = { status: 'ready', service: 'solidx-agenthub', project_fingerprint: projectFingerprint(root) };
  server = http.createServer((_req, res) => { res.setHeader('content-type', 'application/json'); res.end(JSON.stringify(health)); });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  port = String((server.address() as AddressInfo).port);
  fs.outputJsonSync(path.join(home, '.cursor', 'mcp.json'), { mcpServers: {
    unrelated: { url: 'http://localhost:4000/mcp' },
    'solidx-old-mcp': { url: 'http://localhost:9000/mcp', headers: { 'solidx-api-key': 'k' } },
  } });
});
afterEach(async () => {
  await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  fs.removeSync(home);
});

it('swaps between two projects that share one URL, restoring all agents of the started one', async () => {
  await install('beta');
  await install('beta', 'reviewer');
  await install('alpha');
  expect(Object.keys(cursor()).sort()).toEqual(['solidx-alpha-ozzy-agent', 'unrelated']);
  expect(await start('beta')).toBe('activated');
  expect(Object.keys(cursor()).sort()).toEqual(['solidx-beta-ozzy-agent', 'solidx-beta-reviewer-agent', 'unrelated']);
  expect(cursor()['solidx-beta-ozzy-agent'].headers['solidx-api-key']).toBe('key-beta');
  expect(codex()).toEqual({ 'solidx-alpha-ozzy-agent': false, 'solidx-beta-ozzy-agent': true, 'solidx-beta-reviewer-agent': true });
  expect(await start('alpha')).toBe('activated');
  expect(Object.keys(cursor()).sort()).toEqual(['solidx-alpha-ozzy-agent', 'unrelated']);
});

it('recognizes entries that an older solidctl recorded without a project', async () => {
  await install('beta');
  await install('alpha');
  const registry = loadRegistry(home);
  for (const agent of Object.values(registry.agents!)) delete agent.projectName;
  saveRegistry(home, registry);
  expect(await start('beta')).toBe('activated');
  expect(Object.keys(cursor()).sort()).toEqual(['solidx-beta-ozzy-agent', 'unrelated']);
});

it('switches others off without installing an agent the user never installed', async () => {
  await install('alpha');
  expect(await start('beta')).toBe('skipped');
  expect(Object.keys(cursor())).toEqual(['unrelated']);
  expect(Object.keys(loadRegistry(home).agents!)).toEqual(['solidx-alpha-ozzy-agent']);
  expect(logs.join('\n')).toContain('solidctl agent install');
});

it.each([
  ['another project owns the port', () => { health.project_fingerprint = 'someone-else'; }, {}, 'different SolidX project'],
  ['the key is rejected', () => undefined, { connect: async () => { throw new AgentHubHttpError(401, 'AgentHub rejected the API key.'); } }, 'rejected the API key'],
  ['the manager never gets ready', () => { health.status = 'starting'; }, {}, 'did not become ready'],
])('changes nothing when %s', async (_name, arrange, extra, message) => {
  await install('alpha');
  const before = cursor();
  arrange();
  expect(await start('beta', extra)).toBe('failed');
  expect(cursor()).toEqual(before);
  expect(logs.join('\n')).toContain(message);
});

it('waits for the SolidX API behind the manager and accepts a runtime without a fingerprint', async () => {
  await install('beta');
  await install('alpha');
  delete health.project_fingerprint;
  let calls = 0;
  const connect = async (name: string) => {
    if (++calls < 3) throw new AgentHubHttpError(503, 'not yet');
    return { id: 1, name, title: name, mcpEnabled: true, mcpUrl: url(name), mcpIdUrl: url('1') };
  };
  expect(await start('beta', { connect })).toBe('activated');
  expect(calls).toBe(3);
});
