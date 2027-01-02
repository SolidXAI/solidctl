import { execSync } from 'child_process';
import { Command } from 'commander';
import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { checkInstall } from '../utils/npm-preflight';
import { registerUpgradeCommand } from './upgrade.command';

jest.mock('child_process', () => ({
  ...jest.requireActual('child_process'),
  execSync: jest.fn(),
}));
jest.mock('../utils/npm-preflight', () => ({ checkInstall: jest.fn() }));

describe('solidctl upgrade', () => {
  const cwd = process.cwd();
  let root: string;
  const exists = (file: string) => fs.existsSync(path.join(root, file));
  const upgrade = (...args: string[]) =>
    new Command()
      .exitOverride()
      .addCommand(
        (() => {
          const program = new Command();
          registerUpgradeCommand(program);
          return program.commands[0];
        })(),
      )
      .parse(['node', 'solidctl', 'upgrade', ...args]);

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'solidctl-upgrade-'));
    for (const dir of ['solid-api', 'solid-ui']) {
      fs.outputJsonSync(path.join(root, dir, 'package.json'), {
        dependencies: {},
      });
      fs.outputJsonSync(path.join(root, dir, 'package-lock.json'), {});
      fs.outputFileSync(
        path.join(root, dir, 'node_modules/@solidxai/x/index.js'),
        '',
      );
    }
    process.chdir(root);
    (execSync as jest.Mock).mockReset();
    (checkInstall as jest.Mock)
      .mockReset()
      .mockReturnValue({ ok: true, conflict: false, output: '' });
    jest.spyOn(console, 'log').mockImplementation();
    jest.spyOn(console, 'error').mockImplementation();
    jest.spyOn(process, 'exit').mockImplementation((code) => {
      throw new Error(`exit ${code}`);
    });
  });
  afterEach(() => {
    process.chdir(cwd);
    jest.restoreAllMocks();
    fs.removeSync(root);
  });

  it('deletes nothing in either folder when one of them cannot be upgraded', () => {
    (checkInstall as jest.Mock).mockImplementation((dir: string) => ({
      ok: dir === 'solid-api',
      conflict: true,
      output: 'npm error ERESOLVE',
    }));
    expect(() => upgrade()).toThrow('exit 1');
    for (const dir of ['solid-api', 'solid-ui']) {
      expect(exists(`${dir}/package-lock.json`)).toBe(true);
      expect(exists(`${dir}/node_modules/@solidxai/x/index.js`)).toBe(true);
    }
    expect(execSync).not.toHaveBeenCalled();
  });

  it('exits with an error when an install fails', () => {
    (execSync as jest.Mock).mockImplementation(() => {
      throw new Error('npm failed');
    });
    expect(() => upgrade()).toThrow('exit 1');
    expect(execSync).toHaveBeenCalledTimes(1);
  });

  it('checks together, then installs each package', () => {
    upgrade();
    expect(checkInstall).toHaveBeenCalledWith('solid-api', [
      '@solidxai/core@beta',
      '@solidxai/code-builder@beta',
    ]);
    expect(
      (execSync as jest.Mock).mock.calls.map(([command]) => command),
    ).toEqual([
      'npm install @solidxai/core@beta --prefer-online',
      'npm install @solidxai/code-builder@beta --prefer-online',
      'npm install @solidxai/core-ui@beta --prefer-online',
      'npm run postinstall',
    ]);
    expect(exists('solid-api/package-lock.json')).toBe(false);
  });

  it('touches nothing on a dry run', () => {
    upgrade('--dry-run');
    expect(checkInstall).not.toHaveBeenCalled();
    expect(exists('solid-ui/package-lock.json')).toBe(true);
  });
});
