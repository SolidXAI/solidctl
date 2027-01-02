import { createHash } from 'crypto';
import fs from 'fs';
import path from 'path';

/**
 * Used by the release check only. Records, for every change to `templates/`, which baseline carries it to
 * existing projects, or why none is needed. Add one line per change; docs/BASELINE_MUTATIONS.md explains how.
 */
export type LedgerEntry = { templates: string } & (
  | { baseline: number }
  | { noBaselineBecause: string }
);

export const templateLedger: LedgerEntry[] = [
  {
    templates: '6481e0df85faf93b',
    noBaselineBecause:
      'Day 0: boilerplate changes before this are not tracked.',
  },
];

const IGNORED = new Set([
  'node_modules',
  'dist',
  'public',
  'README.md',
  'package-lock.json',
  '.DS_Store',
]);

/** Changes whenever a template file that reaches a project changes. */
export function templatesHash(dir: string): string {
  const hash = createHash('sha256');
  const walk = (folder: string) => {
    const entries = fs
      .readdirSync(folder, { withFileTypes: true })
      .filter(({ name }) => !IGNORED.has(name));
    for (const entry of entries.sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const full = path.join(folder, entry.name);
      if (entry.isDirectory()) walk(full);
      else {
        hash.update(`${path.relative(dir, full).split(path.sep).join('/')}\0`);
        hash.update(fs.readFileSync(full, 'utf8').replace(/\r\n/g, '\n'));
        hash.update('\0');
      }
    }
  };
  walk(dir);
  return hash.digest('hex').slice(0, 16);
}
