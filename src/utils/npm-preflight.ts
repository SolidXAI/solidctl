import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

type Json = Record<string, unknown>;

/** Makes `file:` references absolute, so package.json still resolves from another folder. */
function absoluteFileRefs(value: unknown, dir: string): unknown {
  if (typeof value === 'string') {
    return value.startsWith('file:')
      ? `file:${path.resolve(dir, value.slice('file:'.length))}`
      : value;
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, inner]) => [
        key,
        absoluteFileRefs(inner, dir),
      ]),
    );
  }
  return value;
}

export interface PreflightResult {
  ok: boolean;
  /** True when npm found packages that cannot be installed together (ERESOLVE). */
  conflict: boolean;
  /** npm's own explanation. */
  output: string;
}

/**
 * Asks npm whether `dir` would install from scratch, without touching `dir`: a clean install deletes the
 * lockfile first, and finding a conflict only then leaves the project with neither the old packages nor the new.
 */
export function checkInstall(
  dir: string,
  specs: string[] = [],
): PreflightResult {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'solidctl-npm-'));
  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(dir, 'package.json'), 'utf8'),
    ) as Json;
    for (const key of [
      'dependencies',
      'devDependencies',
      'optionalDependencies',
      'overrides',
    ]) {
      if (pkg[key]) pkg[key] = absoluteFileRefs(pkg[key], dir);
    }
    fs.writeFileSync(
      path.join(temp, 'package.json'),
      JSON.stringify(pkg, null, 2),
    );
    const npmrc = path.join(dir, '.npmrc');
    if (fs.existsSync(npmrc)) fs.copyFileSync(npmrc, path.join(temp, '.npmrc'));

    const result = spawnSync(
      'npm',
      [
        'install',
        ...specs,
        '--package-lock-only',
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
        '--prefer-online',
      ],
      {
        cwd: temp,
        encoding: 'utf8',
        maxBuffer: 1 << 26,
        shell: process.platform === 'win32',
      },
    );
    const output =
      `${result.stderr ?? ''}${result.error ? result.error.message : ''}`
        .split('\n')
        .filter((line) => /^npm (error|ERR!)/.test(line) || result.error)
        .filter(
          (line) =>
            !/A complete log of this run|debug-\d+\.log|eresolve-report|For a full report/.test(
              line,
            ),
        )
        .join('\n')
        .trim();
    return {
      ok: result.status === 0,
      conflict: output.includes('ERESOLVE'),
      output,
    };
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}
