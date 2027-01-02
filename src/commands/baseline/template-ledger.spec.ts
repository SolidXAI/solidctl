import fs from 'fs';
import path from 'path';
import {
  BASELINE_FILES_DIR,
  loadBoilerplateFiles,
} from './helpers/boilerplate-file';
import { mutations } from './mutations';
import { templateLedger, templatesHash } from './template-ledger';

const root = path.join(__dirname, '..', '..', '..');

describe('boilerplate changes reach existing projects', () => {
  it('has a ledger line for the current templates', () => {
    const current = templatesHash(path.join(root, 'templates'));
    const recorded = templateLedger[templateLedger.length - 1].templates;
    if (current !== recorded) {
      throw new Error(
        `templates/ changed, but existing projects have no baseline for it.\n` +
          `Follow docs/BASELINE_MUTATIONS.md: add a baseline, then a line with templates: '${current}' to template-ledger.ts.`,
      );
    }
  });

  it('only points at baselines that exist, in order', () => {
    const ids = templateLedger.flatMap((entry) =>
      'baseline' in entry ? [entry.baseline] : [],
    );
    for (const id of ids)
      expect(mutations.map((mutation) => mutation.id)).toContain(id);
    expect(ids).toEqual([...new Set(ids)].sort((a, b) => a - b));
    for (const entry of templateLedger) {
      if ('noBaselineBecause' in entry)
        expect(entry.noBaselineBecause.trim()).not.toBe('');
    }
  });

  it('ends at the current template for every boilerplate file a baseline changes', () => {
    const newest = new Map<string, string | null>();
    for (const { id, recordDecides } of mutations) {
      if (!recordDecides) continue;
      for (const { file, after } of loadBoilerplateFiles(id))
        newest.set(file, after);
    }
    for (const [file, after] of newest) {
      const [folder, ...rest] = file.split('/');
      const name = rest.pop()!;
      const dir = path.join(
        root,
        'templates',
        folder.replace(/^solid-(api|ui)$/, '$1-template'),
      );
      const candidates = [
        path.join(dir, ...rest, name),
        ...['', '.js'].map((ext) =>
          path.join(
            dir,
            'dot-templates',
            `dot${name.replace(/\.js$/, '')}.template${ext}`,
          ),
        ),
      ];
      const found = candidates.find((candidate) => fs.existsSync(candidate));
      expect({
        file,
        text: found ? fs.readFileSync(found, 'utf8') : null,
      }).toEqual({ file, text: after });
    }
    if (fs.existsSync(BASELINE_FILES_DIR))
      expect(newest.size).toBeGreaterThan(0);
  });
});
