import { EventEmitter } from 'events';
import { spawn, spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  checkAgentHubUpdate,
  ensureAgentHubDatabaseDriver,
  ensureAgentHubInstalled,
  getAgentHubVersion,
} from './agenthub-helper';
import {
  assembleAgentHubEnv,
  parseAgentHubLogLevel,
  parseAgentHubPort,
  resolveAgentHubLaunchConfig,
  buildAgentHubEnv,
  runAgentHubManager,
} from './agenthub.command';

jest.mock('child_process', () => ({ spawn: jest.fn(), spawnSync: jest.fn() }));
jest.mock('./agenthub-helper', () => ({
  checkAgentHubUpdate: jest.fn(),
  ensureAgentHubDatabaseDriver: jest.fn(),
  ensureAgentHubInstalled: jest.fn(),
  getAgentHubVersion: jest.fn(),
}));

describe('AgentHub startup', () => {
  const originalEnv = process.env;
  let project: string;
  let child: EventEmitter & { pid: number };
  beforeEach(() => {
    jest.resetAllMocks();
    process.exitCode = 0;
    process.env = { ...originalEnv };
    for (const key of Object.keys(process.env)) {
      if (/^(DATABASE_URL|BASE_URL|SOLIDX_API_BASE_URL|APP_ENCRYPTION_KEY|DEFAULT_DATABASE_|AGENT_HUB_)/.test(key)) {
        delete process.env[key];
      }
    }
    project = fs.mkdtempSync(path.join(os.tmpdir(), 'solidctl-agenthub-'));
    fs.mkdirSync(path.join(project, 'solid-api'));
    child = Object.assign(new EventEmitter(), { pid: 12345 });
    jest.mocked(spawn).mockReturnValue(child as any);
    jest.mocked(ensureAgentHubInstalled).mockReturnValue('/local/.venv/bin/agenthub-runtime');
    jest.mocked(getAgentHubVersion).mockReturnValue('0.1.0');
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'error').mockImplementation(() => {});
    jest.spyOn(process, 'kill').mockReturnValue(true);
  });
  afterEach(() => {
    process.exitCode = 0;
    process.env = originalEnv;
    fs.rmSync(project, { recursive: true, force: true });
    jest.restoreAllMocks();
  });

  it('bridges project DB/API settings and preserves AgentHub settings', () => {
    fs.writeFileSync(path.join(project, 'solid-api', '.env'), [
      'DEFAULT_DATABASE_HOST=localhost', 'DEFAULT_DATABASE_PORT=5432',
      'DEFAULT_DATABASE_USER=user', 'DEFAULT_DATABASE_PASSWORD=p@ss', 'DEFAULT_DATABASE_NAME=app',
      'BASE_URL=http://localhost:3000', 'APP_ENCRYPTION_KEY=test-key',
    ].join('\n'));
    fs.writeFileSync(path.join(project, '.env'), 'AGENT_HUB_MANAGER_INTERNAL_TOKEN=test-token\nAGENT_HUB_PORT_RANGE=9200-9299\n');
    const env = buildAgentHubEnv(project);
    expect(env).toMatchObject({
      DATABASE_URL: 'postgresql://user:p%40ss@localhost:5432/app',
      SOLIDX_API_BASE_URL: 'http://localhost:3000', APP_ENCRYPTION_KEY: 'test-key',
      AGENT_HUB_MANAGER_INTERNAL_TOKEN: 'test-token', AGENT_HUB_PORT_RANGE: '9200-9299',
      AGENT_HUB_MANAGER_BIND_HOST: '127.0.0.1',
    });
  });

  it('keeps OS settings above root .env above solid-api/.env, with CLI host overriding', () => {
    process.env.DATABASE_URL = 'postgresql://os:pw@localhost/app';
    process.env.AGENT_HUB_MANAGER_BIND_HOST = '127.0.0.2';
    fs.writeFileSync(path.join(project, '.env'), 'DATABASE_URL=postgresql://root:pw@localhost/app\nSOLIDX_API_BASE_URL=http://root:3000\n');
    fs.writeFileSync(path.join(project, 'solid-api', '.env'), 'SOLIDX_API_BASE_URL=http://api:3000\n');
    const env = buildAgentHubEnv(project, '0.0.0.0');
    expect(env.DATABASE_URL).toBe(process.env.DATABASE_URL);
    expect(env.SOLIDX_API_BASE_URL).toBe('http://root:3000');
    expect(env.AGENT_HUB_MANAGER_BIND_HOST).toBe('0.0.0.0');
  });

  it('reports missing runtime configuration before installation', () => {
    expect(() => buildAgentHubEnv(project)).toThrow('DATABASE_URL, SOLIDX_API_BASE_URL');
    expect(ensureAgentHubInstalled).not.toHaveBeenCalled();
  });

  it('validates port and log-level flags', () => {
    expect(parseAgentHubPort('9001')).toBe('9001');
    expect(() => parseAgentHubPort('0', '--agenthub-port')).toThrow('--agenthub-port');
    expect(parseAgentHubLogLevel('debug')).toBe('DEBUG');
    expect(() => parseAgentHubLogLevel('noisy', '--agenthub-log-level')).toThrow(
      '--agenthub-log-level',
    );
  });

  it('assembles env then refuses to install when required settings are missing', async () => {
    await expect(
      resolveAgentHubLaunchConfig(project, { port: '9001' }),
    ).rejects.toThrow('DATABASE_URL, SOLIDX_API_BASE_URL');
    expect(checkAgentHubUpdate).not.toHaveBeenCalled();
    expect(ensureAgentHubInstalled).not.toHaveBeenCalled();
  });

  it('applies CLI env and log-level after bridging project settings', () => {
    process.env.DATABASE_URL = 'postgresql://user:pw@localhost/app';
    process.env.BASE_URL = 'http://localhost:3000';
    const env = assembleAgentHubEnv(project, {
      host: '0.0.0.0',
      env: ['AGENT_HUB_WORKERS=2'],
      logLevel: 'DEBUG',
    });
    expect(env).toMatchObject({
      AGENT_HUB_MANAGER_BIND_HOST: '0.0.0.0',
      AGENT_HUB_WORKERS: '2',
      AGENT_HUB_LOG_LEVEL: 'DEBUG',
      SOLIDX_API_BASE_URL: 'http://localhost:3000',
    });
  });

  it('accepts required configuration supplied entirely through --env before validating', async () => {
    const launch = await resolveAgentHubLaunchConfig(project, { port: '9002', env: [
      'DATABASE_URL=postgresql://user:pw@localhost/app', 'BASE_URL=http://localhost:3000',
      'AGENT_HUB_MANAGER_PORT=9999',
    ] });
    expect(launch.env.SOLIDX_API_BASE_URL).toBe('http://localhost:3000');
    expect(launch.env.AGENT_HUB_MANAGER_PORT).toBe('9002');
    expect(launch.env.AGENT_HUB_MCP_PUBLIC_URL).toBe('http://127.0.0.1:9002');
    expect(process.env.DATABASE_URL).toBeUndefined();
  });

  it('derives DB connection URLs from CLI env without changing process.env', () => {
    const env = assembleAgentHubEnv(project, { env: [
      'DEFAULT_DATABASE_HOST=db', 'DEFAULT_DATABASE_PORT=5432', 'DEFAULT_DATABASE_USER=user',
      'DEFAULT_DATABASE_PASSWORD=p@ss', 'DEFAULT_DATABASE_NAME=app', 'BASE_URL=http://api:3000',
    ] });
    expect(env.DATABASE_URL).toBe('postgresql://user:p%40ss@db:5432/app');
    expect(process.env.DEFAULT_DATABASE_HOST).toBeUndefined();
  });

  it('keeps explicit public MCP URLs and resolves wildcard listeners to loopback for defaults', async () => {
    const options = { port: '9003', host: '0.0.0.0', env: [
      'DATABASE_URL=postgresql://user:pw@localhost/app', 'BASE_URL=http://localhost:3000',
    ] };
    expect((await resolveAgentHubLaunchConfig(project, options)).env.AGENT_HUB_MCP_PUBLIC_URL).toBe('http://127.0.0.1:9003');
    const launch = await resolveAgentHubLaunchConfig(project, { ...options,
      env: [...options.env, 'AGENT_HUB_MCP_PUBLIC_URL=https://agents.example.com'] });
    expect(launch.env.AGENT_HUB_MCP_PUBLIC_URL).toBe('https://agents.example.com');
    expect(launch.env.AGENT_HUB_MANAGER_BIND_HOST).toBe('0.0.0.0');
  });

  it('installs the SQL Server driver extra after the runtime is available', async () => {
    process.env.DATABASE_URL = 'mssql+pyodbc://user:pw@localhost/app';
    process.env.BASE_URL = 'http://localhost:3000';
    await resolveAgentHubLaunchConfig(project, { port: '9001', local: true });
    expect(ensureAgentHubDatabaseDriver).toHaveBeenCalledWith(
      '/local/.venv/bin/agenthub-runtime',
      process.env.DATABASE_URL,
    );
  });


  it('preserves manager failures and removes signal handlers', async () => {
    const before = process.listenerCount('SIGTERM');
    const pending = runAgentHubManager('/runtime', project, {}, '9000');
    child.emit('close', 7);
    await expect(pending).resolves.toBe(7);
    expect(process.listenerCount('SIGTERM')).toBe(before);
  });

  it('reports spawn failures and removes signal handlers', async () => {
    const before = process.listenerCount('SIGINT');
    const pending = runAgentHubManager('/missing', project, {}, '9000');
    child.emit('error', new Error('ENOENT'));
    await expect(pending).rejects.toThrow('Failed to start AgentHub manager: ENOENT');
    expect(process.listenerCount('SIGINT')).toBe(before);
  });

  if (process.platform !== 'win32') {
    it('forwards Ctrl+C to the whole process group and clears shutdown timers', async () => {
      jest.useFakeTimers();
      const pending = runAgentHubManager('/runtime', project, {}, '9000');
      const interrupt = process.listeners('SIGINT').at(-1)!;
      interrupt.call(process);
      expect(process.kill).toHaveBeenCalledWith(-child.pid, 'SIGINT');
      jest.advanceTimersByTime(5_000);
      expect(process.kill).toHaveBeenCalledWith(-child.pid, 'SIGKILL');
      child.emit('close', null);
      await expect(pending).resolves.toBe(0);
      expect(jest.getTimerCount()).toBe(0);
      jest.useRealTimers();
    });
  }
});

