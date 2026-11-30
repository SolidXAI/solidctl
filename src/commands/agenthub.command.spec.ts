import { EventEmitter } from 'events';
import { spawn, spawnSync } from 'child_process';
import { Command } from 'commander';
import fs from 'fs';
import os from 'os';
import path from 'path';
import * as helper from '../helper';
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
  registerAgentHubCommand,
  runAgentHubManager,
} from './agenthub.command';
import { registerStartCommand } from './start.command';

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

  it('installs the SQL Server driver extra after the runtime is available', async () => {
    process.env.DATABASE_URL = 'mssql+pyodbc://user:pw@localhost/app';
    process.env.BASE_URL = 'http://localhost:3000';
    await resolveAgentHubLaunchConfig(project, { port: '9001', local: true });
    expect(ensureAgentHubDatabaseDriver).toHaveBeenCalledWith(
      '/local/.venv/bin/agenthub-runtime',
      process.env.DATABASE_URL,
    );
  });

  it.each([
    { portArgs: [], port: '9001' },
    { portArgs: ['--port', '9010'], port: '9010' },
  ])('dispatches agenthub start on port $port without starting the API/UI/MCP supervisor', async ({ portArgs, port }) => {
    process.env.DATABASE_URL = 'postgresql://user:pw@localhost/app';
    process.env.BASE_URL = 'http://localhost:3000';
    jest.spyOn(helper, 'validateProjectRoot').mockImplementation(() => {});
    const validateScript = jest.spyOn(helper, 'validateProjectScript').mockImplementation(() => {});
    const program = new Command().enablePositionalOptions().exitOverride();
    registerStartCommand(program);
    registerAgentHubCommand(program);
    const pending = program.parseAsync(['agenthub', 'start', '--local', ...portArgs], { from: 'user' });
    await new Promise(setImmediate);
    expect(checkAgentHubUpdate).toHaveBeenCalledWith({ isLocal: true });
    expect(ensureAgentHubInstalled).toHaveBeenCalledWith(expect.objectContaining({ local: true }));
    expect(spawn).toHaveBeenCalledWith('/local/.venv/bin/agenthub-runtime', ['manager', '--port', port],
      expect.objectContaining({ env: expect.objectContaining({ SOLIDX_API_BASE_URL: 'http://localhost:3000' }) }));
    expect(validateScript).not.toHaveBeenCalled();
    child.emit('close', 0);
    await pending;
    expect(process.exitCode).toBe(0);
  });

  it('rejects invalid ports before installing or spawning', async () => {
    const program = new Command().exitOverride();
    registerAgentHubCommand(program);
    await program.parseAsync(['agenthub', 'start', '--port', '0'], { from: 'user' });
    expect(ensureAgentHubInstalled).not.toHaveBeenCalled();
    expect(spawn).not.toHaveBeenCalled();
    expect(process.exitCode).toBe(1);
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

describe('AgentHub SearXNG commands', () => {
  const originalEnv = process.env;
  const originalCwd = process.cwd();
  let project: string;
  const runtime = '/local/.venv/bin/agenthub-runtime';
  const run = async (args: string[]) => {
    const program = new Command().enablePositionalOptions().exitOverride();
    registerAgentHubCommand(program);
    await program.parseAsync(['agenthub', 'searxng', ...args], { from: 'user' });
  };
  beforeEach(() => {
    jest.resetAllMocks();
    process.exitCode = 0;
    process.env = { ...originalEnv };
    for (const key of Object.keys(process.env)) {
      if (/^(DATABASE_URL|BASE_URL|SOLIDX_API_BASE_URL|DEFAULT_DATABASE_|AGENT_HUB_)/.test(key)) delete process.env[key];
    }
    project = fs.mkdtempSync(path.join(os.tmpdir(), 'solidctl-searxng-'));
    process.chdir(project);
    jest.mocked(ensureAgentHubInstalled).mockReturnValue(runtime);
    jest.mocked(getAgentHubVersion).mockReturnValue('0.1.0');
    jest.mocked(spawnSync).mockReturnValue({ status: 0 } as any);
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });
  afterEach(() => {
    process.chdir(originalCwd);
    process.exitCode = 0;
    process.env = originalEnv;
    fs.rmSync(project, { recursive: true, force: true });
    jest.restoreAllMocks();
  });

  it.each([
    { args: ['up'], forwarded: ['up', '--wait', '60'] },
    { args: ['up', '--wait', '0'], forwarded: ['up', '--wait', '0'] },
    { args: ['down'], forwarded: ['down'] },
    { args: ['status'], forwarded: ['status'] },
    { args: ['logs', '--tail', '20'], forwarded: ['logs', '--tail', '20'] },
  ])('delegates $args to agenthub-runtime searxng without a project root or DB settings', async ({ args, forwarded }) => {
    await run([...args, '--local']);
    expect(ensureAgentHubInstalled).toHaveBeenCalledWith(expect.objectContaining({ local: true }));
    expect(checkAgentHubUpdate).not.toHaveBeenCalled();
    expect(spawnSync).toHaveBeenLastCalledWith(runtime, ['searxng', ...forwarded], expect.objectContaining({ stdio: 'inherit' }));
    expect(process.exitCode).toBe(0);
  });

  it('passes project .env settings and --env overrides to the runtime', async () => {
    fs.mkdirSync(path.join(project, 'solid-api'));
    fs.writeFileSync(path.join(project, '.env'), 'AGENT_HUB_SEARXNG_PORT=8899\n');
    fs.writeFileSync(path.join(project, 'solid-api', '.env'), 'AGENT_HUB_SEARXNG_PORT=7777\nAGENT_HUB_SEARXNG_DIR=/tmp/sx\n');
    await run(['up', '--env', 'AGENT_HUB_SEARXNG_IMAGE=searxng/searxng:test']);
    expect(spawnSync).toHaveBeenLastCalledWith(runtime, ['searxng', 'up', '--wait', '60'], expect.objectContaining({
      env: expect.objectContaining({
        AGENT_HUB_SEARXNG_PORT: '8899', AGENT_HUB_SEARXNG_DIR: '/tmp/sx', AGENT_HUB_SEARXNG_IMAGE: 'searxng/searxng:test',
      }),
    }));
  });

  it('propagates the runtime exit code', async () => {
    jest.mocked(spawnSync).mockReturnValueOnce({ status: 0 } as any).mockReturnValueOnce({ status: 1 } as any);
    await run(['status']);
    expect(process.exitCode).toBe(1);
  });

  it('explains when the installed runtime has no searxng commands', async () => {
    jest.mocked(spawnSync).mockReturnValueOnce({ status: 2 } as any);
    await run(['up']);
    expect(spawnSync).toHaveBeenCalledTimes(1);
    expect(console.error).toHaveBeenCalledWith(expect.stringContaining('v0.1.0 does not include the searxng commands'));
    expect(process.exitCode).toBe(1);
  });

  it('rejects invalid numeric options before installing', async () => {
    await run(['logs', '--tail', 'abc']);
    expect(ensureAgentHubInstalled).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith('--tail must be a non-negative integer.');
    expect(process.exitCode).toBe(1);
  });
});
