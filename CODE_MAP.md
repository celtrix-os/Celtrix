# Celtrix Codebase Map

## 1. Project Overview

Celtrix is a Node.js command-line interface (CLI) tool that helps developers quickly scaffold full-stack web applications using predefined technology stacks or custom configurations.

It supports multiple frontend frameworks, backend technologies, databases, package managers, and development configurations.

- **Language:** JavaScript (ES Modules)
- **Runtime:** Node.js
- **CLI entry point:** `bin/celtrix.js`
- **Main application:** `index.js`
- **Package manager:** npm, pnpm, yarn, or Bun

## 2. Repository Structure

```text
Celtrix/
│
├── .github/                 # GitHub templates, workflows and assets
├── bin/                     # CLI executable
├── blob/                    # Supporting project resources
├── commands/                # CLI command implementations
├── prompts/                 # Interactive CLI prompts
├── scripts/                 # Testing, validation and maintenance scripts
├── templates/               # Framework and stack templates
├── tests/                   # Automated unit tests
├── utils/                   # Core scaffolding and utility logic
│
├── index.js                 # Main CLI application
├── package.json             # Dependencies and npm scripts
├── package-lock.json        # npm dependency lockfile
├── pnpm-lock.yaml           # pnpm dependency lockfile
├── README.md                # Project documentation
├── CONTRIBUTING.md          # Contribution guidelines
├── CODE_OF_CONDUCT.md       # Community guidelines
└── WORKFLOWS.md             # Workflow documentation
```

## 3. Application Entry and Execution Flow

### `bin/celtrix.js`
The executable entry point. It imports `index.js` to start the CLI application.

### `index.js`
The main application controller. It:

1. Processes command-line arguments.
2. Handles help, version and login commands.
3. Displays the CLI banner.
4. Collects project configuration.
5. Selects predefined or custom scaffolding.
6. Calls the project creation workflow.
7. Optionally installs dependencies and initializes Git.
8. Displays project creation results and next steps.

### Application Flow

```text
User executes celtrix
        |
        v
bin/celtrix.js
        |
        v
index.js
        |
        v
Parse CLI arguments
        |
        v
Select project configuration
        |
        +----------------------+
        |                      |
        v                      v
Predefined Stack          Custom Stack
        |                      |
        +----------+-----------+
                   |
                   v
             project.js
                   |
                   v
          Template / Generator
                   |
                   v
        Install dependencies
                   |
                   v
          Initialize Git
                   |
                   v
          Display summary
```

## 4. Core Directories

### `commands/`

Contains CLI command implementations.

- `login.js` – Handles the login command.
- `scaffold.js` – Connects project creation requests to the project setup utility.

### `prompts/`

Contains the interactive configuration system.

- `index.js` – Main configuration wizard.
- `common/` – Shared prompt utilities and navigation.
- `info/` – Help, version, summary and formatting utilities.
- `stable/` – Argument parsing, package-manager detection and stack metadata.
- `stack/` – Runtime and stack configuration.
- `user/` – Project-name input.
- `web-parts/` – Frontend, backend, database, language, ORM and runtime selections.

### `utils/`

Contains the core project generation and supporting logic.

| File | Responsibility |
|---|---|
| `project.js` | Main project creation controller |
| `customScaffolder.js` | Custom full-stack project generation |
| `installer.js` | Framework setup and dependency installation |
| `templateManager.js` | Copies and manages stack templates |
| `stackOptions.js` | Stack configuration options |
| `cliFlags.js` | CLI flag handling |
| `shared.js` | Shared command and configuration helpers |
| `progress.js` | Executes commands with progress handling |
| `logger.js` | CLI logging |
| `welcomePage.js` | Generates welcome pages |

### `utils/customGenerators/`

Contains individual generators used by the custom scaffolding workflow.

- `frontendGenerator.js`
- `backendGenerator.js`
- `databaseGenerator.js`
- `supabaseGenerator.js`
- `dockerGenerator.js`
- `envGenerator.js`
- `wiringGenerator.js`

Each generator handles a specific part of the generated application.

### `templates/`

Contains starter templates and configuration files used during scaffolding.

Includes templates for:

- MERN
- MEAN
- MEVN
- Next.js
- Hono
- React with Tailwind and Firebase
- JavaScript and TypeScript configurations
- Docker and Git ignore configurations
- Welcome pages for supported frameworks

### `tests/`

Contains automated unit tests.

- `backend-generator.test.js`
- `cli-flags.test.js`
- `custom-scaffolder.test.js`
- `package-contents.test.js`
- `setup-back-navigation.test.js`
- `setup-project-folder.test.js`
- `template-manager.test.js`
- `welcome-page.test.js`

### `scripts/`

Contains testing, validation and maintenance utilities.

Includes:

- `e2e-custom-stack.js` – End-to-end testing of custom project scaffolding.
- `smoke-flags.js` – CLI flag smoke tests.
- `smoke-package.js` – Package validation.
- `validate-apis.js` – API validation.
- Other scripts for issue management and maintenance.

### `.github/`

Contains GitHub-related configuration:

- Issue templates
- Pull request template
- Release workflow
- Funding configuration
- Repository assets

## 5. Custom Project Generation Workflow

The custom scaffolding workflow is primarily handled by `utils/customScaffolder.js`.

1. Build the project configuration context.
2. Determine whether the project needs a monorepo.
3. Generate the frontend.
4. Generate the backend.
5. Configure the selected database.
6. Configure Docker or Supabase when selected.
7. Generate frontend/backend wiring for full-stack projects.
8. Generate environment configuration.
9. Write `celtrix.config.json`.
10. Install dependencies when requested.

## 6. Testing

Celtrix uses Node.js's built-in test runner.

Run unit tests:

```bash
npm test
```

Run end-to-end tests:

```bash
npm run test:e2e
```

Run package smoke tests:

```bash
npm run test:package
```

Run CLI flag smoke tests:

```bash
npm run test:flags
```

The unit tests cover CLI flags, navigation, generators, templates, package contents and welcome-page generation.

The end-to-end test validates the custom scaffolding workflow and the generated application's frontend/API integration.

## 7. Important Development Files

| File | Purpose |
|---|---|
| `package.json` | Project metadata, dependencies and scripts |
| `package-lock.json` | npm dependency versions |
| `pnpm-lock.yaml` | pnpm dependency versions |
| `README.md` | User documentation |
| `CONTRIBUTING.md` | Contribution instructions |
| `WORKFLOWS.md` | Development workflows |

## 8. Where to Make Changes

| Development task | Relevant location |
|---|---|
| Change CLI startup behavior | `index.js` |
| Add or modify CLI commands | `commands/` |
| Change interactive questions | `prompts/` |
| Add stack configuration | `utils/stackOptions.js` |
| Change project creation logic | `utils/project.js` |
| Modify custom generation | `utils/customScaffolder.js` |
| Add framework templates | `templates/` |
| Modify dependency installation | `utils/installer.js` |
| Add a custom generator | `utils/customGenerators/` |
| Add unit tests | `tests/` |
| Add E2E tests | `scripts/e2e-custom-stack.js` |

