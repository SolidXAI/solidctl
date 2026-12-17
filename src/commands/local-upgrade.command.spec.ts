import { execSync } from 'child_process';
import childProcess from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { Command } from 'commander';
import { registerLocalUpgradeCommand } from './local-upgrade.command';

const realExecSync = execSync;

// Exercise real npm resolution offline so stale manifests AND lockfiles are covered.
describe('local-upgrade', () => {
  const originalCwd = process.cwd();
  const originalEnv = { ...process.env };
  let root: string;
  let run: jest.SpyInstance<
    ReturnType<typeof execSync>,
    Parameters<typeof execSync>
  >;

  const writeJson = (file: string, value: unknown) => {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n');
  };
  type JsonPackage = {
    version: string;
    localRevision?: string;
    dependencies: Record<string, string>;
    devDependencies: Record<string, string>;
    packages: Record<string, JsonPackage>;
  };
  const readJson = (file: string): JsonPackage =>
    JSON.parse(fs.readFileSync(file, 'utf8')) as JsonPackage;
  const invoke = (args: string[] = []) => {
    const program = new Command();
    registerLocalUpgradeCommand(program);
    program.parse(['node', 'solidctl', 'local-upgrade', ...args]);
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'solidctl-local-upgrade-'));
    process.chdir(root);
    Object.assign(process.env, {
      npm_config_offline: 'true',
      npm_config_ignore_scripts: 'true',
      npm_config_audit: 'false',
      npm_config_fund: 'false',
      npm_config_update_notifier: 'false',
    });
    const packages = [
      ['core', 'SOLID_CORE_MODULE_PATH', 'solid-api', 'dependencies'],
      [
        'code-builder',
        'SOLID_CODE_BUILDER_PATH',
        'solid-api',
        'devDependencies',
      ],
      ['core-ui', 'SOLID_UI_PATH', 'solid-ui', 'dependencies'],
    ] as const;
    for (const app of ['solid-api', 'solid-ui']) {
      writeJson(`${app}/package.json`, {
        name: app,
        version: '1.0.0',
        private: true,
        scripts: { postinstall: 'node -e ""' },
        dependencies: {},
        devDependencies: {},
      });
    }
    for (const [name, env, app, section] of packages) {
      const source = path.join(root, `source-${name}`);
      process.env[env] = source;
      writeJson(path.join(source, 'package.json'), {
        name: `@solidxai/${name}`,
        version: '1.0.0',
      });
      fs.mkdirSync(`${app}/local_packages`, { recursive: true });
      execSync(
        `npm pack --pack-destination "${path.join(root, app, 'local_packages')}"`,
        {
          cwd: source,
          stdio: 'pipe',
        },
      );
      const manifest = readJson(`${app}/package.json`);
      manifest[section][`@solidxai/${name}`] =
        `file:local_packages/solidxai-${name}-1.0.0.tgz`;
      writeJson(`${app}/package.json`, manifest);
      writeJson(path.join(source, 'package.json'), {
        name: `@solidxai/${name}`,
        version: '2.0.0',
      });
    }
    // Generate authentic lockfiles, then reproduce a checkout missing local tarballs.
    for (const app of ['solid-api', 'solid-ui']) {
      execSync('npm install', { cwd: path.join(root, app), stdio: 'pipe' });
      fs.rmSync(`${app}/local_packages`, { recursive: true });
    }
    run = jest.spyOn(childProcess, 'execSync');
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    process.chdir(originalCwd);
    process.env = { ...originalEnv };
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('replaces all stale references before installing, retaining dependency sections and updating locks', () => {
    invoke();
    for (const [app, name, section] of [
      ['solid-api', 'core', 'dependencies'],
      ['solid-api', 'code-builder', 'devDependencies'],
      ['solid-ui', 'core-ui', 'dependencies'],
    ] as const) {
      const spec = `file:local_packages/solidxai-${name}-2.0.0.tgz`;
      expect(
        readJson(`${app}/package.json`)[section][`@solidxai/${name}`],
      ).toBe(spec);
      expect(
        readJson(`${app}/package-lock.json`).packages[''][section][
          `@solidxai/${name}`
        ],
      ).toBe(spec);
      expect(
        readJson(`${app}/node_modules/@solidxai/${name}/package.json`).version,
      ).toBe('2.0.0');
    }
    expect(
      readJson('solid-api/package.json').dependencies['@solidxai/code-builder'],
    ).toBeUndefined();
    expect(
      run.mock.calls.filter(([cmd]) => cmd.startsWith('npm install ')),
    ).toHaveLength(2);
  });

  it.each(['--core', '--code-builder'])(
    'repairs a missing companion API reference with %s',
    (flag) => {
      const ui = fs.readFileSync('solid-ui/package.json', 'utf8');
      invoke([flag]);
      expect(
        readJson('solid-api/node_modules/@solidxai/core/package.json').version,
      ).toBe('2.0.0');
      expect(
        readJson('solid-api/node_modules/@solidxai/code-builder/package.json')
          .version,
      ).toBe('2.0.0');
      expect(fs.readFileSync('solid-ui/package.json', 'utf8')).toBe(ui);
    },
  );

  it('keeps a valid unselected companion reference', () => {
    const source = process.env.SOLID_CODE_BUILDER_PATH!;
    writeJson(path.join(source, 'package.json'), {
      name: '@solidxai/code-builder',
      version: '1.0.0',
    });
    fs.mkdirSync('solid-api/local_packages', { recursive: true });
    execSync(
      `npm pack --pack-destination "${path.join(root, 'solid-api/local_packages')}"`,
      { cwd: source, stdio: 'pipe' },
    );
    invoke(['--core']);
    expect(
      readJson('solid-api/package.json').devDependencies[
        '@solidxai/code-builder'
      ],
    ).toContain('1.0.0');
  });

  it('reinstalls a tarball even when its version and reference are unchanged', () => {
    const source = process.env.SOLID_CORE_MODULE_PATH!;
    writeJson(path.join(source, 'package.json'), {
      name: '@solidxai/core',
      version: '1.0.0',
      localRevision: 'new-content',
    });
    invoke(['--core']);
    expect(
      readJson('solid-api/node_modules/@solidxai/core/package.json')
        .localRevision,
    ).toBe('new-content');
  });

  it('restores manifest and lockfile if npm install fails', () => {
    const files = ['solid-api/package.json', 'solid-api/package-lock.json'];
    const originals = files.map((file) => fs.readFileSync(file, 'utf8'));
    run.mockImplementation((cmd, options) => {
      if (cmd.startsWith('npm install ')) {
        fs.writeFileSync('solid-api/package-lock.json', '{}');
        throw new Error('install failed');
      }
      return realExecSync(cmd, options);
    });
    expect(() => invoke(['--core'])).toThrow('install failed');
    files.forEach((file, index) =>
      expect(fs.readFileSync(file, 'utf8')).toBe(originals[index]),
    );
  });
});
