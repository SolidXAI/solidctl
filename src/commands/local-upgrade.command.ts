import { Command } from 'commander';
import { execSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { validateProjectRoot } from '../helper';

type ExecOptions = {
  quiet?: boolean;
  env?: NodeJS.ProcessEnv;
};

function exec(cmd: string, cwd?: string, options?: ExecOptions) {
  const quiet = options?.quiet ?? false;
  const env = { ...process.env, ...(options?.env ?? {}) };

  try {
    if (quiet) {
      execSync(cmd, {
        cwd,
        env,
        stdio: ['ignore', 'pipe', 'pipe'],
        encoding: 'utf8',
      });
      return;
    }

    execSync(cmd, { cwd, env, stdio: 'inherit' });
  } catch (error) {
    const output = error as {
      stdout?: string | Buffer;
      stderr?: string | Buffer;
    };
    if (quiet) {
      const stdout = output?.stdout ? String(output.stdout) : '';
      const stderr = output?.stderr ? String(output.stderr) : '';
      if (stdout) process.stdout.write(stdout);
      if (stderr) process.stderr.write(stderr);
    }
    throw error;
  }
}

function execNpm(cmd: string, cwd?: string, showLogs?: boolean) {
  if (showLogs) {
    exec(cmd, cwd);
    return;
  }

  exec(cmd, cwd, {
    quiet: true,
    env: {
      npm_config_loglevel: 'error',
      npm_config_fund: 'false',
      npm_config_audit: 'false',
    },
  });
}

function ensureEnv(vars: string[]) {
  const missing = vars.filter((v) => !process.env[v]);
  if (missing.length) {
    console.error(`❌ Missing required env vars: ${missing.join(', ')}`);
    process.exit(1);
  }
}

function packLocalPackage(
  packagePath: string,
  installPath: string,
  showNpmLogs?: boolean,
) {
  if (!packagePath || !installPath) {
    throw new Error('packagePath and installPath are required');
  }

  const absPackagePath = path.resolve(packagePath);
  const absInstallPath = path.resolve(installPath);
  const vendorDir = path.join(absInstallPath, 'local_packages');

  console.log(`\n▶ Packing ${absPackagePath}`);

  // 1) clean tgz
  fs.readdirSync(absPackagePath)
    .filter((f) => f.endsWith('.tgz'))
    .forEach((f) => fs.unlinkSync(path.join(absPackagePath, f)));

  // 2) npm pack
  execNpm('npm pack', absPackagePath, showNpmLogs);

  // 3) find latest tgz
  const tgz = fs
    .readdirSync(absPackagePath)
    .filter((f) => f.endsWith('.tgz'))
    .sort()
    .pop();

  if (!tgz) {
    throw new Error(`npm pack did not produce a .tgz in ${absPackagePath}`);
  }

  fs.mkdirSync(vendorDir, { recursive: true });

  const srcTgz = path.join(absPackagePath, tgz);
  const dstTgz = path.join(vendorDir, tgz);

  fs.copyFileSync(srcTgz, dstTgz);

  return `file:local_packages/${tgz}`;
}

type LocalPackage = {
  name: string;
  source: string;
  selected: boolean;
  section: 'dependencies' | 'devDependencies';
};

type PackageManifest = {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
};

const dependencySections = [
  'dependencies',
  'devDependencies',
  'optionalDependencies',
] as const;

function upgradeLocalPackages(
  installPath: string,
  packages: LocalPackage[],
  showNpmLogs: boolean,
) {
  const manifestPath = path.join(installPath, 'package.json');
  const originalManifest = fs.readFileSync(manifestPath, 'utf8');
  const manifest = JSON.parse(originalManifest) as PackageManifest;
  const replacements = packages.filter((pkg) => {
    if (pkg.selected) return true;
    // A selective upgrade must also repair missing companion tarballs:
    // npm resolves every dependency, even when only one is being upgraded.
    return dependencySections.some((section) => {
      const spec = manifest[section]?.[pkg.name];
      return (
        spec?.startsWith('file:') &&
        !fs.existsSync(path.resolve(installPath, spec.slice(5)))
      );
    });
  });

  // Stage every replacement before changing the manifest or invoking npm install.
  const tarballs: string[] = [];
  for (const pkg of replacements) {
    if (!pkg.selected) {
      console.log(`▶ Repairing missing local dependency ${pkg.name}`);
    }
    const spec = packLocalPackage(pkg.source, installPath, showNpmLogs);
    tarballs.push(spec);
    const sections = dependencySections.filter(
      (section) => manifest[section]?.[pkg.name] !== undefined,
    );
    for (const section of sections.length ? sections : [pkg.section]) {
      manifest[section] ??= {};
      manifest[section][pkg.name] = spec;
    }
  }

  const lockPaths = ['package-lock.json', 'npm-shrinkwrap.json'].map((file) =>
    path.join(installPath, file),
  );
  const locks = lockPaths.map((file) =>
    fs.existsSync(file) ? fs.readFileSync(file) : null,
  );
  try {
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n');
    console.log(`▶ Installing local dependencies in ${installPath}`);
    // npm reconciles the lockfile with all the new references in one operation.
    // Explicit tarball arguments also refresh packages whose version is unchanged.
    const args = tarballs
      .map((file) => `'${file.replace(/'/g, "'\\''")}'`)
      .join(' ');
    execNpm(`npm install ${args}`, installPath, showNpmLogs);
  } catch (error) {
    fs.writeFileSync(manifestPath, originalManifest);
    lockPaths.forEach((file, index) => {
      const original = locks[index];
      if (original) fs.writeFileSync(file, original);
      else fs.rmSync(file, { force: true });
    });
    throw error;
  }
}

export function registerLocalUpgradeCommand(program: Command) {
  program
    .command('local-upgrade')
    .description(
      'Upgrade Solid using locally checked-out Solid core repositories',
    )
    .addHelpText(
      'after',
      `
Required environment variables:
  SOLID_CORE_MODULE_PATH     Path to Solid core repository
  SOLID_UI_PATH              Path to Solid UI repository
  SOLID_CODE_BUILDER_PATH    Path to Solid code builder repository
`,
    )
    .option('--core', 'Upgrade solid-core')
    .option('--ui', 'Upgrade solid-ui')
    .option('--code-builder', 'Upgrade solid-code-builder')
    .option('--npm-logs', 'Show npm output')
    .action(
      (options: {
        core?: boolean;
        ui?: boolean;
        codeBuilder?: boolean;
        npmLogs?: boolean;
      }) => {
        validateProjectRoot();
        ensureEnv([
          'SOLID_CORE_MODULE_PATH',
          'SOLID_UI_PATH',
          'SOLID_CODE_BUILDER_PATH',
        ]);

        const buildCore = options.core;
        const buildUi = options.ui;
        const buildCodeBuilder = options.codeBuilder;
        const showNpmLogs = Boolean(options.npmLogs);

        const nothingSelected = !buildCore && !buildUi && !buildCodeBuilder;

        const doCore = buildCore || nothingSelected;
        const doUi = buildUi || nothingSelected;
        const doCodeBuilder = buildCodeBuilder || nothingSelected;

        if (doCore || doCodeBuilder) {
          console.log('\n=== Local Solid packages → solid-api ===');
          upgradeLocalPackages(
            './solid-api',
            [
              {
                name: '@solidxai/core',
                source: process.env.SOLID_CORE_MODULE_PATH!,
                selected: doCore,
                section: 'dependencies',
              },
              {
                name: '@solidxai/code-builder',
                source: process.env.SOLID_CODE_BUILDER_PATH!,
                selected: doCodeBuilder,
                section: 'devDependencies',
              },
            ],
            showNpmLogs,
          );
        }

        if (doUi) {
          console.log('\n=== solid-ui → solid-ui ===');
          upgradeLocalPackages(
            './solid-ui',
            [
              {
                name: '@solidxai/core-ui',
                source: process.env.SOLID_UI_PATH!,
                selected: true,
                section: 'dependencies',
              },
            ],
            showNpmLogs,
          );
          console.log('\n▶ Syncing UI resources (postinstall)');
          exec('npm run postinstall', './solid-ui');
        }

        console.log('\n✅ Local dependency upgrade complete.');
      },
    );
}
