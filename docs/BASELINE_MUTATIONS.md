# Adding a baseline

Instructions for a coding agent (or a person) changing what SolidX projects are made of.

New projects get the current boilerplate from `solidctl create-app`. Projects made earlier only get a change through a **baseline**: a numbered mutation that `solidctl baseline apply` runs on them. A change without one reaches new projects only.

## When you need one

Add a baseline when you change any of these:

- a file in `templates/` that ends up in a project
- a dependency, override, script or `engines` value in a template `package.json`
- a folder or naming convention in projects
- code that SolidX generates into projects, for example the `app-*-database.module.ts` files. Their generator is in `@solidxai/core` (`datasource-management.service.ts`), so the release check cannot see that change: you have to remember it

You do not need one for database changes (`solidctl migration`), module metadata (`solidctl seed`), or a template change that makes no difference to an existing project. For the last case, still add a ledger line with the reason (step 5).

Changes from before 2 January 2027 are not tracked, except the dependency upgrades in baselines 1-10. Do not backfill them.

## Steps

### 1. Make the change

Edit `templates/` (or the generator) first, and check that a new project works. One baseline is one change a team might want to accept or skip on its own. Split unrelated changes.

### 2. Pick the number

The next one after the last entry in `src/commands/baseline/mutations/index.ts`. Never reuse, reorder or remove a number.

### 3. Write the mutation

Create `src/commands/baseline/mutations/<number>-<short-name>.ts` and append it to the list in `index.ts`. The fields are documented in `src/commands/baseline/types.ts`.

**Boilerplate files changed.** Store the old and new text, by project path:

```bash
mkdir -p baseline-files/0011/before/solid-api/src baseline-files/0011/after/solid-api/src
git show HEAD:templates/api-template/src/main.ts > baseline-files/0011/before/solid-api/src/main.ts
cp templates/api-template/src/main.ts baseline-files/0011/after/solid-api/src/main.ts
```

`HEAD` is right while the template change is uncommitted. Otherwise use the commit before it.

```ts
import { boilerplateMutation } from '../helpers/boilerplate-file';

export default boilerplateMutation({
  id: 11,
  title: 'Graceful shutdown in main.ts',
  why: 'The API dropped running requests when it was restarted.',
  retest: ['Restart the API while a long request is running'],
});
```

- An untouched file is replaced. A customised one gets a three-way merge. If that conflicts, `apply` stops and the file is left alone.
- A new file goes only in `after`, a deleted file only in `before`. A moved file is both.
- Store dotfiles the way the templates do: `dot.gitignore.template`. npm drops real dotfiles from packages.
- Do not use this for `package.json`, `.env` or `AGENTS.md`: `create-app` fills in values there, so no project matches the template text.

**Dependencies changed.** Write `detect` and `apply` with `editPackageJson` and `isBelow` from `helpers/package-json.ts`. `0010-api-security.ts` is the example to follow. List the folder in `reinstall`.

- Never lower a version, and keep overrides the project added.
- Before removing a package, check the project does not import it (`importsPackage`).
- If it only works with newer SolidX packages, set `minVersions`, and publish those first.

**Generated files or a folder convention changed.** Write `detect` and `apply` yourself. Find every matching file, because a project can have several datasources. Edit only the part that changed and keep the rest. If a file does not look as expected, return it under `manual` with the file name and what to do, and do not guess.

### 4. Rules for `detect` and `apply`

- `detect` never writes. It returns `applied` after `apply`, and for a project fresh from `create-app`.
- `apply` can run twice with the same result, and writes nothing when `ctx.dryRun` is set.
- Anything a person must decide goes in `manual`. Each line names the file and says what to do.
- Use `requires` only when it really cannot work without another baseline: skipping that one holds this one back too.
- `title`, `why` and `retest` are read by people deciding whether to upgrade. Keep them short and plain.

### 5. Add the ledger line

Run `npm run release:check`. When `templates/` changed it fails and prints the new value. Add a line at the end of `templateLedger` in `src/commands/baseline/template-ledger.ts`:

```ts
{ templates: '<printed value>', baseline: 11 },
// or, when existing projects do not need the change:
{ templates: '<printed value>', noBaselineBecause: 'Only the README text changed.' },
```

If you change `templates/` again before releasing that baseline, update its line instead of adding another.

### 6. Test

Add tests to `src/commands/baseline/baseline.spec.ts` for anything `detect` or `apply` does itself:

1. an untouched older project ends up like the template
2. a customised project keeps its own changes, or is reported as `manual`
3. a second run changes nothing
4. a dry run writes nothing

Then try it on a **copy** of a real project, never the project itself:

```bash
git clone ../some-project /tmp/baseline-try && cd /tmp/baseline-try
npx ts-node --project ../solidctl/tsconfig.json ../solidctl/src/main.ts baseline status
```

(Adjust the paths.) Run `baseline apply`, both builds and `baseline verify` there.

### 7. Finish

- Add a line to `CHANGELOG.md` under Unreleased.
- Run `npm test`.
- Do not apply it to any project, commit or release unless you were asked to.

## After it is released

Never edit or delete a released mutation or its `baseline-files`: projects already have it recorded. Fix a mistake with a new baseline.

`solidctl release` runs `npm run release:check` before it commits, tags or publishes anything, and stops if a template change has no ledger line.
