import { uiSecurityEngine } from '../engines/ui-security';
import type { Mutation } from '../types';

type UiSecurityBaseline = Pick<Mutation, 'id' | 'title' | 'why' | 'retest'>;

/** Builds one of the ported UI baselines (1-9). Each one only reports what the previous one does not. */
export function uiSecurityMutation({
  id,
  title,
  why,
  retest,
}: UiSecurityBaseline): Mutation {
  const floor = uiSecurityEngine.coreUiFloor(id);
  // Only when this baseline itself raised it: an earlier one already reports its own.
  const coreUi =
    floor === (id > 1 ? uiSecurityEngine.coreUiFloor(id - 1) : null)
      ? null
      : floor;

  return {
    id,
    title,
    why,
    retest,
    series: 'ui-security',
    reinstall: ['solid-ui'],
    requires: id > 1 ? [id - 1] : undefined,
    minVersions: coreUi ? { '@solidxai/core-ui': coreUi } : undefined,
    detect: ({ uiDir }) => {
      const now = uiSecurityEngine.pending(uiDir, id);
      const earlier =
        id > 1
          ? uiSecurityEngine.pending(uiDir, id - 1)
          : { fixable: [], manual: [] };
      const changes = now.fixable.filter(
        (text) => !earlier.fixable.includes(text),
      );
      const manual = now.manual.filter(
        (text) => !earlier.manual.includes(text),
      );
      return {
        state: manual.length ? 'manual' : changes.length ? 'ready' : 'applied',
        changes,
        manual,
      };
    },
    blockers: ({ uiDir, nodeVersion }) =>
      uiSecurityEngine.precheck(uiDir, id, {
        nodeVersion,
        log: () => undefined,
      }).blockers,
    apply: ({ uiDir, dryRun, log }) =>
      uiSecurityEngine.apply(uiDir, id, dryRun, { log }),
    verify: ({ uiDir, nodeVersion, log }) =>
      uiSecurityEngine.verify(uiDir, id, { nodeVersion, log }) === 0
        ? []
        : [`UI checks for baseline ${id} failed (see FAIL lines above)`],
  };
}
