import { Command } from 'commander';
import { legacyRuntimeMessage, registerLegacyRuntimeCommands } from './legacy-runtime.command';

describe('legacy runtime guidance', () => {
  it('suggests current commands without starting services', () => {
    expect(legacyRuntimeMessage('agent', ['start'])).toContain('solidctl start:dev --agenthub --mcp');
    expect(legacyRuntimeMessage('agent', ['run', 'task'])).toContain('no direct CLI equivalent');
    expect(legacyRuntimeMessage('mcp', ['start', '--local'])).toContain('--mcp-local');
    expect(legacyRuntimeMessage('mcp', ['install'])).toContain('automatically');
  });

  it('accepts legacy options and subcommands', () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => undefined);
    try {
      for (const args of [['agent', 'start', '--local'], ['mcp', 'install', '--dry-run']]) {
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
