import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import semver from 'semver';
import chalk from 'chalk';
import inquirer from 'inquirer';
import ora from 'ora';
import { AgentCommandExit, ensureVenv, findPython, findUv, getSolidctlAgentTrack } from './agent-helper';
import { isInteractiveSession } from '../utils/interactive';

const RUNTIME_PACKAGE = 'solidx-agenthub-runtime';
const SOURCE_ENV = 'AGENT_HUB_RUNTIME_PATH';
const MANAGED_VENV = path.join(os.homedir(), '.solidx', 'agenthub-venv');
const PYPI_URL = `https://pypi.org/pypi/${RUNTIME_PACKAGE}/json`;

function venvPaths(venvDir: string) {
  const bin = path.join(venvDir, process.platform === 'win32' ? 'Scripts' : 'bin');
  return {
    python: path.join(bin, process.platform === 'win32' ? 'python.exe' : 'python'),
    command: path.join(bin, process.platform === 'win32' ? 'agenthub-runtime.exe' : 'agenthub-runtime'),
  };
}

function pythonNextToRuntime(command: string): string {
  return path.join(path.dirname(command), process.platform === 'win32' ? 'python.exe' : 'python');
}

export type AgentHubDbDriver = 'pyodbc' | 'pymysql';

/** SQLAlchemy extra required by the DATABASE_URL scheme solidctl writes for MSSQL/MySQL. */
export function agentHubDatabaseDriver(databaseUrl?: string): AgentHubDbDriver | null {
  if (!databaseUrl) return null;
  const colon = databaseUrl.indexOf(':');
  const scheme = (colon === -1 ? databaseUrl : databaseUrl.slice(0, colon)).toLowerCase();
  if (scheme.startsWith('mssql') || scheme.includes('pyodbc')) return 'pyodbc';
  if (scheme.startsWith('mysql') || scheme.includes('pymysql')) return 'pymysql';
  return null;
}

function canImport(python: string, moduleName: string): boolean {
  return spawnSync(python, ['-c', `import ${moduleName}`], { stdio: 'pipe' }).status === 0;
}

function pipInstall(python: string, pkg: string): boolean {
  const uv = findUv();
  if (uv) {
    const result = spawnSync(uv, ['pip', 'install', pkg, '--python', python], { stdio: 'inherit' });
    if (result.status === 0) return true;
    console.warn('uv install failed; falling back to python -m pip.');
  }
  return spawnSync(python, ['-m', 'pip', 'install', pkg], { stdio: 'inherit' }).status === 0;
}

/**
 * AgentHub's published runtime does not bundle DB drivers. SQL Server projects
 * use mssql+pyodbc:// and MySQL uses mysql+pymysql://, so install the matching
 * extra into the same venv the first time the hub starts against that URL.
 */
export function ensureAgentHubDatabaseDriver(command: string, databaseUrl?: string): void {
  const driver = agentHubDatabaseDriver(databaseUrl);
  if (!driver) return;
  const python = pythonNextToRuntime(command);
  if (!fs.existsSync(python)) {
    throw new Error(
      `Cannot install ${driver} for this project's database: Python was not found at ${python}.`,
    );
  }
  if (canImport(python, driver)) return;

  console.log(`Installing ${driver} into the AgentHub runtime (required for this project's database)...`);
  if (!pipInstall(python, driver) || !canImport(python, driver)) {
    const hint = driver === 'pyodbc'
      ? ` SQL Server also needs the Microsoft ODBC Driver 18 (and unixodbc-dev on Linux). Then run: ${python} -m pip install pyodbc`
      : ` Then run: ${python} -m pip install ${driver}`;
    throw new Error(`Failed to install ${driver} into the AgentHub runtime.${hint}`);
  }
}

function findRuntimeBinary(): string | null {
  const managed = venvPaths(MANAGED_VENV).command;
  if (fs.existsSync(managed)) return managed;

  const result = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['agenthub-runtime'], {
    stdio: 'pipe',
  });
  if (result.status !== 0) return null;
  const binary = result.stdout?.toString().trim().split(/\r?\n/)[0];
  if (!binary) return null;
  // The runtime has no --version option. --help also rejects broken PATH shims.
  const probe = spawnSync(binary, ['--help'], { stdio: 'pipe', timeout: 15_000 });
  return probe.status === 0 ? binary : null;
}

export function getAgentHubVersion(command = findRuntimeBinary() || ''): string {
  if (!command) return 'not installed';
  const python = pythonNextToRuntime(command);
  if (!fs.existsSync(python)) return 'unknown';
  const result = spawnSync(python, [
    '-c', `import importlib.metadata; print(importlib.metadata.version('${RUNTIME_PACKAGE}'))`,
  ], { stdio: 'pipe' });
  return result.status === 0 ? result.stdout.toString().trim() : 'unknown';
}

function toSemver(version: string): string {
  return version.replace(/^(\d+\.\d+\.\d+)(a|b|rc)(\d+)$/, '$1-$2$3');
}

async function getLatestRuntimeRelease(track: 'stable' | 'beta'): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const response = await fetch(PYPI_URL, { signal: controller.signal });
    if (!response.ok) return null;
    const data = await response.json() as { releases?: Record<string, unknown> };
    const candidates = Object.keys(data.releases || {})
      .map(toSemver)
      .filter((version) => semver.valid(version) &&
        (track === 'beta' ? Boolean(semver.prerelease(version)) : !semver.prerelease(version)));
    candidates.sort((a, b) => semver.rcompare(a, b));
    return candidates[0] || null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Match agent startup: same release track, optional TTY upgrade, and rerun after success. */
export async function checkAgentHubUpdate(options: { isLocal: boolean }): Promise<void> {
  if (options.isLocal) return;
  const currentRaw = getAgentHubVersion();
  const current = toSemver(currentRaw);
  if (!semver.valid(current)) return;
  const track = getSolidctlAgentTrack();
  const spinner = ora(`Checking for ${track} AgentHub runtime updates...`).start();
  const latest = await getLatestRuntimeRelease(track);
  spinner.stop();
  if (!latest || !semver.gt(latest, current)) return;
  const latestRaw = latest.replace(/-(a|b|rc)(\d+)$/, '$1$2');
  console.log(chalk.yellow(`\n⚠️  A newer version of ${RUNTIME_PACKAGE} is available: ${latestRaw} (you have ${currentRaw})`));

  let upgrade = false;
  if (isInteractiveSession()) {
    try {
      const answer = await inquirer.prompt<{ upgrade: boolean }>([{
        type: 'confirm', name: 'upgrade', message: `Would you like to upgrade to ${latestRaw}?`, default: false,
      }]);
      upgrade = answer.upgrade;
    } catch {
      // Cancelled prompts leave the installed package unchanged.
    }
  }
  const manual = `${venvPaths(MANAGED_VENV).python} -m pip install ${track === 'beta' ? '--pre ' : ''}--upgrade ${RUNTIME_PACKAGE}`;
  if (!upgrade) {
    console.log(chalk.dim(`  You can upgrade later with: solidctl agent upgrade\n`));
    return;
  }
  console.log(chalk.cyan(`\n▶ Upgrading ${RUNTIME_PACKAGE}...\n`));
  try {
    ensureAgentHubInstalled({ upgrade: true });
  } catch {
    console.error(chalk.red(`\n❌ Upgrade failed. You can manually run: ${manual}\n`));
    return;
  }
  console.log(chalk.green(`\n✔ Upgraded to ${latestRaw}. Please re-run your command.\n`));
  throw new AgentCommandExit(0, `Upgraded to ${latestRaw}. Please re-run your command.`);
}

/** Upgrade the shared runtime without asking, creating its environment when missing. Throws when it fails. */
export async function upgradeAgentHub(): Promise<void> {
  const track = getSolidctlAgentTrack();
  const managed = venvPaths(MANAGED_VENV).command;
  const before = fs.existsSync(managed) ? getAgentHubVersion(managed) : 'not installed';
  const latest = await getLatestRuntimeRelease(track);
  const isCurrent = (version: string) => {
    const parsed = toSemver(version);
    return Boolean(latest && semver.valid(parsed) && semver.gte(parsed, latest));
  };
  if (isCurrent(before)) {
    console.log(chalk.green(`✔ ${RUNTIME_PACKAGE} ${before} is already up to date (${track}).`));
    return;
  }

  const after = getAgentHubVersion(ensureAgentHubInstalled({ upgrade: true }));
  if (latest && !isCurrent(after)) {
    const latestRaw = latest.replace(/-(a|b|rc)(\d+)$/, '$1$2');
    throw new Error(`${RUNTIME_PACKAGE} is ${after}, but ${latestRaw} is published. Try again in a few minutes; if it stays behind, check that this machine's Python supports the new version.`);
  }
  if (after === before) {
    console.log(chalk.green(`✔ ${RUNTIME_PACKAGE} is still ${after}.`));
    return;
  }
  console.log(chalk.green(`✔ ${RUNTIME_PACKAGE}: ${before} → ${after}`));
  console.log('Restart AgentHub if it is running: it keeps using the old version until then.');
}

export function ensureAgentHubInstalled(options: { local?: boolean; upgrade?: boolean }): string {
  let sourceDir: string | undefined;
  if (options.local) {
    const sourcePath = process.env[SOURCE_ENV];
    if (!sourcePath) {
      throw new Error(`--local requires ${SOURCE_ENV} to be set to your AgentHub runtime checkout.`);
    }
    sourceDir = path.resolve(sourcePath);
    if (!fs.existsSync(path.join(sourceDir, 'pyproject.toml'))) {
      throw new Error(`${SOURCE_ENV} points to an invalid directory: ${sourceDir} (expected pyproject.toml).`);
    }
  } else if (!options.upgrade) {
    const existing = findRuntimeBinary();
    if (existing) return existing;
  }

  const venvDir = sourceDir ? path.join(sourceDir, '.venv') : MANAGED_VENV;
  const { python, command } = venvPaths(venvDir);
  if (sourceDir && !options.upgrade && fs.existsSync(command)) {
    console.log(`Using local AgentHub runtime from ${command}`);
    return command;
  }

  const pythonCmd = fs.existsSync(python) ? python : findPython();
  if (!pythonCmd) throw new Error('Python 3.11+ is required but not found.');
  const uv = findUv();
  if (!ensureVenv(pythonCmd, uv, venvDir)) {
    throw new Error(`Failed to create virtual environment at ${venvDir}.`);
  }

  const installArgs = [
    'install',
    ...(options.upgrade ? ['--upgrade'] : []),
    ...(sourceDir ? ['-e', sourceDir] : [
      ...(getSolidctlAgentTrack() === 'beta' ? ['--pre'] : []),
      RUNTIME_PACKAGE,
    ]),
  ];
  console.log(`Installing ${RUNTIME_PACKAGE}${sourceDir ? ` from ${sourceDir}` : ' from PyPI'}...`);

  let installed = false;
  if (uv) {
    // uv caches the package index for a few minutes, which would hide a release that was just published.
    const refresh = options.upgrade && !sourceDir ? ['--refresh-package', RUNTIME_PACKAGE] : [];
    installed = spawnSync(uv, ['pip', ...installArgs, ...refresh, '--python', python], { stdio: 'inherit' }).status === 0;
    if (!installed) console.warn('uv install failed; falling back to python -m pip.');
  }
  if (!installed) {
    installed = spawnSync(python, ['-m', 'pip', ...installArgs], { stdio: 'inherit' }).status === 0;
  }
  if (!installed) {
    throw new Error(sourceDir
      ? `Failed to install local ${RUNTIME_PACKAGE} from ${sourceDir}.`
      : `Failed to install ${RUNTIME_PACKAGE} from PyPI. Until it is published, use solidctl start:dev --agent-local with ${SOURCE_ENV} set.`);
  }
  if (!fs.existsSync(command)) {
    throw new Error(`Package installed but agenthub-runtime binary not found at ${command}.`);
  }
  return command;
}
