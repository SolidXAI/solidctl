import { Command } from 'commander';
import { execSync } from 'child_process';
import fs from 'fs-extra';
import path from 'path';
import { validateProjectRoot } from '../helper';
import { checkInstall } from '../utils/npm-preflight';
import { baselineHint } from './baseline/baseline.command';

type UpgradeCommandStep = {
  label: string;
  cmd: string;
  cwd: 'solid-api' | 'solid-ui';
};

export function registerUpgradeCommand(program: Command) {
  program
    .command('upgrade')
    .description('Upgrade Solid API and UI dependencies (defaults to beta pre-release)')
    .option('--core', 'Upgrade solid-core')
    .option('--ui', 'Upgrade solid-ui')
    .option('--code-builder', 'Upgrade solid-code-builder')
    .option('--dry-run', 'Show commands without executing')
    .option('--stable', 'Upgrade to latest stable release instead of beta')
    .option('--alpha', 'Upgrade to latest alpha pre-release instead of beta')
    .option('--tag <tag>', 'Install a specific pre-release tag (e.g. alpha, rc)')
    .addHelpText('after', `
Examples:
  $ solidctl upgrade              # upgrade to latest beta (default)
  $ solidctl upgrade --alpha      # upgrade to latest alpha
  $ solidctl upgrade --core       # upgrade only solid-core
  $ solidctl upgrade --ui         # upgrade only solid-ui
  $ solidctl upgrade --code-builder  # upgrade only solid-code-builder
  $ solidctl upgrade --stable     # upgrade to latest stable release
  $ solidctl upgrade --tag alpha  # upgrade to a specific pre-release tag
`)
    .action((options) => {
      validateProjectRoot();

      const resolvedTag = options.stable ? 'latest' : options.alpha ? 'alpha' : (options.tag ?? 'beta');
      const tag: string = resolvedTag;
      const isStable = options.stable as boolean;
      const upgradeCore = Boolean(options.core);
      const upgradeUi = Boolean(options.ui);
      const upgradeCodeBuilder = Boolean(options.codeBuilder);
      const nothingSelected = !upgradeCore && !upgradeUi && !upgradeCodeBuilder;

      const doCore = upgradeCore || nothingSelected;
      const doUi = upgradeUi || nothingSelected;
      const doCodeBuilder = upgradeCodeBuilder || nothingSelected;

      function installCmd(pkg: string): string {
        return isStable ? `npm upgrade ${pkg}` : `npm install ${pkg}@${tag} --prefer-online`;
      }

      const commands: UpgradeCommandStep[] = [];

      if (doCore) {
        commands.push({
          label: `Upgrade solid-api core${isStable ? ' (stable)' : ` (${tag})`}`,
          cmd: installCmd('@solidxai/core'),
          cwd: 'solid-api',
        });
      }

      if (doCodeBuilder) {
        commands.push({
          label: `Upgrade solid-api code-builder${isStable ? ' (stable)' : ` (${tag})`}`,
          cmd: installCmd('@solidxai/code-builder'),
          cwd: 'solid-api',
        });
      }

      if (doUi) {
        commands.push(
          {
            label: `Upgrade solid-ui core-ui${isStable ? ' (stable)' : ` (${tag})`}`,
            cmd: installCmd('@solidxai/core-ui'),
            cwd: 'solid-ui',
          },
          {
            label: 'Copy UI theme files (postinstall)',
            cmd: 'npm run postinstall',
            cwd: 'solid-ui',
          }
        );
      }

      const fail = (message: string): never => {
        console.error(`\n❌ ${message}`);
        process.exit(1);
      };

      if (!options.dryRun) {
        // Check both folders before deleting anything in either.
        const spec = (pkg: string) => `${pkg}@${tag}`;
        const checks: { dir: 'solid-api' | 'solid-ui'; packages: string[] }[] = [
          { dir: 'solid-api', packages: [...(doCore ? ['@solidxai/core'] : []), ...(doCodeBuilder ? ['@solidxai/code-builder'] : [])] },
          { dir: 'solid-ui', packages: doUi ? ['@solidxai/core-ui'] : [] },
        ];
        for (const { dir, packages } of checks) {
          if (!packages.length) continue;
          console.log(`\n▶ Check that ${dir} can be upgraded`);
          // --stable keeps the project's own ranges, so there is nothing to add to package.json.
          const check = checkInstall(dir, isStable ? [] : packages.map(spec));
          if (check.ok) continue;
          console.error(check.output);
          const hint = check.conflict ? baselineHint() : null;
          fail(
            `${dir} cannot be upgraded, so nothing was changed.` +
            (check.conflict ? ' The project\'s own dependencies are too old or too new for these SolidX versions.' : '') +
            (hint ? `\n   ${hint}` : ''),
          );
        }
        for (const { dir, packages } of checks) {
          if (!packages.length) continue;
          fs.removeSync(path.join(dir, 'package-lock.json'));
          fs.removeSync(path.join(dir, 'node_modules', '@solidxai'));
        }
      }

      for (const { label, cmd, cwd } of commands) {
        console.log(`\n▶ ${label}`);
        console.log(`  $ (${cwd}) ${cmd}`);

        if (options.dryRun) continue;

        try {
          execSync(cmd, {
            cwd,
            stdio: 'inherit',
          });
        } catch {
          fail(`Failed: ${label}. The upgrade is incomplete: fix the error above and run it again.`);
        }
      }

      if (options.dryRun) {
        console.log('\nDry run: nothing was changed.');
        return;
      }
      console.log('\n✅ Solid upgrade completed successfully');
      const hint = baselineHint();
      if (hint) console.log(`\n${hint}`);
    });
}
