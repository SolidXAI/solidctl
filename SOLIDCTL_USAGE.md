# solidctl CLI usage (SolidX developer workflow)

Package: @solidxai/solidctl

This document lists the exact commands exposed by `solidctl` and practical usage examples for SolidX developers.

## Prerequisites

- Run `solidctl` from the **SolidX project root** (must contain `solid-api/package.json` and `solid-ui/package.json`).
- Node + npm installed.

## Commands

### 1) setup-app

Sets up an already-bootstrapped SolidX project you've just cloned: installs dependencies, configures `.env`, verifies/creates the database, builds, seeds, and starts the dev servers — all in one command. This is the counterpart to `create-app` for a project that already exists rather than one being scaffolded from scratch.

Usage:

```bash
solidctl setup-app [options]
```

Options:

- `--no-start` Skip starting the dev servers after setup finishes
- `--no-interactive` Skip all prompts and use defaults / flags
- `--verbose` Show detailed `npm install` logs
- `--skip-install` / `--skip-build` / `--skip-seed` Skip that step
- `--force-env` Regenerate `.env` files even if they already exist
- `--db-client <client>`, `--db-host <host>`, `--db-port <port>`, `--db-name <name>`, `--db-username <username>`, `--db-password <password>`

Examples:

```bash
# from a freshly cloned SolidX project
solidctl setup-app

# non-interactive, e.g. in CI
solidctl setup-app --no-interactive --db-password "$DB_PASSWORD" --no-start
```

Notes:

- Project name and UI port are inferred from `solid-api/package.json` and `solid-ui/package.json` — you're only prompted for the database connection.
- If `solid-api/.env` already exists, it's left untouched. If a `solid-api/.env.example` exists, its values are carried over and only the gaps and the password are prompted for.
- Both `solid-api/package.json` and `solid-ui/package.json` must define a `solidx:dev` script; if either predates that script, setup fails fast and names the exact line to add.
- See [Environment variables](#environment-variables) below for what setup writes into `.env`.

---

### 2) build

Builds the Solid API, sets up a `solid` shim in `~/.solidctl/bin`, and makes the `solid` CLI available locally (and globally if a writable PATH dir is found).

Usage:

```bash
solidctl build
```

Example workflow:

```bash
# from your SolidX project root
solidctl build

# verify the shim works (build already does this internally)
solid --help
```

---

### 3) upgrade

Upgrades Solid dependencies used by both `solid-api` and `solid-ui`.

Usage:

```bash
solidctl upgrade [--dry-run]
```

Examples:

```bash
# run all upgrade commands using the latest beta release
solidctl upgrade

# upgrade to the latest alpha release
solidctl upgrade --alpha

# upgrade to the latest stable release
solidctl upgrade --stable

# preview the commands without executing
solidctl upgrade --dry-run
```

What it runs (in order):

- `npm upgrade @solidxai/core` in `solid-api`
- `npm upgrade @solidxai/code-builder` in `solid-api`
- `npm upgrade @solidxai/core-ui` in `solid-ui`
- `npm run postinstall` in `solid-ui`

---

### 4) local-upgrade

Installs local, checked-out Solid packages into your project by running `npm pack` on each repo and installing the resulting `.tgz` into the SolidX project.

Required environment variables:

- `SOLID_CORE_MODULE_PATH` (path to solid-core repo)
- `SOLID_UI_PATH` (path to solid-ui repo)
- `SOLID_CODE_BUILDER_PATH` (path to solid-code-builder repo)

Usage:

```bash
solidctl local-upgrade [--core] [--ui] [--code-builder]
```

Examples:

```bash
# upgrade all three packages (default when no flags passed)
export SOLID_CORE_MODULE_PATH=~/code/solid-core
export SOLID_UI_PATH=~/code/solid-ui
export SOLID_CODE_BUILDER_PATH=~/code/solid-code-builder
solidctl local-upgrade

# upgrade only solid-core
solidctl local-upgrade --core

# upgrade only solid-ui
solidctl local-upgrade --ui

# upgrade only solid-code-builder
solidctl local-upgrade --code-builder
```

Notes:

- Packages are packed in-place and copied into `solid-api/local_packages` or `solid-ui/local_packages` before installing.
- If you pass no flags, **all** packages are installed.

---

### 5) seed

Bootstraps SolidX metadata, settings, and the system user by running the `solid` CLI’s `seed` command inside `solid-api`.

Usage:

```bash
solidctl seed [-s|--seeder <seeder-name>] [-c|--conf <json-string>]
```

Options:

- `-s, --seeder` The seeder to run. Default: `ModuleMetadataSeederService`
- `-c, --conf` A JSON string passed through to the `solid seed` command
- `-v, --verbose` Show detailed Nest/Winston logs during seeding
- `--core` Seed `solid-core` metadata from `$SOLID_CORE_MODULE_PATH`. Core developers only; see "Core mode (`--core`)" below.

Examples:

```bash
# run the default seeder
solidctl seed

# pass a JSON config string
solidctl seed --conf "{\"modulesToSeed\": [\"onboarding\"]}"

```

---

### Core mode (`--core`)

For core developers. `--core` makes `solid-core` models and metadata use the local core repo, and generates code with the local code-builder.

Available on `seed`, `generate model` and `generate module`.

Requirements (checked before anything runs):
- `SOLID_CORE_MODULE_PATH` set to a valid core checkout (`package.json` name `@solidxai/core`).
- This project is the one the `solid` CLI points at. Run `solidctl build` here first.
- The installed `@solidxai/core` supports `--core`. Run `solidctl local-upgrade --core && solidctl build` first.
- The code-builder installed in this project is current (`solidctl local-upgrade --code-builder`).

Workflow for a `solid-core` model:

```bash
solidctl seed --core
solidctl generate model -n <model> --core
solidctl local-upgrade --core && solidctl build
```

Without `--core`, behaviour is unchanged.

### 6) start:dev

Runs the consuming-project API and UI, the standalone MCP server, and the AgentHub manager in one supervised terminal session.

Usage:

```bash
solidctl start:dev [--controls]
solidctl start:dev --api --ui
solidctl start:dev --agenthub-local --agenthub-port 9002 --agenthub-env AGENT_HUB_SEARXNG_AUTOSTART=1
```

What it runs by default:

- `npm run solidx:dev` in `solid-api`
- `npm run solidx:dev` in `solid-ui`
- standalone MCP server (`mcp-remote`)
- AgentHub manager (after the API port is listening)

Namespaced AgentHub flags: `--agenthub`, `--agenthub-port`, `--agenthub-host`, `--agenthub-local`, `--agenthub-log-level`, `--agenthub-env`. `solidctl start` does not start AgentHub. The legacy `solidctl agenthub` command prints migration guidance.

Interactive shortcuts with `--controls`:

- `a` restart API only
- `u` restart UI only
- `m` restart MCP
- `h` restart AgentHub
- `r` restart all
- `c` clear the terminal
- `q` quit

Notes:

- Must be run from the SolidX project root.
- Both `solid-api/package.json` and `solid-ui/package.json` must define `scripts.solidx:dev` when API or UI is selected.
- AgentHub requires `DATABASE_URL` and `SOLIDX_API_BASE_URL` (or `BASE_URL`). Runtime install failures are skipped with a warning when other services are running.
- By default, logs are printed without the pinned control footer.
- `--controls` enables the pinned control footer and keyboard shortcuts in interactive terminals.

---

### 7) migration

Runs datasource-specific TypeORM migrations from the SolidX project root.

Usage:

```bash
solidctl migration -d <datasource> -m <module> generate <MigrationName>
solidctl migration -d <datasource> run
solidctl migration -d <datasource> revert
```

Examples:

```bash
solidctl migration -d default -m mswipe-masters generate AddBankIfscIndexes
solidctl migration -d applications -m onboarding generate Added_PreApplication_Master
solidctl migration -d applications run
solidctl migration -d applications revert
```

Notes:

- `-d, --datasource` is required and maps to `solid-api/src/typeorm-<datasource>-datasource.ts`.
- `-m, --module` is required only for `generate`.
- Generated files are written under `solid-api/src/<module>/migrations/<datasource>/`.
- `run` and `revert` execute against the full datasource configuration, so they apply to all module migration folders wired into that datasource.

---

### 8) Development services

```bash
solidctl start:dev
solidctl start:dev --api --ui --agenthub --mcp
solidctl start:dev --ui --api --agenthub-local --mcp-local
solidctl start:dev --mcp-local --mcp-port 9100 --mcp-host 127.0.0.1
```

Select `--api`, `--ui`, `--agenthub` or `--mcp` to start only the selected
services. `--agenthub-local` and `--mcp-local` select local runtimes and
cannot be combined with the published selector for the same service.
MCP defaults to port 9000 and host 0.0.0.0. Legacy `agent` and `mcp` commands print migration guidance.

For the local AgentHub runtime, set `AGENT_HUB_RUNTIME_PATH` to the checkout
and select `--agenthub-local`. Configure the manager with `--agenthub-port`,
`--agenthub-host`, `--agenthub-log-level` and repeatable `--agenthub-env KEY=VALUE`.

```bash
solidctl start:dev --agenthub-local --agenthub-port 9002
solidctl start:dev --agenthub --agenthub-env AGENT_HUB_SEARXNG_AUTOSTART=1
```

For SearXNG status, logs, startup or shutdown, use `agenthub-runtime searxng`
with `status`, `logs`, `up` or `down` directly from the installed runtime
environment. Docker is required. Legacy `agenthub` invocations print guidance.

## Environment variables

Two `solid-api/.env` keys are worth knowing about if you're debugging `setup-app` or the MCP server:

- `SOLID_CORE_DB_TYPE` — `postgres`, `mysql`, or `mssql`. Written by `solidctl setup-app` from the database client you select. Read by `solidctl start:dev` to build the right `DATABASE_URL` scheme when one isn't already set. Defaults to `postgres` when absent, so existing PostgreSQL projects are unaffected.
- `DATABASE_URL` — written directly by `solidctl setup-app`. If absent, it's synthesized at runtime from the `DEFAULT_DATABASE_*` vars and `SOLID_CORE_DB_TYPE`.

---

## Common help

```bash
solidctl --help
solidctl <command> --help
```
