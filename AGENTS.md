# solidctl

## Changing what projects are made of

Before you finish any change to `templates/`, to code that SolidX generates into projects, or to a project folder convention, follow [docs/BASELINE_MUTATIONS.md](docs/BASELINE_MUTATIONS.md). Existing projects only receive such a change through a numbered baseline. `npm run release:check` fails when a template change has none.

Never edit a baseline that has been released; add a new one.
