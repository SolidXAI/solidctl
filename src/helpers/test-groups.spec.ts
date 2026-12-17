import fs from 'fs';
import os from 'os';
import path from 'path';
import { findScenarioFile, planTestGroupRuns, readScenarioGroups } from './test-groups';

const groups = new Map<string, string[]>([
  ['Desktop Auth', ['d-login', 'd-logout']],
  ['Mobile Auth', ['m-login']],
  ['Desktop Articles', ['d-article']],
  ['Desktop List', ['d-list']],
  ['Mobile List', ['m-list', 'm-list-2']],
  ['API CRUD', ['api-create']],
]);

describe('planTestGroupRuns', () => {
  it('runs a bare feature name on the desktop and mobile groups of that name', () => {
    const plan = planTestGroupRuns(['Auth'], groups, ['Desktop', 'Mobile']);

    expect(plan.runs).toEqual([
      { runKey: 'Desktop', groupNames: ['Desktop Auth'], scenarioIds: ['d-login', 'd-logout'] },
      { runKey: 'Mobile', groupNames: ['Mobile Auth'], scenarioIds: ['m-login'] },
    ]);
    expect(plan.skipped).toEqual([]);
  });

  it('runs a full group name only on the run its prefix names', () => {
    const plan = planTestGroupRuns(['Mobile Auth'], groups, ['Desktop', 'Mobile']);

    expect(plan.runs).toEqual([{ runKey: 'Mobile', groupNames: ['Mobile Auth'], scenarioIds: ['m-login'] }]);
  });

  it('merges several requested groups into one run per viewport, without repeating a scenario', () => {
    const plan = planTestGroupRuns(['Auth', 'List', 'Desktop Auth'], groups, ['Desktop', 'Mobile']);

    const desktop = plan.runs.find((run) => run.runKey === 'Desktop');
    expect(desktop?.groupNames).toEqual(['Desktop Auth', 'Desktop List']);
    expect(desktop?.scenarioIds).toEqual(['d-login', 'd-logout', 'd-list']);
    expect(plan.runs.find((run) => run.runKey === 'Mobile')?.scenarioIds).toEqual(['m-login', 'm-list', 'm-list-2']);
  });

  it('runs a bare name where it exists and reports the viewport it is missing from', () => {
    const plan = planTestGroupRuns(['Articles'], groups, ['Desktop', 'Mobile']);

    expect(plan.runs).toEqual([{ runKey: 'Desktop', groupNames: ['Desktop Articles'], scenarioIds: ['d-article'] }]);
    expect(plan.skipped).toEqual(['Mobile Articles']);
  });

  it('matches names regardless of case and extra spaces', () => {
    const plan = planTestGroupRuns(['  mobile   AUTH '], groups, ['Desktop', 'Mobile']);

    expect(plan.runs).toEqual([{ runKey: 'Mobile', groupNames: ['Mobile Auth'], scenarioIds: ['m-login'] }]);
  });

  it('plans API groups for a module release', () => {
    const plan = planTestGroupRuns(['CRUD'], groups, ['API']);

    expect(plan.runs).toEqual([{ runKey: 'API', groupNames: ['API CRUD'], scenarioIds: ['api-create'] }]);
  });

  it('throws, naming the groups that exist, when a name matches nothing on this release', () => {
    expect(() => planTestGroupRuns(['Nope'], groups, ['Desktop', 'Mobile'])).toThrow(/"Nope".*Desktop Auth/s);
    // An API group cannot run on a UI release.
    expect(() => planTestGroupRuns(['API CRUD'], groups, ['Desktop', 'Mobile'])).toThrow(/"API CRUD"/);
  });

  it('ignores blank names', () => {
    const plan = planTestGroupRuns(['', '  ', 'Auth'], groups, ['Desktop', 'Mobile']);

    expect(plan.runs).toHaveLength(2);
  });
});

describe('readScenarioGroups and findScenarioFile', () => {
  let projectRoot: string;

  beforeEach(() => {
    projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'test-groups-'));
    const metadataDir = path.join(projectRoot, 'solid-api', 'src', 'test-hub', 'metadata');
    const scenarioDir = path.join(metadataDir, 'test-scenarios');
    fs.mkdirSync(scenarioDir, { recursive: true });
    fs.writeFileSync(
      path.join(metadataDir, 'test-hub-metadata.json'),
      JSON.stringify({
        testHubApplications: [
          { name: 'Other App', testsJsonPath: 'solid-api/src/test-hub/metadata/test-scenarios/other.json' },
          { name: 'Library', testsJsonPath: 'solid-api/src/test-hub/metadata/test-scenarios/library.json' },
        ],
      }),
    );
    fs.writeFileSync(
      path.join(scenarioDir, 'library.json'),
      JSON.stringify({
        testing: {
          scenarios: [
            { id: 'a', flow: 'Desktop  Auth' },
            { id: 'b', flow: 'Desktop Auth' },
            { id: 'c' },
            { id: 'd', flow: '   ' },
            { flow: 'Desktop Auth' },
            { id: 'e', flow: 'Mobile Auth' },
          ],
        },
      }),
    );
  });

  afterEach(() => {
    fs.rmSync(projectRoot, { recursive: true, force: true });
  });

  it('groups scenario ids by their flow, ignoring scenarios with no flow or no id', () => {
    const file = findScenarioFile(projectRoot, 'Library');
    const groups = readScenarioGroups(file);

    expect([...groups.entries()]).toEqual([
      ['Desktop Auth', ['a', 'b']],
      ['Mobile Auth', ['e']],
    ]);
  });

  it('finds the scenario file of the named application only', () => {
    expect(findScenarioFile(projectRoot, 'Library')).toBe(
      path.join(projectRoot, 'solid-api/src/test-hub/metadata/test-scenarios/library.json'),
    );
    expect(() => findScenarioFile(projectRoot, 'Missing')).toThrow(/Missing/);
  });
});
