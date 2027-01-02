export type SolidxPackage =
  | '@solidxai/core'
  | '@solidxai/code-builder'
  | '@solidxai/core-ui';
export type ProjectFolder = 'solid-api' | 'solid-ui';

/** What a mutation gets to work with. Paths are absolute. */
export interface MutationContext {
  root: string;
  apiDir: string;
  uiDir: string;
  dryRun: boolean;
  /** The Node version the project will run on (the running Node unless --node-version is given). */
  nodeVersion: string;
  log: (line: string) => void;
  /**
   * Files as earlier pending mutations will leave them (null = deleted), by project path. Lets a later
   * mutation of the same file be judged, and previewed, on top of the earlier one. Managed by the runner.
   */
  planned?: Map<string, string | null>;
}

/**
 * What a mutation finds in the project's code.
 * - `applied`: nothing left to do
 * - `ready`: `apply` can do everything in `changes`
 * - `manual`: a person must do `manual` first; `apply` refuses to run
 * - `not-applicable`: this project never needs it
 */
export interface Detection {
  state: 'applied' | 'ready' | 'manual' | 'not-applicable';
  changes?: string[];
  manual?: string[];
}

export interface Mutation {
  /** The baseline number. Append-only: the next number, never reused or reordered. */
  id: number;
  title: string;
  /** Why projects need it, in one or two sentences. */
  why: string;
  /** Folders whose dependencies must be reinstalled after apply. Empty when only source files change. */
  reinstall: ProjectFolder[];
  /** Baselines that must be in place first. Leave out when it stands alone. */
  requires?: number[];
  /** Oldest SolidX packages this works with. `apply` raises older ones in package.json. */
  minVersions?: Partial<Record<SolidxPackage, string>>;
  /**
   * Mutations of one series share a cumulative `apply`: only the newest selected one runs, and it
   * includes the older ones. Used by the ported UI baselines 1-9; new mutations do not need it.
   */
  series?: string;
  /**
   * True for boilerplate files: once recorded in solidx-baseline.json it stays applied, because projects edit
   * those files and later baselines change them again. Everything else is judged from the code alone.
   */
  recordDecides?: boolean;
  /** Read-only. Must return `applied` after `apply`, and for a project fresh from `create-app`. */
  detect(ctx: MutationContext): Detection;
  /** Extra things that stop `apply`, when they are slow to find or only matter once it is pending. */
  blockers?(ctx: MutationContext): string[];
  /** Must be safe to run twice, and must write nothing when `ctx.dryRun` is set. */
  apply(ctx: MutationContext): void;
  /** Checks on the installed project. Returns the failures. */
  verify?(ctx: MutationContext): string[];
  /** What a person should try in the running app afterwards. */
  retest?: string[];
}
