import { Command } from 'commander';

/** Guide old invocations to their replacements without launching legacy runtimes. */
export function legacyRuntimeMessage(kind: 'agent' | 'mcp' | 'agenthub', args: string[]): string {
  const subcommand = args.find((arg) => !arg.startsWith('-'));
  let replacement: string;
  if (kind === 'agenthub') {
    replacement = 'solidctl agent start';
  } else if (kind === 'agent') {
    replacement = subcommand === 'start'
      ? 'solidctl start:dev --agent'
      : subcommand === 'run'
        ? 'solidctl start:dev --agent'
        : 'solidctl start:dev --agent';
  } else {
    replacement = 'solidctl agent start';
  }

  const lines = [
    `solidctl ${kind} is a legacy command and no longer starts or manages services.`,
    `Use ${replacement} instead.`,
  ];
  if (kind === 'agent' && subcommand === 'start') {
    lines.push('AgentHub provides the current runtime. Add --agent-local to use its local checkout.');
  }
  if (kind === 'agent' && subcommand === 'run') {
    lines.push('Submit the task through AgentHub after starting it. There is no direct CLI equivalent for agent run.');
  }
  if (kind === 'agenthub' && subcommand === 'start') {
    if (args.includes('--local')) lines[1] = 'Use solidctl agent start --local instead.';
    lines.push('The manager options --port, --host, --log-level, --env and --plain are supported by solidctl agent start.');
  }
  if (kind === 'agenthub' && subcommand === 'searxng') {
    lines[1] = 'Use solidctl agent searxng <command> instead.';
    lines.push('Supported commands: up, down, status and logs; --local and repeatable --env are retained.');
  }
  if (kind === 'mcp' && args.includes('--local')) {
    lines[1] = 'Use solidctl start:dev --agent-local instead.';
  }
  if (kind === 'mcp' && subcommand === 'install') {
    lines[1] = 'Use solidctl agent install instead (defaults to ozzy).';
    lines.push('Start AgentHub with solidctl agent start before installing its agent in MCP clients.');
  }
  if (args.some((arg) => arg.startsWith('-') && arg !== '--help' && arg !== '-h')) {
    lines.push(kind === 'agenthub' ? 'Legacy options are not forwarded. See solidctl agent start --help or solidctl agent searxng --help.' : 'Legacy options are not forwarded. See solidctl start:dev --help for supported options.');
  }
  return lines.join('\n');
}

export function registerLegacyRuntimeCommands(program: Command): void {
  for (const kind of ['mcp', 'agenthub'] as const) {
    // Hidden from `solidctl --help`; still callable so old scripts get guidance.
    const command = program.command(kind, { hidden: true })
      .description('Legacy command — see start:dev')
      .helpOption(false)
      .allowUnknownOption(true)
      .allowExcessArguments(true)
      .argument('[args...]');
    command.action((args: string[]) => {
      console.log(legacyRuntimeMessage(kind, [...args, ...command.args.slice(args.length)]));
    });
  }
}
