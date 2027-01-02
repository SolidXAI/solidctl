import fs from 'fs';
import path from 'path';
import semver from 'semver';
import { uiSecurityEngine } from '../engines/ui-security';
import type { MutationContext, ProjectFolder } from '../types';

export type PackageJson = {
  name?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  overrides?: Record<string, unknown>;
  engines?: Record<string, string>;
  scripts?: Record<string, string>;
};

export function readPackageJson(dir: string): PackageJson {
  return JSON.parse(
    fs.readFileSync(path.join(dir, 'package.json'), 'utf8'),
  ) as PackageJson;
}

/** Edits package.json, keeping its indentation and final newline. Prints a diff on a dry run. */
export function editPackageJson(
  ctx: MutationContext,
  folder: ProjectFolder,
  edit: (pkg: PackageJson) => void,
): void {
  const file = path.join(ctx.root, folder, 'package.json');
  const before = fs.readFileSync(file, 'utf8');
  const pkg = JSON.parse(before) as PackageJson;
  edit(pkg);
  const indent = before.match(/^[ \t]+(?=")/m)?.[0] ?? '  ';
  const after =
    JSON.stringify(pkg, null, indent) + (before.endsWith('\n') ? '\n' : '');
  if (after === before) return;

  if (ctx.dryRun) {
    ctx.log(`  would change ${folder}/package.json:`);
    uiSecurityEngine.printDiff(before, after, { log: ctx.log });
    return;
  }
  fs.writeFileSync(file, after);
  ctx.log(`  changed ${folder}/package.json`);
}

/** The lowest version a range allows, or null when it cannot be told (a tag, git, a folder). */
export function lowestVersion(range: string | undefined): string | null {
  if (!range) return null;
  const tarball = range.match(
    /^file:.*?-(\d+\.\d+\.\d+(?:-[0-9A-Za-z.]+?)?)\.tgz$/,
  );
  if (tarball) return semver.valid(tarball[1]);
  try {
    return semver.minVersion(range)?.version ?? null;
  } catch {
    return null;
  }
}

/** True when `range` allows a version below the lowest one of `wanted`. False when it cannot be told. */
export function isBelow(range: string | undefined, wanted: string): boolean {
  const have = lowestVersion(range);
  const want = lowestVersion(wanted);
  return have !== null && want !== null && semver.lt(have, want);
}

/** True when a source file under `dir`/src or `dir`/test imports the package. */
export function importsPackage(dir: string, name: string): boolean {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(
    `(from|require\\(|import\\(|import)\\s*['"\`]${escaped}(/|['"\`])`,
  );
  const walk = (folder: string): boolean =>
    fs.existsSync(folder) &&
    fs.readdirSync(folder, { withFileTypes: true }).some((entry) => {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory())
        return entry.name !== 'node_modules' && walk(full);
      return (
        /\.[cm]?[tj]sx?$/.test(entry.name) &&
        pattern.test(fs.readFileSync(full, 'utf8'))
      );
    });
  return ['src', 'test'].some((folder) => walk(path.join(dir, folder)));
}
