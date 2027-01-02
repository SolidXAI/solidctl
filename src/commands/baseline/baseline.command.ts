import { execSync, spawnSync } from 'child_process';
import chalk from 'chalk';
import { Command, InvalidArgumentError } from 'commander';
import fs from 'fs-extra';
import path from 'path';
import { validateProjectRoot } from '../../helper';
import { checkInstall } from '../../utils/npm-preflight';
import { getCurrentVersion } from '../../version-check';
import { latestBaseline } from './mutations';
import { RECORD_FILE } from './record';
import {
  applyMutations,
  currentBaseline,
  evaluate,
  isPending,
  recordApplied,
  recordSkipped,
  select,
  type BaselineStatus,
} from './runner';
import type { MutationContext, ProjectFolder } from './types';

const LABELS: Record<BaselineStatus['state'], string> = {
  applied: chalk.green('applied'.padEnd(9)),
  ready: chalk.yellow('ready'.padEnd(9)),
  manual: chalk.red('blocked'.padEnd(9)),
  'not-applicable': chalk.dim('n/a'.padEnd(9)),
  skipped: chalk.dim('skipped'.padEnd(9)),
};

export function createContext(
  options: { dryRun?: boolean; nodeVersion?: string } = {},
): MutationContext {
  const root = process.cwd();
  return {
    root,
    apiDir: path.join(root, 'solid-api'),
    uiDir: path.join(root, 'solid-ui'),
    dryRun: Boolean(options.dryRun),
    nodeVersion: options.nodeVersion ?? process.version,
    log: (line) => console.log(line),
  };
}

function parseIds(value: string): number[] {
  const ids = value.split(',').map((part) => Number(part.trim()));
  if (ids.some((id) => !Number.isInteger(id) || id < 1))
    throw new InvalidArgumentError(
      'Use baseline numbers, for example 11 or 11,12.',
    );
  return ids;
}

function parseId(value: string): number {
  const ids = parseIds(value);
  if (ids.length !== 1)
    throw new InvalidArgumentError('Use one baseline number.');
  return ids[0];
}

function parseNodeVersion(value: string): string {
  if (!/^v?\d+\.\d+\.\d+$/.test(value))
    throw new InvalidArgumentError('Use a full version, for example 22.23.5.');
  return value;
}

/** Runs an action, turning an expected failure into a message and exit code 1. */
function guarded<Args extends unknown[]>(action: (...args: Args) => void) {
  return (...args: Args) => {
    validateProjectRoot();
    try {
      action(...args);
    } catch (error) {
      console.error(
        chalk.red(
          `\n${error instanceof Error ? error.message : String(error)}`,
        ),
      );
      process.exit(1);
    }
  };
}

function bullets(lines: string[], all: boolean, mark = '-') {
  const shown = all ? lines : lines.slice(0, 4);
  shown.forEach((line) => console.log(`               ${mark} ${line}`));
  if (shown.length < lines.length)
    console.log(
      chalk.dim(
        `               ... and ${lines.length - shown.length} more (--details)`,
      ),
    );
}

function printStatus(statuses: BaselineStatus[], details: boolean) {
  const pending = statuses.filter(isPending);
  const current = currentBaseline(statuses);
  console.log(
    pending.length
      ? `\nBaseline ${chalk.bold(current)} of ${latestBaseline} (${pending.length} to apply)\n`
      : `\nBaseline ${chalk.bold(latestBaseline)} of ${latestBaseline}: up to date\n`,
  );
  for (const status of statuses) {
    const { mutation, state, changes, manual, reason, undone } = status;
    console.log(
      `  ${LABELS[state]}${String(mutation.id).padStart(3)}  ${mutation.title}${reason ? chalk.dim(`  (${reason})`) : ''}`,
    );
    if (undone)
      console.log(
        chalk.yellow(
          `               recorded as applied in ${RECORD_FILE}, but the code no longer has it`,
        ),
      );
    if (!isPending(status)) continue;
    bullets(manual, true, chalk.red('fix first:'));
    if (details) console.log(chalk.dim(`               ${mutation.why}`));
    bullets(changes, details);
  }
  if (pending.length) {
    console.log('\nNext: solidctl baseline apply --dry-run');
  }
}

function requireCleanGit(root: string) {
  const git = spawnSync('git', ['status', '--porcelain', '--', '.'], {
    cwd: root,
    encoding: 'utf8',
  });
  if (git.status !== 0) {
    throw new Error(
      'This project is not in a git repository, so the changes could not be undone.\nCommit it to git first, or use --allow-dirty to go ahead without a way back.',
    );
  }
  if (git.stdout.trim()) {
    throw new Error(
      'There are uncommitted changes. Commit or stash them first, so you can review and undo what baseline does.\nUse --allow-dirty to go ahead anyway.',
    );
  }
}

function install(root: string, folders: ProjectFolder[]) {
  for (const folder of folders) {
    console.log(`\nChecking that ${folder} can be installed...`);
    const check = checkInstall(path.join(root, folder));
    if (!check.ok) {
      throw new Error(
        `${check.output}\n\nnpm cannot install ${folder} with the new versions. Nothing was deleted or installed, but the project files are changed.\n` +
          `Either fix the versions named above in ${folder}/package.json and run npm install in ${folders.join(' and ')}, or undo everything with git.`,
      );
    }
  }
  for (const folder of folders) {
    const dir = path.join(root, folder);
    console.log(`\nReinstalling ${folder} from scratch...`);
    fs.removeSync(path.join(dir, 'package-lock.json'));
    fs.removeSync(path.join(dir, 'node_modules'));
    try {
      execSync('npm install', { cwd: dir, stdio: 'inherit' });
    } catch {
      throw new Error(
        `npm install failed in ${folder}. The project files are changed; run npm install there again once the cause above is fixed.`,
      );
    }
  }
}

/** One line for other commands, or null when the project is up to date. Never throws. */
export function baselineHint(): string | null {
  try {
    const pending = evaluate(createContext(), { findBlockers: false }).filter(
      isPending,
    ).length;
    return pending
      ? `This project is ${pending} baseline${pending === 1 ? '' : 's'} behind. See: solidctl baseline status`
      : null;
  } catch {
    return null;
  }
}

export function registerBaselineCommand(program: Command) {
  const baseline = program
    .command('baseline')
    .description(
      'Bring an existing project up to the current SolidX boilerplate and dependencies',
    );

  baseline
    .command('status')
    .description(
      'Show which baselines this project has and which it still needs (changes nothing)',
    )
    .option('--details', 'List every change')
    .option('--json', 'Print the result as JSON')
    .option(
      '--node-version <version>',
      'Node version the project will run on, if not this one',
      parseNodeVersion,
    )
    .action(
      guarded(
        (options: {
          details?: boolean;
          json?: boolean;
          nodeVersion?: string;
        }) => {
          const statuses = evaluate(createContext(options));
          if (options.json) {
            const items = statuses.map(({ mutation, ...rest }) => ({
              id: mutation.id,
              title: mutation.title,
              ...rest,
            }));
            console.log(
              JSON.stringify(
                {
                  baseline: currentBaseline(statuses),
                  latest: latestBaseline,
                  items,
                },
                null,
                2,
              ),
            );
            return;
          }
          printStatus(statuses, Boolean(options.details));
        },
      ),
    );

  baseline
    .command('apply')
    .description(
      'Apply the baselines this project still needs, then reinstall (does not commit)',
    )
    .option('--dry-run', 'Show the exact changes without making them')
    .option('--target <number>', 'Stop at this baseline', parseId)
    .option(
      '--only <numbers>',
      'Apply only these baselines, for example 11,12',
      parseIds,
    )
    .option(
      '--no-install',
      'Change the files but do not reinstall dependencies',
    )
    .option('--allow-dirty', 'Run even with uncommitted changes')
    .option(
      '--node-version <version>',
      'Node version the project will run on, if not this one',
      parseNodeVersion,
    )
    .action(
      guarded(
        (options: {
          dryRun?: boolean;
          target?: number;
          only?: number[];
          install: boolean;
          allowDirty?: boolean;
          nodeVersion?: string;
        }) => {
          if (options.only && options.target !== undefined)
            throw new Error('Use either --target or --only, not both.');
          const ctx = createContext(options);
          const statuses = evaluate(ctx);
          const { selected, heldBack } = select(statuses, options);
          for (const { status, needs } of heldBack) {
            console.log(
              chalk.yellow(
                `Leaving out baseline ${status.mutation.id} (${status.mutation.title}): it needs baseline ${needs}, which is skipped or left out.`,
              ),
            );
          }
          if (!selected.length) {
            console.log('\nNothing to apply.');
            return;
          }

          const blocked = selected.filter(({ manual }) => manual.length);
          for (const { mutation, manual } of blocked) {
            console.log(
              chalk.red(
                `\nBaseline ${mutation.id} (${mutation.title}) is blocked:`,
              ),
            );
            manual.forEach((line) => console.log(`  - ${line}`));
          }
          if (blocked.length && !ctx.dryRun) {
            const before = selected.filter(
              ({ mutation }) => mutation.id < blocked[0].mutation.id,
            );
            throw new Error(
              'Nothing was changed. Fix the points above and run this again' +
                (before.length
                  ? `, or apply the earlier ones first: solidctl baseline apply --target ${before[before.length - 1].mutation.id}`
                  : '') +
                '.',
            );
          }
          if (!ctx.dryRun && !options.allowDirty) requireCleanGit(ctx.root);

          const folders = applyMutations(ctx, statuses, selected);
          if (ctx.dryRun) {
            console.log(
              `\nDry run: nothing was changed.${folders.length ? ` A real run also reinstalls ${folders.join(' and ')}.` : ''}`,
            );
            return;
          }

          const record = recordApplied(ctx, selected, getCurrentVersion());
          console.log(
            `\nRecorded in ${RECORD_FILE}: baseline ${record.baseline} of ${latestBaseline}.`,
          );
          if (options.install) install(ctx.root, folders);

          const retest = selected.flatMap(
            ({ mutation }) => mutation.retest ?? [],
          );
          if (retest.length)
            console.log(
              `\nTry these in the running app:\n${retest.map((line) => `  - ${line}`).join('\n')}`,
            );
          console.log('\nNext:');
          if (!options.install && folders.length)
            console.log(
              `  delete node_modules and package-lock.json in ${folders.join(' and ')}, then run npm install there`,
            );
          console.log(
            '  solidctl build\n  solidctl baseline verify\n  git diff, then commit',
          );
        },
      ),
    );

  baseline
    .command('verify')
    .description(
      'Check the installed project against the baselines it has (run after apply and build)',
    )
    .option(
      '--node-version <version>',
      'Node version the project will run on, if not this one',
      parseNodeVersion,
    )
    .action(
      guarded((options: { nodeVersion?: string }) => {
        const ctx = createContext(options);
        const statuses = evaluate(ctx, { findBlockers: false });
        const applied = statuses
          .filter(({ state }) => state === 'applied')
          .map(({ mutation }) => mutation);
        // A series' checks are cumulative, like its apply: only the newest one runs.
        const toVerify = applied.filter(
          ({ series, id }) =>
            !series ||
            !applied.some((other) => other.series === series && other.id > id),
        );
        const failures = [
          ...statuses
            .filter(({ undone }) => undone)
            .map(
              ({ mutation }) =>
                `baseline ${mutation.id} is recorded as applied, but the code no longer has it`,
            ),
          ...toVerify.flatMap((mutation) => mutation.verify?.(ctx) ?? []),
        ];
        const pending = statuses.filter(isPending).length;
        if (pending)
          console.log(
            chalk.yellow(
              `\n${pending} baseline(s) not applied yet, so not checked. See: solidctl baseline status`,
            ),
          );
        if (failures.length)
          throw new Error(
            `Verification failed:\n${failures.map((line) => `  - ${line}`).join('\n')}`,
          );
        console.log(
          chalk.green(
            `\nVerified baseline ${currentBaseline(statuses)} of ${latestBaseline}.`,
          ),
        );
      }),
    );

  baseline
    .command('skip')
    .description(
      'Record that this project does not take a baseline, or already did it by hand',
    )
    .argument(
      '<numbers>',
      'Baseline numbers, for example 11 or 11,12',
      parseIds,
    )
    .requiredOption('--reason <text>', 'Why, for the next person')
    .action(
      guarded((ids: number[], options: { reason: string }) => {
        if (!options.reason.trim())
          throw new Error('Give a reason, so the next person knows why.');
        const record = recordSkipped(
          createContext(),
          ids,
          options.reason.trim(),
        );
        console.log(
          `Recorded in ${RECORD_FILE}: baseline ${record.baseline} of ${latestBaseline}. Undo with: solidctl baseline apply --only ${ids.join(',')}`,
        );
      }),
    );
}
