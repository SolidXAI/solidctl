import fs from 'fs';
import path from 'path';
import semver from 'semver';
import type {
  Mutation,
  MutationContext,
  ProjectFolder,
  SolidxPackage,
} from '../types';
import {
  editPackageJson,
  lowestVersion,
  readPackageJson,
} from './package-json';

const FOLDER_OF: Record<SolidxPackage, ProjectFolder> = {
  '@solidxai/core': 'solid-api',
  '@solidxai/code-builder': 'solid-api',
  '@solidxai/core-ui': 'solid-ui',
};

function installedVersion(dir: string, name: SolidxPackage): string | null {
  const installed = path.join(dir, 'node_modules', name, 'package.json');
  if (fs.existsSync(installed)) {
    return (
      (JSON.parse(fs.readFileSync(installed, 'utf8')) as { version?: string })
        .version ?? null
    );
  }
  const lock = path.join(dir, 'package-lock.json');
  if (!fs.existsSync(lock)) return null;
  const { packages } = JSON.parse(fs.readFileSync(lock, 'utf8')) as {
    packages?: Record<string, { version?: string }>;
  };
  return packages?.[`node_modules/${name}`]?.version ?? null;
}

/** The newer of what package.json asks for and what is installed; null when neither can be told. */
export function projectVersion(
  ctx: MutationContext,
  name: SolidxPackage,
): string | null {
  const dir = path.join(ctx.root, FOLDER_OF[name]);
  const pkg = readPackageJson(dir);
  const versions = [
    lowestVersion(pkg.dependencies?.[name] ?? pkg.devDependencies?.[name]),
    installedVersion(dir, name),
  ].filter((version): version is string => Boolean(semver.valid(version)));
  return versions.sort(semver.rcompare)[0] ?? null;
}

/** SolidX packages older than the mutation needs. */
export function outdatedSolidxPackages(
  ctx: MutationContext,
  mutation: Mutation,
) {
  return (
    Object.entries(mutation.minVersions ?? {}) as [SolidxPackage, string][]
  )
    .map(([name, min]) => ({ name, min, current: projectVersion(ctx, name) }))
    .filter(({ current, min }) => current !== null && semver.lt(current, min));
}

/** Raises them in package.json. `^min` also picks up newer betas and the final release of that version. */
export function raiseSolidxPackages(
  ctx: MutationContext,
  mutations: Mutation[],
): ProjectFolder[] {
  const wanted = new Map<SolidxPackage, string>();
  for (const mutation of mutations) {
    for (const { name, min } of outdatedSolidxPackages(ctx, mutation)) {
      const current = wanted.get(name);
      if (!current || semver.gt(min, current)) wanted.set(name, min);
    }
  }
  const folders = [
    ...new Set([...wanted.keys()].map((name) => FOLDER_OF[name])),
  ];
  for (const folder of folders) {
    editPackageJson(ctx, folder, (pkg) => {
      for (const [name, min] of wanted) {
        if (FOLDER_OF[name] !== folder) continue;
        const section = pkg.devDependencies?.[name]
          ? 'devDependencies'
          : 'dependencies';
        pkg[section] = { ...pkg[section], [name]: `^${min}` };
      }
    });
  }
  return folders;
}
