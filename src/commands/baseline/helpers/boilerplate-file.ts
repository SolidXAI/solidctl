import { spawnSync } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { uiSecurityEngine } from '../engines/ui-security';
import type { Detection, Mutation, MutationContext } from '../types';

/**
 * A boilerplate file that changed in `templates/`.
 * `before` and `after` are its full text before and after the change; null means it did not exist / was deleted.
 */
export interface BoilerplateFile {
  /** Path in the project, for example `solid-api/src/main.ts`. */
  file: string;
  before: string | null;
  after: string | null;
}

type Outcome =
  | { kind: 'applied' }
  | { kind: 'write'; next: string; how: string }
  | { kind: 'delete' }
  | { kind: 'manual'; why: string };

const lf = (text: string) => text.replace(/\r\n/g, '\n');

/** Git's three-way merge: keeps the project's own edits and adds the boilerplate change. Null on conflict. */
function merge(current: string, before: string, after: string): string | null {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'solidctl-merge-'));
  try {
    const files = { current, before, after };
    for (const [name, text] of Object.entries(files))
      fs.writeFileSync(path.join(dir, name), text);
    const result = spawnSync(
      'git',
      ['merge-file', '-p', 'current', 'before', 'after'],
      { cwd: dir, encoding: 'utf8' },
    );
    if (result.error) throw result.error;
    return result.status === 0 ? result.stdout : null;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

function readProjectFile(ctx: MutationContext, file: string): string | null {
  const planned = ctx.planned?.get(file);
  if (planned !== undefined) return planned;
  const target = path.join(ctx.root, file);
  return fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
}

function outcomeOf(
  ctx: MutationContext,
  { file, before, after }: BoilerplateFile,
): Outcome {
  const raw = readProjectFile(ctx, file);
  if (raw === null) {
    if (after === null) return { kind: 'applied' };
    if (before === null) return { kind: 'write', next: after, how: 'add' };
    return {
      kind: 'manual',
      why: `${file} is missing: the project moved or deleted it`,
    };
  }

  const current = lf(raw);
  const restoreEol = (text: string) =>
    raw.includes('\r\n') ? text.replace(/\n/g, '\r\n') : text;

  if (after === null) {
    return before !== null && current === lf(before)
      ? { kind: 'delete' }
      : {
          kind: 'manual',
          why: `${file} was removed from the boilerplate, but the project customised it`,
        };
  }
  if (current === lf(after)) return { kind: 'applied' };
  if (before === null)
    return { kind: 'manual', why: `${file} already exists with other content` };
  if (current === lf(before))
    return { kind: 'write', next: restoreEol(lf(after)), how: 'replace' };

  const merged = merge(current, lf(before), lf(after));
  if (merged === null)
    return {
      kind: 'manual',
      why: `${file} is customised where the boilerplate changed`,
    };
  return merged === current
    ? { kind: 'applied' }
    : {
        kind: 'write',
        next: restoreEol(merged),
        how: 'merge into the customised',
      };
}

export function detectBoilerplateFiles(
  ctx: MutationContext,
  files: BoilerplateFile[],
): Detection {
  const changes: string[] = [];
  const manual: string[] = [];
  for (const entry of files) {
    const outcome = outcomeOf(ctx, entry);
    if (outcome.kind === 'write') {
      changes.push(`${outcome.how} ${entry.file}`);
      ctx.planned?.set(entry.file, outcome.next);
    }
    if (outcome.kind === 'delete') {
      changes.push(`delete ${entry.file}`);
      ctx.planned?.set(entry.file, null);
    }
    if (outcome.kind === 'manual') manual.push(outcome.why);
  }
  const state = manual.length ? 'manual' : changes.length ? 'ready' : 'applied';
  return { state, changes, manual };
}

/** Writes what can be written safely. A customised file that conflicts is never touched. */
export function applyBoilerplateFiles(
  ctx: MutationContext,
  files: BoilerplateFile[],
): void {
  for (const entry of files) {
    const outcome = outcomeOf(ctx, entry);
    const target = path.join(ctx.root, entry.file);
    if (outcome.kind === 'manual') ctx.log(`  left alone: ${outcome.why}`);
    if (outcome.kind === 'delete') {
      if (ctx.dryRun) ctx.planned?.set(entry.file, null);
      else fs.rmSync(target);
      ctx.log(`  ${ctx.dryRun ? 'would delete' : 'deleted'} ${entry.file}`);
    }
    if (outcome.kind === 'write') {
      if (ctx.dryRun) {
        ctx.log(`  would ${outcome.how} ${entry.file}:`);
        uiSecurityEngine.printDiff(
          lf(readProjectFile(ctx, entry.file) ?? ''),
          lf(outcome.next),
          { log: ctx.log },
        );
        ctx.planned?.set(entry.file, outcome.next);
      } else {
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, outcome.next);
        ctx.log(`  done: ${outcome.how} ${entry.file}`);
      }
    }
  }
}

/** `<package root>/baseline-files`, next to `templates`. */
export const BASELINE_FILES_DIR = path.join(
  __dirname,
  '..',
  '..',
  '..',
  '..',
  'baseline-files',
);

/**
 * Reads the files of one baseline: `<dir>/0011/before/solid-api/src/main.ts` and the same path under `after`.
 * npm leaves dotfiles such as .gitignore out of packages, so those are stored as `dot.gitignore.template`.
 */
export function loadBoilerplateFiles(
  id: number,
  dir = BASELINE_FILES_DIR,
): BoilerplateFile[] {
  const base = path.join(dir, String(id).padStart(4, '0'));
  const read = (side: 'before' | 'after') => {
    const found = new Map<string, string>();
    const walk = (folder: string) => {
      if (!fs.existsSync(folder)) return;
      for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
        const full = path.join(folder, entry.name);
        if (entry.isDirectory()) walk(full);
        else {
          const name = entry.name.replace(
            /^dot(\..+)\.template(\..+)?$/,
            '$1$2',
          );
          const relative = path
            .join(path.relative(path.join(base, side), folder), name)
            .split(path.sep)
            .join('/');
          found.set(relative, fs.readFileSync(full, 'utf8'));
        }
      }
    };
    walk(path.join(base, side));
    return found;
  };
  const before = read('before');
  const after = read('after');
  const files = [...new Set([...before.keys(), ...after.keys()])].sort();
  if (!files.length)
    throw new Error(`No boilerplate files for baseline ${id} in ${base}`);
  return files.map((file) => ({
    file,
    before: before.get(file) ?? null,
    after: after.get(file) ?? null,
  }));
}

/** A baseline that only changes boilerplate files. Its files come from `baseline-files/<id>/`. */
export function boilerplateMutation(
  details: Pick<
    Mutation,
    'id' | 'title' | 'why' | 'retest' | 'minVersions' | 'requires'
  >,
  dir?: string,
): Mutation {
  return {
    ...details,
    reinstall: [],
    recordDecides: true,
    detect: (ctx) =>
      detectBoilerplateFiles(ctx, loadBoilerplateFiles(details.id, dir)),
    apply: (ctx) =>
      applyBoilerplateFiles(ctx, loadBoilerplateFiles(details.id, dir)),
  };
}
