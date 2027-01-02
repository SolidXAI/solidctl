import { Command } from 'commander';
import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  registerStartCommand,
  resolveStartServices,
  START_SERVICE_SCRIPTS,
  uiScriptArgs,
  validateProductionBuilds,
  validateStartSelectors,
} from './start.command';
import { RELEASE_VALIDATION_START_DEV_ARGS } from './release.command';
import { registerAgentStartCommand } from './agent/agent-start.command';

describe('resolveStartServices', () => {
  const startDev = { supportsAgentHub: true };

  it('defaults start:dev to api, ui and agenthub', () => {
    expect(resolveStartServices({}, startDev)).toEqual(['api', 'ui', 'agenthub']);
  });

  it('treats explicit selectors as exclusive', () => {
    expect(resolveStartServices({ api: true, ui: true }, startDev)).toEqual(['api', 'ui']);
    expect(resolveStartServices({ agent: true }, startDev)).toEqual(['agenthub']);
    expect(resolveStartServices({ api: true, agent: true }, startDev)).toEqual([
      'api',
      'agenthub',
    ]);
    expect(resolveStartServices({ mcp: true }, startDev)).toEqual(['api', 'ui', 'agenthub']);
  });

  it('ignores agenthub and mcp selectors the command does not support', () => {
    expect(resolveStartServices({ agent: true, mcp: true }, {})).toEqual(['api', 'ui']);
  });
});

describe('release validation start:dev spawn', () => {
  it('starts only the API and UI so MCP and AgentHub are ignored', () => {
    expect(RELEASE_VALIDATION_START_DEV_ARGS).toEqual(['start:dev', '--api', '--ui']);
  });
});

describe.each(['start:dev', 'start'])('%s AgentHub flags', (commandName) => {
  it('matches the manager settings available under agent start', () => {
    const program = new Command();
    registerStartCommand(program);
    registerAgentStartCommand(program.command('agent'));
    const dev = program.commands.find(command => command.name() === commandName)!;
    const start = program.commands.find(command => command.name() === 'agent')!.commands[0];
    const devOptions = dev.options.map(option => option.long);
    const startOptions = start.options.map(option => option.long);
    for (const [devFlag, startFlag] of [
      ['--agent-port', '--port'], ['--agent-host', '--host'], ['--agent-local', '--local'],
      ['--agent-log-level', '--log-level'], ['--agent-env', '--env'],
    ]) {
      expect(devOptions).toContain(devFlag);
      expect(startOptions).toContain(startFlag);
    }
    expect(devOptions).toContain('--plain');
    expect(startOptions).toContain('--plain');
    expect(devOptions.some(option => option?.startsWith('--agenthub'))).toBe(false);
  });

  it('namespaces AgentHub options', () => {
    const program = new Command().exitOverride();
    registerStartCommand(program);
    const optionNames = (name: string) =>
      program.commands.find((command) => command.name() === name)?.options.map((option) => option.long) ?? [];

    expect(optionNames(commandName)).toEqual(
      expect.arrayContaining([
        '--agent',
        '--agent-port',
        '--agent-host',
        '--agent-local',
        '--agent-log-level',
        '--agent-env',
      ]),
    );
  });
});

describe.each(['start:dev', 'start'])('%s service selectors', (commandName) => {
  const features = { supportsAgentHub: true };

  it('selects local AgentHub individually and in combinations', () => {
    expect(resolveStartServices({ agentLocal: true }, features)).toEqual(['agenthub']);
    expect(resolveStartServices({ ui: true, api: true, agentLocal: true }, features))
      .toEqual(['api', 'ui', 'agenthub']);
  });

  it('rejects conflicting AgentHub selectors', () => {
    expect(() => validateStartSelectors({ agent: true, agentLocal: true })).toThrow('--agent');
  });

  it('does not register legacy MCP options', () => {
    const program = new Command();
    registerStartCommand(program);
    const options = program.commands.find(c => c.name() === commandName)!.options.map(o => o.long);
    for (const flag of ['--mcp', '--mcp-local', '--mcp-port', '--mcp-host']) {
      expect(options).not.toContain(flag);
    }
    expect(options).toContain('--agent');
  });
});

describe.each(['start:dev', 'start'])('%s SearXNG help', (commandName) => {
  it('documents opt-in automatic startup', () => {
    const program = new Command();
    registerStartCommand(program);
    let help = '';
    const command = program.commands.find(command => command.name() === commandName)!;
    command.configureOutput({ writeOut: (value) => { help += value; } });
    command.outputHelp();
    expect(help).toContain(`solidctl ${commandName} --agent --agent-env AGENT_HUB_SEARXNG_AUTOSTART=1`);
    expect(help).toContain('Docker');
    expect(help).toContain('disabled by default');
  });
});

describe('start production mode', () => {
  let root: string;
  const touch = (file: string) => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), '');
  };

  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'solidctl-start-')); });
  afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

  it('runs the built API and UI', () => {
    expect(START_SERVICE_SCRIPTS).toEqual({ api: 'start:prod', ui: 'preview' });
  });

  it('keeps the UI on the configured port in production only', () => {
    expect(uiScriptArgs(true, '3001')).toEqual(['--', '--port', '3001', '--strictPort']);
    expect(uiScriptArgs(false, '3001')).toEqual([]);
  });

  it('names each missing build and how to create it', () => {
    expect(() => validateProductionBuilds(root, ['api', 'ui'])).toThrow(/solidctl build\n.*solidctl build --ui-only/);
    touch('solid-api/dist/main.js');
    expect(() => validateProductionBuilds(root, ['api', 'agenthub'])).not.toThrow();
    expect(() => validateProductionBuilds(root, ['api', 'ui'])).toThrow('solid-ui/dist/index.html');
    touch('solid-ui/dist/index.html');
    expect(() => validateProductionBuilds(root, ['api', 'ui'])).not.toThrow();
  });
});
