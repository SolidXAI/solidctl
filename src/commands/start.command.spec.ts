import { Command } from 'commander';
import { registerStartCommand, resolveStartServices, validateStartSelectors } from './start.command';
import { RELEASE_VALIDATION_START_DEV_ARGS } from './release.command';

describe('resolveStartServices', () => {
  const startDev = { supportsMcp: true, supportsAgentHub: true };
  const start = { supportsMcp: true };

  it('defaults start:dev to api, ui, mcp, and agenthub', () => {
    expect(resolveStartServices({}, startDev)).toEqual(['api', 'ui', 'mcp', 'agenthub']);
  });

  it('does not include agenthub in the production start command', () => {
    expect(resolveStartServices({}, start)).toEqual(['api', 'ui', 'mcp']);
  });

  it('treats explicit selectors as exclusive', () => {
    expect(resolveStartServices({ api: true, ui: true }, startDev)).toEqual(['api', 'ui']);
    expect(resolveStartServices({ agenthub: true }, startDev)).toEqual(['agenthub']);
    expect(resolveStartServices({ api: true, agenthub: true }, startDev)).toEqual([
      'api',
      'agenthub',
    ]);
    expect(resolveStartServices({ mcp: true }, startDev)).toEqual(['mcp']);
  });

  it('ignores agenthub and mcp selectors the command does not support', () => {
    expect(resolveStartServices({ agenthub: true, mcp: true }, {})).toEqual(['api', 'ui']);
  });
});

describe('release validation start:dev spawn', () => {
  it('starts only the API and UI so MCP and AgentHub are ignored', () => {
    expect(RELEASE_VALIDATION_START_DEV_ARGS).toEqual(['start:dev', '--api', '--ui']);
  });
});

describe('start:dev AgentHub flags', () => {
  it('namespaces AgentHub options on start:dev and omits them from start', () => {
    const program = new Command().exitOverride();
    registerStartCommand(program);
    const optionNames = (name: string) =>
      program.commands.find((command) => command.name() === name)?.options.map((option) => option.long) ?? [];

    expect(optionNames('start:dev')).toEqual(
      expect.arrayContaining([
        '--agenthub',
        '--agenthub-port',
        '--agenthub-host',
        '--agenthub-local',
        '--agenthub-log-level',
        '--agenthub-env',
      ]),
    );
    expect(optionNames('start')).not.toEqual(
      expect.arrayContaining(['--agenthub', '--agenthub-port']),
    );
  });
});

describe('start:dev local service selectors', () => {
  const features = { supportsMcp: true, supportsAgentHub: true };

  it('selects local services individually and in combinations', () => {
    expect(resolveStartServices({ agenthubLocal: true }, features)).toEqual(['agenthub']);
    expect(resolveStartServices({ mcpLocal: true }, features)).toEqual(['mcp']);
    expect(resolveStartServices({ ui: true, api: true, agenthubLocal: true, mcpLocal: true }, features))
      .toEqual(['api', 'ui', 'mcp', 'agenthub']);
    expect(resolveStartServices({ ui: true, api: true, agenthub: true, mcp: true }, features))
      .toEqual(['api', 'ui', 'mcp', 'agenthub']);
  });

  it('rejects conflicting selectors and invalid MCP settings', () => {
    expect(() => validateStartSelectors({ agenthub: true, agenthubLocal: true })).toThrow('--agenthub');
    expect(() => validateStartSelectors({ mcp: true, mcpLocal: true })).toThrow('--mcp');
    for (const mcpPort of ['0', '65536', '1.5', 'abc', '']) {
      expect(() => validateStartSelectors({ mcpPort })).toThrow('--mcp-port');
    }
    expect(() => validateStartSelectors({ mcpHost: '' })).toThrow('--mcp-host');
    expect(() => validateStartSelectors({ mcpLocal: true, mcpPort: '9100', mcpHost: '127.0.0.1' })).not.toThrow();
  });

  it('registers MCP configuration flags on start:dev', () => {
    const program = new Command();
    registerStartCommand(program);
    expect(program.commands.find(c => c.name() === 'start:dev')?.options.map(o => o.long))
      .toEqual(expect.arrayContaining(['--mcp', '--mcp-local', '--mcp-port', '--mcp-host']));
  });
});

describe('start:dev SearXNG help', () => {
  it('documents opt-in automatic startup', () => {
    const program = new Command();
    registerStartCommand(program);
    let help = '';
    const command = program.commands.find(command => command.name() === 'start:dev')!;
    command.configureOutput({ writeOut: (value) => { help += value; } });
    command.outputHelp();
    expect(help).toContain('AGENT_HUB_SEARXNG_AUTOSTART=1');
    expect(help).toContain('Docker');
    expect(help).toContain('disabled by default');
  });
});
