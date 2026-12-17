import fs from 'fs';
import path from 'path';

/**
 * Test groups for a release run. A group is a named set of a Test Hub application's scenarios. Its members are read
 * from the scenario file, where each scenario's `flow` names its group. The seed loads that file on every release,
 * so the groups exist in the database the release tests, even though the database is rebuilt each time.
 */

/** The run a group belongs to, by its name prefix: "Desktop Auth", "Mobile Auth", "API CRUD". */
export type TestGroupRunKey = 'Desktop' | 'Mobile' | 'API';

const RUN_KEYS: TestGroupRunKey[] = ['Desktop', 'Mobile', 'API'];

export interface PlannedGroupRun {
  runKey: TestGroupRunKey;
  /** The group names this run covers, as they are written in the scenario file. */
  groupNames: string[];
  /** The scenario ids to run: the union of the groups' members, without repeats. */
  scenarioIds: string[];
}

export interface TestGroupPlan {
  runs: PlannedGroupRun[];
  /** Bare names that matched on some runs but not others, e.g. "Articles" with no "Mobile Articles" group. */
  skipped: string[];
}

export function normalizeGroupName(name: string): string {
  return name.replace(/\s+/g, ' ').trim();
}

/** Group name → the ids of its scenarios, read from `flow` in a Test Hub scenario file. */
export function readScenarioGroups(scenarioFilePath: string): Map<string, string[]> {
  const doc = JSON.parse(fs.readFileSync(scenarioFilePath, 'utf8'));
  const scenarios: unknown[] = doc?.testing?.scenarios ?? doc?.scenarios ?? [];
  const groups = new Map<string, string[]>();
  for (const scenario of scenarios) {
    const spec = scenario as { id?: unknown; flow?: unknown };
    const flow = typeof spec?.flow === 'string' ? normalizeGroupName(spec.flow) : '';
    const id = typeof spec?.id === 'string' ? spec.id.trim() : '';
    if (!flow || !id) continue;
    const members = groups.get(flow) ?? [];
    members.push(id);
    groups.set(flow, members);
  }
  return groups;
}

/** The scenario file of the named Test Hub application, from the consuming project's test-hub-metadata.json. */
export function findScenarioFile(projectRoot: string, appName: string): string {
  const metadataPath = path.join(projectRoot, 'solid-api', 'src', 'test-hub', 'metadata', 'test-hub-metadata.json');
  if (!fs.existsSync(metadataPath)) {
    throw new Error(`Test Hub metadata not found: ${metadataPath}`);
  }
  const metadata = JSON.parse(fs.readFileSync(metadataPath, 'utf8')) as {
    testHubApplications?: Array<{ name?: string; testsJsonPath?: string }>;
  };
  const app = (metadata.testHubApplications ?? []).find((entry) => entry.name === appName);
  if (!app?.testsJsonPath) {
    throw new Error(`Test Hub application "${appName}" has no testsJsonPath in ${metadataPath}.`);
  }
  return path.resolve(projectRoot, app.testsJsonPath);
}

/**
 * Turns the requested group names into the runs to start.
 *
 * - A bare name ("Auth") means the group of that name on every run this release has: "Desktop Auth" on the desktop
 *   run and "Mobile Auth" on the mobile run. A bare name that exists on only some runs is run where it exists, and
 *   listed in `skipped`.
 * - A full name ("Mobile Auth") runs only on the run its prefix names.
 *
 * Throws when a requested name matches no group on any run, naming the groups that exist.
 */
export function planTestGroupRuns(
  requested: string[],
  groups: Map<string, string[]>,
  runKeys: TestGroupRunKey[],
): TestGroupPlan {
  const byLowerName = new Map<string, string>();
  for (const name of groups.keys()) byLowerName.set(name.toLowerCase(), name);

  const groupsByRun = new Map<TestGroupRunKey, string[]>();
  const skipped: string[] = [];
  const unmatched: string[] = [];

  for (const raw of requested) {
    const name = normalizeGroupName(raw);
    if (!name) continue;

    const prefix = RUN_KEYS.find((key) => name.toLowerCase().startsWith(`${key.toLowerCase()} `));
    const candidates: Array<[TestGroupRunKey, string]> = prefix
      ? [[prefix, name]]
      : runKeys.map((key) => [key, `${key} ${name}`]);

    let matched = 0;
    for (const [runKey, groupName] of candidates) {
      const actual = byLowerName.get(groupName.toLowerCase());
      if (!actual || !runKeys.includes(runKey)) continue;
      const names = groupsByRun.get(runKey) ?? [];
      if (!names.includes(actual)) names.push(actual);
      groupsByRun.set(runKey, names);
      matched += 1;
    }

    if (matched === 0) {
      unmatched.push(name);
    } else if (!prefix) {
      for (const [, groupName] of candidates) {
        if (!byLowerName.has(groupName.toLowerCase())) skipped.push(groupName);
      }
    }
  }

  if (unmatched.length > 0) {
    const available = [...groups.keys()].sort((a, b) => a.localeCompare(b)).join(', ');
    throw new Error(
      `No test group matches ${unmatched.map((name) => `"${name}"`).join(', ')} for this release's runs (${runKeys.join(', ')}). ` +
        `Groups in the scenario file: ${available || '(none)'}.`,
    );
  } 

  const runs: PlannedGroupRun[] = [];
  for (const runKey of runKeys) {
    const groupNames = groupsByRun.get(runKey);
    if (!groupNames?.length) continue;
    const ids = new Set<string>();
    for (const groupName of groupNames) {
      for (const id of groups.get(groupName) ?? []) ids.add(id);
    }
    runs.push({ runKey, groupNames, scenarioIds: [...ids] });
  }
  return { runs, skipped };
}
