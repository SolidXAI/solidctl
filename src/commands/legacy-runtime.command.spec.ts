import { Command } from 'commander';
import { legacyRuntimeMessage, registerLegacyRuntimeCommands } from './legacy-runtime.command';

describe('legacy runtime guidance', () => {
  it('suggests current commands without starting services', () => {
    expect(legacyRuntimeMessage('agenthub', ['start', '--local'])).toContain('solidctl agent start --local');
    expect(legacyRuntimeMessage('agenthub', ['searxng', 'status'])).toContain('solidctl agent searxng');
    expect(legacyRuntimeMessage('agent', ['start'])).toContain('solidctl start:dev --agenthub --mcp');
    expect(legacyRuntimeMessage('agent', ['run', 'task'])).toContain('no direct CLI equivalent');
    expect(legacyRuntimeMessage('mcp', ['start', '--local'])).toContain('--mcp-local');
    expect(legacyRuntimeMessage('mcp', ['install'])).toContain('solidctl agent install');
  });

  it('accepts legacy options and subcommands', () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      for (const args of [['mcp', 'install', '--dry-run'], ['agenthub', 'start', '--local']]) {
        const program = new Command().exitOverride();
        registerLegacyRuntimeCommands(program);
        expect(() => program.parse(args, { from: 'user' })).not.toThrow();
      }
      expect(log).toHaveBeenCalledTimes(2);
    } finally {
      log.mockRestore();
    }
  });
});
