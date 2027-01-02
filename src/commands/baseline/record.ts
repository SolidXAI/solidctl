import fs from 'fs';
import path from 'path';

export const RECORD_FILE = 'solidx-baseline.json';

/** Committed with the project: what was applied, and what the team chose to skip. */
export interface BaselineRecord {
  /** Every baseline up to this one is applied, skipped or not needed. */
  baseline: number;
  /** For projects made by `create-app`: the newest baseline at that time. They were born with all of them. */
  createdAt?: number;
  applied: { id: number; on: string; solidctl: string }[];
  skipped: { id: number; on: string; reason: string }[];
}

export function readRecord(root: string): BaselineRecord | null {
  const file = path.join(root, RECORD_FILE);
  if (!fs.existsSync(file)) return null;
  let parsed: Partial<BaselineRecord>;
  try {
    parsed = JSON.parse(
      fs.readFileSync(file, 'utf8'),
    ) as Partial<BaselineRecord>;
  } catch {
    throw new Error(
      `${RECORD_FILE} is not valid JSON. Fix it, or restore it from git.`,
    );
  }
  return {
    baseline: parsed.baseline ?? 0,
    ...(parsed.createdAt ? { createdAt: parsed.createdAt } : {}),
    applied: parsed.applied ?? [],
    skipped: parsed.skipped ?? [],
  };
}

export function writeRecord(root: string, record: BaselineRecord): void {
  const byId = (a: { id: number }, b: { id: number }) => a.id - b.id;
  const sorted = {
    ...record,
    applied: [...record.applied].sort(byId),
    skipped: [...record.skipped].sort(byId),
  };
  fs.writeFileSync(
    path.join(root, RECORD_FILE),
    JSON.stringify(sorted, null, 2) + '\n',
  );
}

export const today = () => new Date().toISOString().slice(0, 10);
