# Changelog

## [0.1.53-beta.20] - 2027-01-02

### Added

- add agent upgrade command to upgrade the AgentHub runtime

## [0.1.53-beta.19] - 2027-01-02

### Added

- add template ledger and boilerplate validation

## [0.1.53-beta.18] - 2026-12-31

### Added

- enhance agent activation and management, ensuring only active project's agents are enabled

### Other

- Refactor code structure for improved readability and maintainability

## [0.1.53-beta.17] - 2026-12-29

### Added

- update start:dev command to use new AgentHub flags and remove MCP supervision

## [0.1.53-beta.16] - 2026-12-29

### Added

- implement Ozzy migration and legacy cleanup for agent installations

## [0.1.53-beta.16] - 2026-12-29

### Added

- implement Ozzy migration and legacy cleanup for agent installations

## [0.1.53-beta.15] - 2026-12-29

### Added

- add agent command functionality and tests

## [Unreleased]

### Added

- `solidctl baseline` (`status`, `apply`, `verify`, `skip`) brings projects made by an older `create-app` up to the current dependencies and boilerplate. Baselines 1-9 are the UI upgrades from `verify-security-release.mjs`, 10 is the API security upgrade. New projects get a `solidx-baseline.json`.
- `solidctl release` runs a project's `release:check` script, if it has one, before it commits or publishes anything. For solidctl it fails when `templates/` changed without a baseline.

### Changed

- `solidctl upgrade` checks that npm can install the new versions before it deletes anything, and exits with an error instead of reporting success when an install fails. A missing tag is now an error too, not a skipped step.
- `solidctl start` is now a production mode: it runs the built API (`start:prod`) and serves the built UI (`preview`) instead of `nest start` and the Vite dev server. Run `solidctl build` and `solidctl build --ui-only` first.
- `setup-app` no longer starts the legacy standalone MCP runtime alongside AgentHub.
- `solidctl start` supervises AgentHub instead of the legacy standalone MCP runtime, with the same `--agent*` flags and behavior as `start:dev`. Its `--mcp` flag is removed.
- Hide the retired `mcp` and `agenthub` commands from `solidctl --help`. They still print migration guidance.
- Only the current project's SolidX MCP entries stay active. `agent install`, `agent start` and `start:dev` switch off the local entries of all other projects, agents included, and restore them when their project starts again.
- Rename `start:dev` AgentHub flags to `--agent`, `--agent-port`, `--agent-host`, `--agent-local`, `--agent-log-level` and `--agent-env`. These map to the settings on `solidctl agent start`.

- Remove standalone MCP supervision and its flags from `solidctl start:dev`. AgentHub provides the agent MCP endpoints.

### Changed

- `solidctl agent install` migrates the consuming project's legacy MCP registrations only when installing Ozzy (resolved agent name `ozzy`, including ID selection). Other agents do not run legacy cleanup. Ozzy migration replaces the old URL across Codex, Claude Code, Claude Desktop and Cursor. It removes default/custom legacy entries and Codex child tables, retires archived copies, preserves other projects and AgentHub registrations, and supports dry-run previews and existing backup/rollback behavior.

### Added

- `solidctl agent start` starts the shared AgentHub runtime manager with the retained port/host/local/log-level/env/plain options and foreground controls. Agent selectors are rejected. SearXNG up/down/status/logs commands are available under `solidctl agent searxng`; `agenthub` remains retired. Runtime settings supplied via `--env` are validated after overrides, and default MCP/worker callback URLs follow the selected manager port.

- `solidctl agent install`, `info`, and `logs`, selecting AgentHub agents by ID or unique name and defaulting to Ozzy. Agent MCP entries coexist with each other and standalone project registrations. Log tails accept `100f` or `--follow`; operational summaries include runner configuration, process URLs, health and session counts.

## [0.1.53-beta.14] - 2026-12-26

### Changed

- update AgentHub commands and improve legacy runtime guidance

## [0.1.53-beta.13] - 2026-12-26

### Changed

- remove agent and MCP command implementations, introduce legacy runtime guidance

## [0.1.53-beta.12] - 2026-12-26

## [0.1.53-beta.11] - 2026-12-25

### Added

- add layout-targeted UI build options and validation

## [0.1.53-beta.10] - 2026-12-17

## [0.1.53-beta.9] - 2026-12-16

### Other

- 4d react-router 8 in ui-template

## [0.1.53-beta.8] - 2026-12-16

### Fixed

- make local-upgrade and build required in release validation

### Other

- 4c React 19 in ui-template
- 4b RTK 2 and react-redux 9 in ui-template

## [0.1.53-beta.7] - 2026-12-16

### Other

- 4b RTK 2 and react-redux 9 in ui-template (#97)

## [0.1.53-beta.6] - 2026-12-16

### Other

- UI outdated r5 (#96)
- UI outdated r4 (#95)
- UI outdated r4 (#94)

## [0.1.53-beta.5] - 2026-12-14

### Other

- UI outdated r3 (#93)

## [0.1.53-beta.4] - 2026-12-14

### Other

- align api-template with core Release A (removals, Node 22.12, overrides)
- Kotak SBOM remediation release 2 (#92)

## [0.1.53-beta.3] - 2026-12-08

### Added

- add --headless option to release validation UI tests

### Fixed

- install pyodbc into the AgentHub venv for SQL Server projects

## [0.1.53-beta.2] - 2026-11-27

### Added

- added agenthub start as part of start:dev

## [0.1.53-beta.1] - 2026-11-25

### Other

- Fix/windows exec (#91)

## [0.1.53-beta.0] - 2026-11-23

### Added

- activate consuming project MCP registrations across clients
- implement runtime supervision for AgentHub and MCP commands

## [0.1.52] - 2026-11-18

### Other

- Feat/core flag (#88)

## [0.1.52-beta.1] - 2026-11-18

### Other

- Feat/core flag (#88)

## [0.1.52-beta.0] - 2026-11-18

## [0.1.51] - 2026-11-18

### Added

- add --core to generate and seed for core repo development (#84)
- add log level option to AgentHub manager commands
- added searxng management sub-commands for agenthub
- generate APP_ENCRYPTION_KEY in create-app and setup-app
- add support for passing environment variables to AgentHub command
- update default port for AgentHub from 9000 to 9001 and adjust tests accordingly
- update AgentHub command structure and improve error messages
- add AGENTS.md to create-app boilerplate
- add AgentHub runtime manager command and update environment handling
- add solidctl setup for already-bootstrapped projects

### Changed

- rename SOLIDX_AGENTHUB_RUNTIME_PATH to AGENT_HUB_RUNTIME_PATH for consistency (#78)

### Documentation

- add verbose option documentation for seed command

### Other

- Lm migration (#83)
- (#81)
- Mobile testing agentic authoring (#82)
- Mobile testing agentic authoring (#79)
- setup -> setup-app

## [0.1.51-beta.8] - 2026-11-18

### Added

- add --core to generate and seed for core repo development (#84)
- add log level option to AgentHub manager commands

## [0.1.51-beta.7] - 2026-11-16

### Other

- Lm migration (#83)
- (#81)
- Mobile testing agentic authoring (#82)
- Mobile testing agentic authoring (#79)

## [0.1.51-beta.6] - 2026-10-27

### Added

- added searxng management sub-commands for agenthub

## [0.1.51-beta.5] - 2026-10-23

### Added

- generate APP_ENCRYPTION_KEY in create-app and setup-app

### Changed

- rename SOLIDX_AGENTHUB_RUNTIME_PATH to AGENT_HUB_RUNTIME_PATH for consistency (#78)

## [0.1.51-beta.4] - 2026-10-22

### Added

- add support for passing environment variables to AgentHub command

## [0.1.51-beta.3] - 2026-10-07

### Added

- update default port for AgentHub from 9000 to 9001 and adjust tests accordingly
- update AgentHub command structure and improve error messages

## [0.1.51-beta.2] - 2026-10-07

### Added

- add AGENTS.md to create-app boilerplate
- add AgentHub runtime manager command and update environment handling

## [0.1.51-beta.1] - 2026-09-24

### Documentation

- add verbose option documentation for seed command

### Other

- setup -> setup-app

## [0.1.51-beta.0] - 2026-09-17

### Added

- add solidctl setup for already-bootstrapped projects

## [0.1.50] - 2026-09-17

### Added

- add core module icon provisioning and sync functionality

### Fixed

- update description for start command to include MCP processes
- update sync-core-module-assets script to include all resource files
- update sync-core-module-assets script to reference correct image path
- update postinstall script to sync all core module assets

### Changed

- remove syncCoreModuleIcon function and related references; add postinstall script for core module icon
- simplify migration command options and remove unused functionality

### Other

- changes to release command to support --from <version> and --from-dev to release main from a particular beta version of dev or latest on dev

## [0.1.50-beta.8] - 2026-09-10

## [0.1.50-beta.7] - 2026-09-10

## [0.1.50-beta.6] - 2026-09-10

## [0.1.50-beta.5] - 2026-09-10

## [0.1.50-beta.4] - 2026-09-10

## [0.1.50-beta.3] - 2026-09-10

## [0.1.50-beta.2] - 2026-09-10

### Fixed

- update description for start command to include MCP processes

## [0.1.50-beta.1] - 2026-08-31

### Added

- add core module icon provisioning and sync functionality

### Fixed

- update sync-core-module-assets script to include all resource files
- update sync-core-module-assets script to reference correct image path
- update postinstall script to sync all core module assets

### Changed

- remove syncCoreModuleIcon function and related references; add postinstall script for core module icon

## [0.1.50-beta.0] - 2026-08-25

### Changed

- simplify migration command options and remove unused functionality

### Other

- changes to release command to support --from <version> and --from-dev to release main from a particular beta version of dev or latest on dev

## [0.1.49] - 2026-08-20

## [0.1.48] - 2026-08-20

### Added

- enhance runReleaseValidationTestCommand to support progress indication in TTY environments
- update release project resolution to include core modules
- added release support for solidx modules

### Other

- getting rid of this from solidctl since chromium now gets installed during first ui test run lazily instead
- removed redis-store since it is not being used in solid-core now. backwards compatible safe, since this dependency was already present in solid-core so it should be provided transitively anyways
- add_changelog_for_prerelease
- changed references in solidctl

## [0.1.48-beta.5] - 2026-08-14

### Other

- getting rid of this from solidctl since chromium now gets installed during first ui test run lazily instead
- removed redis-store since it is not being used in solid-core now. backwards compatible safe, since this dependency was already present in solid-core so it should be provided transitively anyways

## [0.1.48-beta.4] - 2026-07-31

### Added

- enhance runReleaseValidationTestCommand to support progress indication in TTY environments

## [0.1.48-beta.3] - 2026-07-29

### Added

- update release project resolution to include core modules

### Other

- add_changelog_for_prerelease

## [0.1.47] - 2026-07-09

### Fixed

- include SOURCE_TEMPLATE_FOLDER_UI_MODULE in exclude template paths to avoid copying it in the final output

## [0.1.46] - 2026-07-09

### Added

- orchestrator + `solidctl mcp install` registration
- Claude Code installer (CLI-first, JSON fallback)
- Codex installer (CLI hybrid + surgical TOML edit)
- Cursor installer (CLI-first, JSON file fallback)
- Claude Desktop installer (OS-branched stdio bridge)
- per-OS config paths, commandExists, backupFile
- shared types and agent-list parsing

### Fixed

- add missing datasource file pattern to nodemon ignore list

### Changed

- detect solidx version and tag and accordingly install the corresponding depdency tags

### Documentation

- document `solidctl mcp install`

### Maintenance

- update package.json to add @codemirror/view dependency Changes to handle bootsrap even if synchronize flag is set to no Ticket: synchronize question changes

### Other

- removed embedded db option
- Add dev port validation for create-app and start commands.
- Detect Cursor Desktop independently of mcp.json existence
- changes to ask for upgrades only if it is an interactive session otherwise for non interactive session, keep upgrade as false
- added a generate ui-module sub-command only used by embedded db
- Add database verification logic to create-app command Ticket description: Create solid app database issue
- Extract MCP launch logic and integrate MCP into start supervisor
- remove comments
- added postinstall post upgrading ui, to ensure themes are copied properly
- added metadata folder to nodemon ignore path
- version check added before verifying project root
- added agent and mcp auto version check and update feature
- added version check for agent and mcp sub commands
- move code from generation to migration file
- restricted db pool again to 1 for embedded db as it was causing "unnamed prepared statement does not exist" error
- add new command and make url encoded

## [0.1.45] - 2026-06-24

### Added

- enhance StartSupervisor to support selective service supervision
- implement force kill mechanism for child processes in StartSupervisor

### Fixed

- update isInteractive logic and enhance controls option description

### Other

- revert setting db pool max to 1 for embedded DB

## [0.1.43] - 2026-06-22

### Added

- add embedded PGlite database for zero-config onboarding

### Other

- package json changes in ui template

## [0.1.42] - 2026-06-20

### Other

- changes to new module metadata path in readme
- Enhance start command to support plain option and add standard process command
- tailwind related changes added to boilder palte
- Add migration command for TypeORM workflows and update start command options
- Favicon provider added
- adding the FRONTEND_BASE_URL to the bridged envs
- changes to install chromium before running the tests. This is a fallback if chromium is not installed, since we are not packaging chromium in our package.json to avoid bloated dependency size, since some clients might never run the tests
- handled DATABASE_URL formation for mssql and mysql databases

## [0.1.41] - 2026-05-25

### Other

- changes to clean up the app creation console output
- changes to use the ctl start:dev command as part of create-app
- app title .env boilerplate: https://erp2.logicloop.io/web#cids=1&menu_id=167&action=256&active_id=23&model=project.task&view_type=form&id=11478
- added --no-deprecation arguments to avoid deprecation warnings during backend startup

## [0.1.40] - 2026-05-25

### Other

- added overrides to circumwent issue around eslint and code mirror libraries
- changes to automate build and seed. Also added option to upgrade to beta as part of the setup

## [0.1.39] - 2026-05-23

### Other

- generate command cleanup
- changes to scaffold the ui module too as part of generate module with model extension conventions documented in the module and readme file

## [0.1.38] - 2026-05-22

### Other

- release version fix

## [0.1.38] - 2026-05-22

### Other

- changes to allow releasing solid-code-builder as well using solidctl

## [0.1.36] - 2026-05-22

### Fixed

- Fix `solidctl agent start` failure when `uv` is used for venv management. The `uv venv` command does not include `pip` by default, and `uv pip install --python` expects a Python interpreter path rather than the `pip` binary path. Added `--seed` to `uv venv` calls so `pip` is included, and corrected the `--python` argument to use the venv's Python interpreter path instead of the nonexistent `pip` path.

## [0.1.35] - 2026-05-22

### Other

- upgraded version
