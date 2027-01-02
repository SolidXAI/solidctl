import {
  outdatedSolidxPackages,
  raiseSolidxPackages,
} from './helpers/solidx-versions';
import { mutations as allMutations } from './mutations';
import { readRecord, today, writeRecord, type BaselineRecord } from './record';
import type { Mutation, MutationContext, ProjectFolder } from './types';

export interface BaselineStatus {
  mutation: Mutation;
  state: 'applied' | 'ready' | 'manual' | 'not-applicable' | 'skipped';
  changes: string[];
  /** What a person must do before `apply` will run. */
  manual: string[];
  /** Why the team skipped it. */
  reason?: string;
  /** solidx-baseline.json says it was applied, but the code says otherwise. */
  undone?: boolean;
}

export const isPending = ({ state }: BaselineStatus) =>
  state === 'ready' || state === 'manual';

/** Where the project is. Read-only. `findBlockers: false` skips the slow checks. */
export function evaluate(
  context: MutationContext,
  options: { findBlockers?: boolean; mutations?: readonly Mutation[] } = {},
): BaselineStatus[] {
  const ctx: MutationContext = { ...context, planned: new Map() };
  const record = readRecord(ctx.root);
  const seenBlockers = new Set<string>();

  return (options.mutations ?? allMutations).map((mutation) => {
    const recorded =
      Boolean(record?.applied.some(({ id }) => id === mutation.id)) ||
      mutation.id <= (record?.createdAt ?? 0);
    const skipped = record?.skipped.find(({ id }) => id === mutation.id);
    if (mutation.recordDecides && recorded && !skipped)
      return { mutation, state: 'applied', changes: [], manual: [] };

    // A skipped mutation must not count as planned for the ones after it.
    const detection = mutation.detect(
      skipped ? { ...ctx, planned: new Map(ctx.planned) } : ctx,
    );
    const outdated =
      detection.state === 'not-applicable'
        ? []
        : outdatedSolidxPackages(ctx, mutation);
    const changes = [
      ...outdated.map(
        ({ name, current, min }) => `${name}: ${current} -> ^${min}`,
      ),
      ...(detection.changes ?? []),
    ];
    const manual = [...(detection.manual ?? [])];
    let state: BaselineStatus['state'] =
      detection.state === 'applied' && outdated.length
        ? 'ready'
        : detection.state;

    if (skipped && state !== 'applied' && state !== 'not-applicable') {
      return {
        mutation,
        state: 'skipped',
        changes,
        manual,
        reason: skipped.reason,
      };
    }

    if (
      (state === 'ready' || state === 'manual') &&
      options.findBlockers !== false
    ) {
      // A blocker is shown once, on the first baseline it stops.
      for (const blocker of mutation.blockers?.(ctx) ?? []) {
        if (!seenBlockers.has(blocker) && !manual.includes(blocker))
          manual.push(blocker);
        seenBlockers.add(blocker);
      }
      if (manual.length) state = 'manual';
    }
    const undone = (state === 'ready' || state === 'manual') && recorded;
    return { mutation, state, changes, manual, ...(undone ? { undone } : {}) };
  });
}

/** The newest baseline with nothing pending at or below it. */
export function currentBaseline(statuses: BaselineStatus[]): number {
  const firstPending = statuses.findIndex(isPending);
  if (firstPending === 0) return 0;
  return (
    statuses[(firstPending < 0 ? statuses.length : firstPending) - 1]?.mutation
      .id ?? 0
  );
}

export interface Selection {
  selected: BaselineStatus[];
  /** Pending, but left out because something they need is skipped. */
  heldBack: { status: BaselineStatus; needs: number }[];
}

/** Which pending baselines to apply. Throws when the request cannot be met. */
export function select(
  statuses: BaselineStatus[],
  request: { target?: number; only?: number[] } = {},
): Selection {
  const byId = new Map(statuses.map((status) => [status.mutation.id, status]));
  for (const id of [
    ...(request.only ?? []),
    ...(request.target === undefined ? [] : [request.target]),
  ]) {
    if (!byId.has(id))
      throw new Error(
        `There is no baseline ${id}. This solidctl knows ${statuses[0].mutation.id} to ${statuses[statuses.length - 1].mutation.id}.`,
      );
  }

  const wanted = statuses.filter((status) =>
    request.only
      ? request.only.includes(status.mutation.id) &&
        (isPending(status) || status.state === 'skipped')
      : isPending(status) && status.mutation.id <= (request.target ?? Infinity),
  );

  const selected: BaselineStatus[] = [];
  const heldBack: Selection['heldBack'] = [];
  for (const status of wanted) {
    const needs = (status.mutation.requires ?? []).find((id) => {
      const required = byId.get(id);
      return (
        required &&
        required.state !== 'applied' &&
        required.state !== 'not-applicable' &&
        !selected.includes(required)
      );
    });
    if (needs === undefined) selected.push(status);
    else if (request.only)
      throw new Error(
        `Baseline ${status.mutation.id} needs baseline ${needs}, which is not applied. Add it: --only ${[needs, ...request.only].sort((a, b) => a - b).join(',')}`,
      );
    else heldBack.push({ status, needs });
  }
  return { selected, heldBack };
}

/** Edits the project and returns the folders to reinstall. Installing and recording are the caller's job. */
export function applyMutations(
  context: MutationContext,
  statuses: BaselineStatus[],
  selected: BaselineStatus[],
): ProjectFolder[] {
  // A dry run writes nothing, so later mutations preview on top of what the earlier ones planned.
  const ctx: MutationContext = {
    ...context,
    planned: context.dryRun ? new Map() : undefined,
  };
  const chosen = selected.map(({ mutation }) => mutation);
  const folders = new Set<ProjectFolder>(raiseSolidxPackages(ctx, chosen));

  // A series runs once, at the newest baseline the project has or is getting, so an older fix never undoes a newer one.
  const newestInSeries = new Map<string, Mutation>();
  for (const { mutation, state } of statuses) {
    if (mutation.series && (state === 'applied' || chosen.includes(mutation)))
      newestInSeries.set(mutation.series, mutation);
  }

  const seriesDone = new Set<string>();
  for (const mutation of chosen) {
    mutation.reinstall.forEach((folder) => folders.add(folder));
    if (!mutation.series) {
      ctx.log(`\nBaseline ${mutation.id}: ${mutation.title}`);
      mutation.apply(ctx);
      continue;
    }
    if (seriesDone.has(mutation.series)) continue;
    seriesDone.add(mutation.series);
    const ids = chosen
      .filter(({ series }) => series === mutation.series)
      .map(({ id }) => id);
    ctx.log(`\nBaseline${ids.length > 1 ? 's' : ''} ${ids.join(', ')}:`);
    newestInSeries.get(mutation.series)!.apply(ctx);
  }
  return [...folders];
}

/** Updates solidx-baseline.json after an apply, from what the code now says. */
export function recordApplied(
  ctx: MutationContext,
  selected: BaselineStatus[],
  solidctlVersion: string,
  options: { mutations?: readonly Mutation[] } = {},
): BaselineRecord {
  const ids = selected.map(({ mutation }) => mutation.id);
  const before = readRecord(ctx.root) ?? {
    baseline: 0,
    applied: [],
    skipped: [],
  };
  const record: BaselineRecord = {
    ...before,
    applied: [
      ...before.applied.filter(({ id }) => !ids.includes(id)),
      ...ids.map((id) => ({ id, on: today(), solidctl: solidctlVersion })),
    ],
    skipped: before.skipped.filter(({ id }) => !ids.includes(id)),
  };
  writeRecord(ctx.root, record);
  record.baseline = currentBaseline(
    evaluate(ctx, { findBlockers: false, mutations: options.mutations }),
  );
  writeRecord(ctx.root, record);
  return record;
}

export function recordSkipped(
  ctx: MutationContext,
  ids: number[],
  reason: string,
): BaselineRecord {
  const known = new Set(allMutations.map(({ id }) => id));
  const unknown = ids.find((id) => !known.has(id));
  if (unknown !== undefined)
    throw new Error(`There is no baseline ${unknown}.`);
  const before = readRecord(ctx.root) ?? {
    baseline: 0,
    applied: [],
    skipped: [],
  };
  const record: BaselineRecord = {
    ...before,
    applied: before.applied.filter(({ id }) => !ids.includes(id)),
    skipped: [
      ...before.skipped.filter(({ id }) => !ids.includes(id)),
      ...ids.map((id) => ({ id, on: today(), reason })),
    ],
  };
  writeRecord(ctx.root, record);
  record.baseline = currentBaseline(evaluate(ctx, { findBlockers: false }));
  writeRecord(ctx.root, record);
  return record;
}
