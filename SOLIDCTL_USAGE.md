# solidctl developer cheatsheet

**Package:** `@solidxai/solidctl` · **Reference version:** `0.1.53-beta.17` · **Updated:** 30 December 2026

This reference covers the commands registered by the current CLI, including the AgentHub/Ozzy workflow, layout-specific builds, test runner options and release tooling. The forwarded Solid CLI commands (`seed`, `info`, `test`) are documented against Solid Core `0.1.24-beta.11`. Their available options depend on the Core version built in your consuming project.

## Quick navigation

| Section | Commands |
| --- | --- |
| [CLI basics](#1-cli-basics) | `--help`, `--version`, `help` |
| [Project setup](#2-project-setup) | `create-app`, `setup-app`, `info` |
| [Run and supervise services](#3-run-and-supervise-services) | `start:dev`, `start` |
| [AgentHub, Ozzy and MCP](#4-agenthub-ozzy-and-mcp) | `agent start`, `upgrade`, `install`, `info`, `logs`, `searxng` |
| [Build and generate code](#5-build-and-generate-code) | `build`, `generate model`, `generate module`, `generate ui-module` |
| [Dependencies](#6-dependency-upgrades) | `upgrade`, `baseline`, `local-upgrade` |
| [Database and metadata](#7-database-and-metadata) | `seed`, `migration` |
| [Testing](#8-testing) | `test data`, `test run` |
| [Extension modules](#9-extension-module-packages) | `module export`, `module validate` |
| [Release engineering](#10-release-engineering) | `release` |
| [Legacy migration](#11-legacy-migration) | `legacy-migrate`, retired `mcp` and `agenthub` |
| [Environment reference](#12-environment-reference) | Database, AgentHub, local checkouts, tests and releases |
| [Common workflows](#13-common-workflows) | Copy-and-run sequences |

## 1. CLI basics

```bash
solidctl --version
solidctl --help
solidctl help start:dev
solidctl start:dev --help
solidctl agent --help
solidctl agent install --help
```

| Option | Meaning |
| --- | --- |
| `-V, --version` | Print CLI version |
| `-h, --help` | Print command help |
| `-v, --verbose` | Detailed logging where the command supports or forwards it |

Run project commands from the consuming project's root, containing `solid-api/package.json` and `solid-ui/package.json`. Use the parent directory for `create-app` and the package repository for `release`.

Node.js and npm are required. For a one-off invocation, use `npx @solidxai/solidctl@beta --help` or substitute the desired distribution tag. AgentHub also requires its Python runtime and appropriate database connectivity. Docker is needed for the local SearXNG container.

### CLI upgrades

```bash
npm install -g @solidxai/solidctl@latest
npm install -g @solidxai/solidctl@beta
npm install -g @solidxai/solidctl@alpha
```

The CLI checks its npm distribution tag before command actions (up to 10 seconds, no cross-invocation cache). It offers an upgrade on an interactive terminal if a newer version is available. Normal help/version output bypasses the check. The forwarding commands `seed`, `info` and `test` implement help through the underlying Solid CLI, so their `--help` can still execute the update check and require a built project.

## 2. Project setup

### Create a new application

`solidctl create-app [options]` scaffolds the NestJS API and React/Vite UI in a new project directory, checks or creates the database, installs dependencies, writes environment files, builds and seeds. Start the servers afterwards.

| Option | Description / default |
| --- | --- |
| `--name <name>` | Project name, `my-solid-app` |
| `--api-port <port>` | API port, `3000` |
| `--ui-port <port>` | UI port, `3001` |
| `--db-client <client>` | `PostgreSQL` (default), `MySQL`, `MSSQL` |
| `--db-host <host>` | Database host, `localhost` |
| `--db-port <port>` | PostgreSQL 5432, MySQL 3306, MSSQL 1433 |
| `--db-name <name>` | Database name, `solidx_app_db` |
| `--db-username <username>` | Database user, `solidx_app_user` |
| `--db-password <password>` | Database password (supply your own; development default is `strongpassword`) |
| `--db-synchronize <Yes\|No>` | Schema synchronization after bootstrap, `Yes` |
| `--db-exists <Yes\|No>` | Verify an existing DB (`Yes`, default), or create it (`No`) |
| `--beta` | Force beta SolidX packages in non-interactive setup |
| `--no-interactive` | Use flags/defaults instead of the setup questionnaire |
| `--verbose` | Detailed installation logs |

```bash
# Interactive setup from the parent directory
solidctl create-app

# Automated scaffolding (provide DB_PASSWORD securely beforehand)
solidctl create-app --no-interactive --name demo-app --beta \
  --api-port 3000 --ui-port 3001 --db-client PostgreSQL \
  --db-name demo_app --db-username demo_user --db-password "$DB_PASSWORD" \
  --db-exists No --db-synchronize No
cd demo-app
solidctl start:dev
```

Use the exact database-client spellings and `Yes`/`No` values shown above. The non-interactive creation flags supply the setup answers. The initial schema is synchronized for bootstrapping, then the requested synchronization setting is restored. Change the seeded development administrator credentials and keep generated environment secrets private.

### Set up an existing cloned project

`solidctl setup-app [options]` installs, configures, builds and seeds an existing project.

| Option | Description |
| --- | --- |
| `--no-start` | Finish without launching the supervisor |
| `--no-interactive` | Use defaults/flags without prompts |
| `--verbose` | Show installation logs |
| `--skip-install` | Skip npm installation in API and UI |
| `--skip-build` | Skip API build and CLI shim setup |
| `--skip-seed` | Skip seeding |
| `--force-env` | Regenerate existing environment files |
| `--db-client <client>` | PostgreSQL, MySQL or MSSQL (default PostgreSQL) |
| `--db-host <host>` | Database host, default localhost |
| `--db-port <port>` | Port for the selected DB engine |
| `--db-name <name>` | Database name, default `solidx_app_db` |
| `--db-username <username>` | Database user, default `solidx_app_user` |
| `--db-password <password>` | Database password |

```bash
# From the cloned repository
solidctl setup-app --no-start
solidctl start:dev

# CI or other non-interactive environment
solidctl setup-app --no-interactive --db-client PostgreSQL \
  --db-host localhost --db-name demo_app --db-username demo_user \
  --db-password "$DB_PASSWORD" --no-start

# Reuse installed packages, build and seed state
solidctl setup-app --skip-install --skip-build --skip-seed --no-start
```

Existing `.env` files are preserved unless `--force-env` is requested. The setup uses `.env.example` values when available, and infers the project name and UI port from the packages. Both packages need a `solidx:dev` script. Back up custom environment settings before regenerating them.

### Inspect the project

`solidctl info` reports package versions, enabled modules and datasources as JSON.

| Option | Description |
| --- | --- |
| `-d, --detailed` | Include the registry, settings, seeders, registered providers and controllers |

```bash
solidctl info
solidctl info --detailed
solidctl info --help
```

This forwards to the installed `solid info`. Review detailed output before sharing it, as it can contain project configuration.

## 3. Run and supervise services

### Development supervisor

`solidctl start:dev [options]` starts the API, UI and shared AgentHub manager by default. It runs `npm run solidx:dev` for the selected API/UI services.

| Option | Description / default |
| --- | --- |
| `--api` | Select API |
| `--ui` | Select UI |
| `--agent` | Select the published AgentHub manager |
| `--agent-local` | Select editable runtime at `AGENT_HUB_RUNTIME_PATH` |
| `--agent-port <port>` | Manager port, 9001 |
| `--agent-host <host>` | Manager bind host, `AGENT_HUB_MANAGER_BIND_HOST` or 127.0.0.1 |
| `--agent-log-level <level>` | CRITICAL, ERROR, WARNING, INFO, DEBUG |
| `--agent-env <KEY=VALUE>` | Repeatable runtime environment overrides |
| `--controls` | Interactive controls and pinned footer (default on TTYs) |
| `--plain` | Merged logs without interactive controls |

With explicit service selectors, only the selected services start. Combine selectors as needed. `--agent` and `--agent-local` are mutually exclusive.

```bash
solidctl start:dev                         # API + UI + AgentHub
solidctl start:dev --api
solidctl start:dev --api --ui
solidctl start:dev --agent                 # Shared manager only
solidctl start:dev --api --ui --agent-local
solidctl start:dev --agent --agent-port 9002 --agent-log-level DEBUG
solidctl start:dev --agent --agent-env AGENT_HUB_SEARXNG_AUTOSTART=1
solidctl start:dev --plain
```

When the API is selected, AgentHub waits for its port to listen. The manager requires database and SolidX API configuration (see section 12). Runtime setup failure may be skipped when other services can still run. Missing required AgentHub configuration is a hard error.

The old `--agenthub*` and `--mcp*` flags are removed. See section 11 for replacements.

### Production supervisor

`solidctl start [options]` runs the built API (`npm run start:prod`), serves the built UI (`npm run preview`) and starts the shared AgentHub manager. It accepts the same options as `start:dev`, with the same AgentHub startup behavior.

Build first, and again after every code change. `start` does not compile, and exits with instructions if a selected build is missing. The UI stays on its `dev` script's port (default 5173), and startup fails if that port is taken. Set `ENV` in `solid-api/.env`; `start` does not change it.

```bash
solidctl build
solidctl build --ui-only
solidctl start                             # API + UI + AgentHub
solidctl start --api --ui
solidctl start --api --agent
solidctl start --api --plain
```

`start` no longer launches the standalone MCP runtime (port 9000), and `--mcp` is removed. AgentHub provides the agent MCP endpoints on the manager port.

### Interactive keyboard shortcuts

| Key | Action |
| --- | --- |
| `a` | Restart API |
| `u` | Restart UI |
| `h` | Restart AgentHub |
| `r` | Restart all selected services |
| `c` | Clear terminal |
| `d` | Open API documentation in browser |
| `o` | Open UI in browser |
| `q` / Ctrl+C | Stop supervised processes |

## 4. AgentHub, Ozzy and MCP

Ozzy (`ozzy`) is the renamed built-in SolidX Native agent. An updated runtime seeds it at manager startup and migrates the old built-in record in place. The shared manager dynamically exposes active agents through MCP. Every agent can have its own endpoint, with the agent name or numeric ID in the URL.

```text
http://127.0.0.1:9001/mcp/agents/ozzy
http://127.0.0.1:9001/mcp/agents/42
```

Use the updated runtime for name-based URLs and the new operational endpoints. With the MCP-default change in the runtime's 0.1.9b2 code, `AGENT_HUB_MCP_ENABLED` defaults to true. The bridge still requires `APP_ENCRYPTION_KEY`. Older runtime versions can require explicitly setting the flag to true. Agent access remains subject to status, authentication and role checks.

### Start the manager independently

`solidctl agent start [options]` — Start the shared AgentHub runtime manager.

| Option | Equivalent on `start:dev` | Description |
| --- | --- | --- |
| `-p, --port <port>` | `--agent-port` | Default 9001 |
| `-H, --host <host>` | `--agent-host` | Bind host, defaults to environment or loopback |
| `--local` | `--agent-local` | Editable local runtime |
| `-l, --log-level <level>` | `--agent-log-level` | CRITICAL, ERROR, WARNING, INFO, DEBUG |
| `--env <KEY=VALUE>` | `--agent-env` | Repeatable overrides |
| `--plain` | `--plain` | Disable terminal controls |

```bash
solidctl agent start
solidctl agent start --local --port 9002 --log-level DEBUG
solidctl agent start --env AGENT_HUB_MCP_ENABLED=true
solidctl agent start --env AGENT_HUB_SEARXNG_AUTOSTART=1
solidctl agent start --host 127.0.0.1 --plain
```

The manager starts for all configured agents. There are no agent selectors on this command. Its own interactive keys are `q` quit, `c` clear and `r` restart. Use one manager startup method per project/port.

### Upgrade the runtime

`solidctl agent upgrade` installs the latest AgentHub runtime in `~/.solidx/agenthub-venv`, creating it if it is missing. It never prompts, so it is safe in deploy scripts, and exits 1 if the upgrade fails. A beta solidctl installs the latest beta; a stable one installs the latest stable release. The runtime is shared by all projects on the machine. Restart AgentHub afterwards. Checkouts used with `--local` are not changed. `solidctl upgrade` does not upgrade the runtime: it only covers a project's npm packages.

```bash
solidctl agent upgrade
```

### Select an agent and connection

The following options are shared by `agent install`, `agent info` and `agent logs`.

| Option | Description |
| --- | --- |
| `--agent-name <name>` | Unique name, defaults to `ozzy` |
| `--agent-id <id>` | Positive database ID, mutually exclusive with name |
| `--manager-url <url>` | Manager HTTP(S) base URL |
| `--api-key <key>` | SolidX API key |
| `--project <name>` | Kebab-case project name for saved-key lookup and MCP entry naming |

Manager URL precedence is the flag, `AGENT_HUB_URL`, `AGENT_HUB_MCP_PUBLIC_URL`, `AGENT_HUB_MANAGER_URL`, then `http://127.0.0.1:$AGENT_HUB_MANAGER_PORT` (port 9001 if unset). API key precedence is the flag, `AGENT_HUB_API_KEY`, `SOLIDX_API_KEY`, then the project's saved key in `~/.solidx/<project>/mcp.json`.

Prefer environment or existing saved credentials to placing keys directly in shell history. The manager must be running and the relevant API key must have access.

### Register MCP clients

`solidctl agent install [options]` writes an agent's MCP connection into supported local harness configurations. The shared options above also apply.

| Additional option | Description |
| --- | --- |
| `--clients <list>` | Comma-separated selection of `codex,claude-code,claude-desktop,cursor` |
| `--agents <list>` | Compatibility alias for `--clients` |
| `--name <server>` | Override server entry name |
| `--dry-run` | Preview configuration changes |
| `--force` | Rewrite even when the entry is unchanged |

```bash
solidctl agent install --dry-run
solidctl agent install
solidctl agent install --clients codex,claude-code
solidctl agent install --agent-name reviewer --clients cursor
solidctl agent install --agent-id 42 --name reviewer-mcp
solidctl agent install --manager-url http://127.0.0.1:9002 --project demo-app
```

Default entry name: `solidx-<project>-<agent>-agent`. With no client selector, detected supported clients are considered. Installing Ozzy removes the consuming project's legacy standalone MCP entries. Other agent installations do not trigger that migration.

Only one project is active at a time. `agent install`, `agent start`, `start:dev` and `start` (once AgentHub is ready) switch off the local SolidX entries of every other project, and switch this project's installed agents back on. Codex entries get `enabled = false`; other clients have no such switch, so their entries move to `~/.solidx/mcp-registry.json` and return when that project starts. Servers that are not SolidX, remote servers, and agents installed under a custom `--name` by an older solidctl are left alone. Starting a project never installs an agent that was not installed before. Reload or restart affected clients after installation.

### Inspect agent health

`solidctl agent info [options]` uses the shared connection options and `--json` for structured output. It reports configured runner (local/Docker/ECS), status, worker process URLs, health, sessions, jobs, capacity, model/tool/skill configuration and restart requirements. Admin access is required.

```bash
solidctl agent info
solidctl agent info --agent-name reviewer
solidctl agent info --agent-id 42 --json
```

This is a read-only operation and does not start a worker.

### Read worker logs

`solidctl agent logs [options]` uses the shared connection options plus the following.

| Option | Description |
| --- | --- |
| `--tail [lines]` | Last N lines per process, default 100, range 1–10000; append `f` to follow |
| `-f, --follow` | Follow new logs until Ctrl+C |

```bash
solidctl agent logs
solidctl agent logs --tail 1000
solidctl agent logs --tail 100f
solidctl agent logs --agent-name reviewer --tail 500 --follow
```

Admin access is required. Local logs are retained for newly launched workers under `~/.agenthub/logs` by default. Docker logs require the container to remain available. ECS logs require the awslogs driver, CloudWatch access and available task metadata. Existing local workers may need restarting before retained logs are available.

### Manage SearXNG

`solidctl agent searxng <up|down|status|logs> [options]` operates the local search container. Docker must be available.

| Subcommand | Purpose | Additional option |
| --- | --- | --- |
| `up` | Start and wait for health | `--wait <seconds>`, default 60, 0 skips waiting |
| `down` | Remove container, preserve settings | — |
| `status` | Report health and exit nonzero if unhealthy | — |
| `logs` | Show recent container logs | `--tail <lines>`, default 100 |

All four accept `--local` and repeatable `--env <KEY=VALUE>`.

```bash
solidctl agent searxng up --wait 90
solidctl agent searxng status
solidctl agent searxng logs --tail 200
solidctl agent searxng down
solidctl agent searxng up --local
```

SearXNG is the default web-search provider. Automatic container startup is opt-in.

```bash
solidctl start:dev --agent --agent-env AGENT_HUB_SEARXNG_AUTOSTART=1
```

## 5. Build and generate code

### Build API / UI / individual layouts

`solidctl build [options]` builds the API by default, installs/updates the `solid` CLI shim under `~/.solidctl/bin`, and points it to this project's `solid-api/dist/main-cli.js`. Rebuild when switching projects so the shim targets the intended project.

| Option | Description |
| --- | --- |
| `--ui-only` | Build UI only; skip API and shim setup |
| `--layout <id>` | Select a registered named UI layout; requires `--ui-only` |
| `--out-dir <path>` | UI build output relative to solid-ui; requires `--ui-only` |

```bash
solidctl build
solid --help
solidctl build --ui-only
solidctl build --ui-only --out-dir dist/full-app
solidctl build --ui-only --layout merchant-app --out-dir dist/merchant-app-only
```

For a full build, run both API and UI build commands. A layout build sets `VITE_SOLIDX_LAYOUT`, requires a kebab-case named layout registered through the supported SolidX UI runtime wiring, and validates the requested ID. Migrate older bespoke routes from `extraRoutes` into named layouts first. This targets routes, with no guarantee that unrelated source code is removed from the compiled bundle.

### Generate metadata-driven code

| Command | Required option | Additional options |
| --- | --- | --- |
| `generate model` | `-n, --name <modelName>` (metadata singularName) | `-d, --dryRun`, `--core` |
| `generate module` | `-n, --name <moduleName>` | `-d, --dryRun`, `--core` |
| `generate ui-module` | `-n, --name <moduleName>` | — |

```bash
solidctl generate model --name customer
solidctl generate model -n customer -d
solidctl generate module --name onboarding
solidctl generate ui-module --name onboarding
```

Model generation refreshes a model and its related models. Module generation refreshes all its models and normally generates the UI module scaffold. UI-only scaffold generation needs no database connection. The backend-generation option is spelled `--dryRun` (camel case). Module generation can still invoke its UI scaffolder after the backend dry run, so inspect your source tree afterwards.

### Core contributor mode

Use `--core` on `seed`, `generate model` and `generate module` to work with the local Solid Core source.

```bash
export SOLID_CORE_MODULE_PATH="$HOME/Code/javascript/solid-core-module"
# Configure the other local-upgrade paths from section 6 as well.
solidctl local-upgrade --core --code-builder
solidctl build
solidctl seed --core
solidctl generate model --name agentRegistry --core
solidctl generate module --name solid-core --core
```

The local Core checkout must be valid, the consuming project must have a compatible built Core and code-builder, and the `solid` shim must point at this project. Reinstall the modified local Core and rebuild the consuming project to test generated changes.

## 6. Dependency upgrades

### Upgrade from npm

`solidctl upgrade [options]` upgrades the consuming project's SolidX dependencies. All three packages are selected when no package-selector flags are provided.

| Option | Description |
| --- | --- |
| `--core` | API package `@solidxai/core` |
| `--ui` | UI package `@solidxai/core-ui`; also runs UI postinstall |
| `--code-builder` | API package `@solidxai/code-builder` |
| `--dry-run` | Preview without removing/installing dependencies |
| `--stable` | Stable/range-based npm upgrade |
| `--alpha` | Alpha dist-tag |
| `--tag <tag>` | Explicit dist-tag (e.g. rc); default beta |

```bash
solidctl upgrade
solidctl upgrade --core --ui
solidctl upgrade --stable
solidctl upgrade --alpha
solidctl upgrade --tag rc --code-builder
solidctl upgrade --dry-run
solidctl build
```

The default beta channel installs the npm beta tag. `--stable` uses `npm upgrade` (subject to package ranges) and takes precedence over other channel flags. Without dry run, the command first asks npm whether the new versions can be installed in every selected folder. If not, it stops with exit code 1 and changes nothing. Otherwise it removes affected lockfiles and installed `@solidxai` directories and reinstalls. A failed install also exits with code 1. Review resulting dependency versions and lockfile changes.

`upgrade` only changes the SolidX packages. If npm reports a conflict, the project's own dependencies are usually behind: see `baseline`.

### Bring a project up to the current boilerplate

`solidctl baseline` updates projects made by an older `create-app`: their dependencies, config and boilerplate files. Each change is a numbered baseline. New ones arrive with new solidctl versions.

| Command | Description |
| --- | --- |
| `baseline status [--details] [--json]` | Which baselines the project has and which it still needs. Changes nothing |
| `baseline apply [--dry-run]` | Apply the missing ones and reinstall. Does not commit |
| `baseline apply --target <n>` | Stop at baseline `n` |
| `baseline apply --only <n,n>` | Only these, including ones skipped earlier |
| `baseline apply --no-install` | Change the files but do not reinstall |
| `baseline apply --allow-dirty` | Run with uncommitted changes |
| `baseline verify` | Check the installed project, including `npm audit` |
| `baseline skip <n,n> --reason <text>` | Record that the project does not take it, or did it by hand |

```bash
solidctl baseline status
solidctl baseline apply --dry-run
solidctl baseline apply
solidctl build
solidctl baseline verify
git diff
```

- `apply` needs a clean git tree, so every change can be reviewed and undone.
- It stops before changing anything if a person has to fix something first, and says what. Customised files are merged, or left alone when they conflict.
- It deletes and recreates `node_modules` and `package-lock.json` in the folders it changes.
- Commit `solidx-baseline.json`: it records what was applied and skipped.
- Baseline 9 needs Node 22.22 or newer. If you run it on an older Node but the project runs on a newer one, pass that version: `--node-version 22.23.5`.

To add a baseline, see [docs/BASELINE_MUTATIONS.md](docs/BASELINE_MUTATIONS.md).

### Use local SolidX repositories

`solidctl local-upgrade [options]` packs local packages into tarballs, copies them into the consuming project and installs them.

| Option | Description |
| --- | --- |
| `--core` | Install local Core |
| `--ui` | Install local Core UI |
| `--code-builder` | Install local code-builder |
| `--npm-logs` | Display npm logs |

Configure all three environment variables (the command checks them before selection).

```bash
export SOLID_CORE_MODULE_PATH="$HOME/Code/javascript/solid-core-module"
export SOLID_UI_PATH="$HOME/Code/javascript/solid-core-ui"
export SOLID_CODE_BUILDER_PATH="$HOME/Code/javascript/solid-code-builder"

solidctl local-upgrade                     # All three
solidctl local-upgrade --core
solidctl local-upgrade --ui --npm-logs
solidctl local-upgrade --code-builder
solidctl build
```

Local tarballs are stored under `solid-api/local_packages` or `solid-ui/local_packages`. This installs packaged snapshots; rerun it after modifying the source.

## 7. Database and metadata

### Seed metadata and data

`solidctl seed [options]` forwards to the built Solid CLI in `solid-api`. These options reflect the referenced Core version.

| Option | Description |
| --- | --- |
| `-s, --seeder [name]` | Seeder service, default `ModuleMetadataSeederService` |
| `-m, --modules-to-seed [names]` | Comma-separated modules; default seeder behaviour when omitted |
| `--prune` | Prune metadata absent from the JSON |
| `--skip-hooks` | Skip pre/post-seed lifecycle hooks |
| `-v, --verbose` | Detailed seeding logs |
| `--core` | Seed local Solid Core metadata (solidctl-specific wrapper option) |

```bash
solidctl seed
solidctl seed --modules-to-seed onboarding
solidctl seed -m onboarding,operations --verbose
solidctl seed --seeder ModuleMetadataSeederService
solidctl seed --core
# Verify that removed metadata should be deleted before running:
solidctl seed --modules-to-seed onboarding --prune
```

Build before using the Solid CLI shim. Old examples that pass JSON through `--conf` do not match the referenced Core version. The prune option can remove metadata; confirm the selected database and modules first.

### TypeORM migrations

`solidctl migration <generate|run|revert> [migrationName] [options]`

| Option | Description |
| --- | --- |
| `-d, --datasource <name>` | Required; maps to `solid-api/src/typeorm-<name>-datasource.ts` |
| `-m, --module <name>` | Required for generation |

```bash
solidctl migration generate AddCustomerIndexes --datasource default --module onboarding
solidctl migration run -d default
solidctl migration revert -d default
```

Generated migrations go under `solid-api/src/<module>/migrations/<datasource>/`. The module must have entity files. Run and revert act on the configured datasource and may affect multiple modules; revert rolls back the last migration. Review generated scripts and back up the target database as appropriate.

## 8. Testing

`solidctl test` is a forwarding command to the consuming project's built `solid test`. The options in this section are from the referenced Solid Core version. Run `solidctl test run --help` / `solidctl test data --help` from a built project for its exact supported flags.

### Test data and isolated databases

`solidctl test data [options]` requires exactly one operation.

| Option | Description |
| --- | --- |
| `--setup` | Create test datasource environment file and manifest |
| `--load` | Load data from metadata `testing.data` sections |
| `--unlink` | Remove loaded test data in reverse order |
| `--teardown` | Delete test environment/manifest and drop test databases |
| `--modules-to-test [names]` | Comma-separated modules for load/unlink; omitted means all |

```bash
solidctl test data --setup
solidctl test data --load --modules-to-test onboarding,operations
solidctl test data --unlink --modules-to-test onboarding
solidctl test data --teardown
```

Verify the environment targets the intended test datasources before loading or removing data. Teardown drops test databases.

### Execute metadata-defined scenarios

`solidctl test run [module] [options]` resolves the module's metadata and executes its `testing.scenarios`. Select the module using the positional name or `--module`.

| Option | Description / default |
| --- | --- |
| `-m, --module [name]` | Module to test |
| `--scenario-ids [ids]` | Comma-separated scenario IDs |
| `--include-tags [tags]` | Scenarios must include all listed tags |
| `--skip-scenario-ids [ids]` | Comma-separated exclusions |
| `--reporter [name]` | `console` (only supported reporter option) |
| `--list-specs [true\|false]` | List registered specs and exit |
| `--print-api-logs [true\|false]` | Log full API requests/responses, default false |
| `--fail-fast [true\|false]` | Stop on first failed scenario, default true |
| `--api-base-url [url]` | Defaults to `BASE_URL` |
| `--ui-base-url [url]` | Defaults to `FRONTEND_BASE_URL` |
| `--headless [true\|false]` | Browser headless, default true |
| `--ui-timeout-ms [number]` | UI action timeout; env, setting, then 30000 ms |
| `--ui-navigation-timeout-ms [number]` | Navigation timeout; env, setting, then UI action timeout |
| `--timeout-ms [number]` | Default scenario timeout |
| `--retries [number]` | Default scenario retries |
| `--run-name [name]` | Run identifier for webhook reporting |
| `--no-progress` | Disable interactive progress footer |

```bash
solidctl test run --module onboarding
solidctl test run -m onboarding --scenario-ids create-customer,update-customer
solidctl test run -m onboarding --include-tags smoke --fail-fast false
solidctl test run -m onboarding --skip-scenario-ids slow-import
solidctl test run -m onboarding --list-specs
solidctl test run -m onboarding --headless false --ui-timeout-ms 45000
solidctl test run -m onboarding --api-base-url http://localhost:3000 \
  --ui-base-url http://localhost:3001 --retries 1 --no-progress
```

Use a running API/UI against the intended test environment when scenarios require them. Replace the module, scenario IDs and tags with those defined in your metadata. Avoid sharing full API logs containing credentials or personal data. The published scenario definitions and available browser/mobile adapters depend on the installed Core.

## 9. Extension module packages

### Export a module

`solidctl module export [module-name] [options]` creates and validates a `.sldx` archive. If the module name is omitted, it uses the configured publish module name. It prints the output path and SHA-256 checksum.

| Option | Description |
| --- | --- |
| `-v, --module-version <version>` | Defaults to the project root's package version |
| `-o, --output <path>` | Archive destination |

```bash
solidctl module export onboarding
solidctl module export onboarding --module-version 1.2.0 \
  --output dist/onboarding-v1.2.0.sldx
```

### Validate a module archive

`solidctl module validate <file> [options]` checks archive structure and checksums and optionally checks its identity.

| Option | Description |
| --- | --- |
| `-n, --module-name <name>` | Expected module name |
| `-v, --module-version <version>` | Expected module version |

```bash
solidctl module validate dist/onboarding-v1.2.0.sldx
solidctl module validate dist/onboarding-v1.2.0.sldx \
  --module-name onboarding --module-version 1.2.0
```

Configured SolidX extension projects can also use `solidctl release` for releases. No `solidctl module import` command is registered in this CLI version.

## 10. Release engineering

`solidctl release [version-type] [options]` manages package releases, changelog, Git version tags and publishing according to the recognized project type. Run from the repository being released. The standard paths recognize solidctl, Solid Core, Core UI, code-builder, library-management and configured SolidX extension modules.

| Version type | Behaviour |
| --- | --- |
| `patch` (default) | Next patch; promotes a prerelease to its stable base |
| `minor` | Next minor |
| `major` | Next major |
| `prerelease`, `preminor`, `premajor` | Prerelease versions; use with `--preid` |

| Option | Description |
| --- | --- |
| `--preid <id>` | Prerelease identifier (alpha, beta, rc) |
| `--dry-run` | Preview release flow |
| `--force` | Override branch checks |
| `--skip-tests` | Skip local release validation |
| `--headless` | Run release UI validation headlessly (default headed) |
| `--tests-only` | Run validation only |
| `--no-merge` | Skip stable-release reverse merge to dev |
| `--from <ref>` | Cut stable release from branch/tag/SHA instead of HEAD |
| `--from-dev` | Shorthand for the configured dev branch |
| `--main-branch <name>` | Override main branch name |
| `--dev-branch <name>` | Override dev branch name |
| `--enhance-changelog` | AI-enhanced changelog using `SOLIDCTL_AI_CMD` |

```bash
# On dev: preview and release a beta
solidctl release --preid beta --dry-run
solidctl release --preid beta

# Start a new minor alpha series
solidctl release minor --preid alpha

# Release candidate
solidctl release --preid rc

# On main: stable release
solidctl release --dry-run
solidctl release
solidctl release minor
solidctl release major

# On main: release a specifically tested source ref (stable only)
solidctl release --from-dev --dry-run
solidctl release --from v0.1.13-beta.21 --dry-run

# Validation only (for supported release projects)
solidctl release --tests-only
solidctl release --tests-only --headless
```

Default branches are `dev` for prereleases and `main` for stable releases. If the current version is `0.1.53-beta.17`, another beta normally becomes `0.1.53-beta.18`. Stable promotion normally results in `0.1.53` if this is the version line being promoted. `--from` and `--from-dev` are stable-only flows. Promoting an older source ref can also move dev to a new prerelease line and deprecate stranded prereleases.

For Core and Core UI releases, the local validation flow uses the project configured via `SOLIDX_RELEASE_TEST_CONSUMING_PRJ_PATH` (or prompts for it). It installs local packages, builds, sets up test datasources, seeds, starts API/UI, runs the configured Test Hub release validation, stops services and tears down the databases. Core checks the `api-all-flows` tag, Core UI the `ui-all-flows` tag. `--tests-only` and `--skip-tests` are mutually exclusive.

Branch defaults and reverse merge can be configured through the publish settings in `package.json` or `solidctl.config.json`. Extension-module projects use their own package configuration and validation commands. The release path depends on project type, so review dry-run output and confirm branch, working tree, credentials and target registry before the real release.

**AgentHub Python releases:** `agent-hub-runtime` has its own release procedure and PyPI workflow. It is outside the supported `solidctl release` package types.

## 11. Legacy migration

### Rename historical npm packages and imports

`solidctl legacy-migrate [options]` migrates `@solidstarters/*` package usage to `@solidxai/*`, updates imports and verifies the build.

| Option | Description |
| --- | --- |
| `--dry-run` | Show changes without executing them |
| `--skip-verify` | Skip final build verification |

```bash
solidctl legacy-migrate --dry-run
solidctl legacy-migrate
```

Review the migration diff before committing.

### Retired runtime commands and development flags

`solidctl mcp [args...]` and `solidctl agenthub [args...]` now print migration guidance and are hidden from `solidctl --help`. They do not launch the old runtime or install MCP entries. Use these replacements.

| Prior invocation | Current invocation |
| --- | --- |
| `solidctl mcp install` | `solidctl agent install` |
| `solidctl agenthub start` | `solidctl agent start` |
| `solidctl agenthub searxng status` | `solidctl agent searxng status` |
| `solidctl start:dev --agenthub` | `solidctl start:dev --agent` |
| `--agenthub-local` | `--agent-local` |
| `--agenthub-port` | `--agent-port` |
| `--agenthub-host` | `--agent-host` |
| `--agenthub-log-level` | `--agent-log-level` |
| `--agenthub-env` | `--agent-env` |
| `start:dev --mcp` | `start:dev --agent` then `agent install` |
| `start --mcp` | `start --agent` then `agent install` |
| `start:dev --mcp-local` | `start:dev --agent-local` then `agent install` |
| `start:dev --mcp-port`, `--mcp-host` | `--agent-port`, `--agent-host` for manager listener |

The old development flags are no longer accepted. The name change applies to CLI flags; existing `AGENT_HUB_*` environment variables keep their names.

## 12. Environment reference

Set project/runtime configuration in the appropriate shell or environment file. The manager launch helpers load the project's `.env` and `solid-api/.env`, preserving existing shell values. Explicit `--env`/`--agent-env` assignments override them. Manager host/log-level flags take precedence over corresponding environment settings.

| Variable | Purpose |
| --- | --- |
| `DATABASE_URL` | Database connection URL for AgentHub; derived from DEFAULT_DATABASE_* when absent |
| `SOLID_CORE_DB_TYPE` | Database driver: postgres, mysql or mssql |
| `DEFAULT_DATABASE_HOST`, `DEFAULT_DATABASE_PORT`, `DEFAULT_DATABASE_NAME`, `DEFAULT_DATABASE_USER`, `DEFAULT_DATABASE_PASSWORD` | Individual SolidX database settings |
| `SOLIDX_API_BASE_URL` / `BASE_URL` | SolidX API base URL required by AgentHub; BASE_URL is a fallback |
| `APP_ENCRYPTION_KEY` | Shared SolidX encryption key required for the MCP bridge |
| `AGENT_HUB_RUNTIME_PATH` | Local runtime source checkout for `--agent-local` / `--local` |
| `AGENT_HUB_MCP_ENABLED` | Enable MCP bridge; runtime 0.1.9b2 code defaults to true |
| `AGENT_HUB_MANAGER_BIND_HOST` | Manager bind host, default loopback |
| `AGENT_HUB_MANAGER_PORT` | Manager port used for runtime/client connection; CLI launch uses the selected port |
| `AGENT_HUB_MCP_PUBLIC_URL` | Advertised MCP base URL for clients/workers |
| `AGENT_HUB_URL`, `AGENT_HUB_MANAGER_URL` | Manager URL fallbacks for agent client commands |
| `AGENT_HUB_MCP_ALLOWED_HOSTS`, `AGENT_HUB_MCP_ALLOWED_ORIGINS` | MCP host/origin restrictions; configure for remote access |
| `AGENT_HUB_API_KEY`, `SOLIDX_API_KEY` | API-key fallbacks for install/info/logs |
| `AGENT_HUB_LOG_LEVEL` | Runtime log level |
| `AGENT_HUB_LOG_DIR` | Worker log directory |
| `AGENT_HUB_SEARXNG_AUTOSTART` | Set to 1 to opt into search-container autostart |
| `SOLID_CORE_MODULE_PATH` | Local Core repository |
| `SOLID_UI_PATH` | Local Core UI repository |
| `SOLID_CODE_BUILDER_PATH` | Local code-builder repository |
| `VITE_SOLIDX_LAYOUT` | Layout selection passed by targeted UI builds |
| `FRONTEND_BASE_URL` | Test UI base URL |
| `UI_TIMEOUT_MS`, `UI_NAVIGATION_TIMEOUT_MS` | Test timeout fallbacks |
| `SOLIDCTL_WEBHOOK_URL` | Switch test reporting to an optional webhook |
| `SOLIDX_RELEASE_TEST_CONSUMING_PRJ_PATH` | Core/Core UI release validation project |
| `SOLIDCTL_AI_CMD` | AI CLI used when enhancing changelogs |

For example, use the existing project encryption key and configure local runtime development with:

```bash
export AGENT_HUB_RUNTIME_PATH="$HOME/Code/javascript/agent-hub-runtime"
solidctl start:dev --agent-local --agent-port 9002 \
  --agent-env AGENT_HUB_SEARXNG_AUTOSTART=1
# In another terminal:
solidctl agent info --manager-url http://127.0.0.1:9002
```

Keep credentials and encryption keys out of version control. For remote MCP access, configure an appropriate public URL, host/origin restrictions, authentication and secure transport.

## 13. Common workflows

### Clone a project, start it, and connect Ozzy

```bash
solidctl setup-app --no-start
solidctl start:dev
# In another terminal:
solidctl agent install --dry-run
solidctl agent install
solidctl agent info
solidctl agent logs --tail 100f
```

### Pull framework dependencies and regenerate application code

```bash
solidctl upgrade --dry-run
solidctl upgrade
solidctl build
solidctl seed --modules-to-seed onboarding
solidctl generate module --name onboarding
solidctl build
solidctl start:dev --api --ui
```

### Develop against local framework/runtime source

```bash
# Set the local repository environment variables in section 12.
solidctl local-upgrade
solidctl build
solidctl start:dev --api --ui --agent-local
```

### Ship a bespoke UI

```bash
solidctl build --ui-only --layout merchant-app --out-dir dist/merchant-app-only
# Deploy solid-ui/dist/merchant-app-only with SPA route fallback on the web server.
```

### Validate before releasing a Core beta

```bash
export SOLIDX_RELEASE_TEST_CONSUMING_PRJ_PATH="/path/to/release-test-project"
solidctl release --tests-only --headless
solidctl release --preid beta --dry-run
# After validation, from dev:
solidctl release --preid beta
```

---

**Reference sources:** `src/main.ts`, the registered command files in `src/commands/`, CLI help from a fresh local build, and the checked-out Solid Core command implementations. Example module names, IDs, ports and repository paths are illustrative. The current checkout's behaviour is documented, including compatibility details that may differ from older installed CLI versions. No operational commands, migrations or releases were executed to produce this guide.
