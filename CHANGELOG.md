# @stefan.inc/env-manager

## 1.7.1

### Patch Changes

- 97a599d: Internal cleanup: `run --only` and `sync` share one name-list parser. No behaviour change.

## 1.7.0

### Minor Changes

- f65ba38: `generate` now runs the selected TypeScript readers and Swift check scripts with their local settings, even when the files are unchanged. Install Zod 4 in each TypeScript workspace before generation. Missing dependencies or required settings now return an error and leave the files available to fix.

## 1.6.0

### Minor Changes

- 98b9213: `# env-manager generate: none` (and `generate=none` on a target) writes the values without a reader, for a project whose values only `run`, `values` and `sync` read.

## 1.5.0

### Minor Changes

- ff8390b: Adds `env-manager env create <env> [--from <env>] [--set NAME=VALUE]`, which stores a new environment from the current values (or another stored one) with overrides, without switching the checkout to it. Adds `# env-manager targets: none` for variables no target receives, such as deploy credentials that only `run`, `values` and `sync` read.

## 1.4.1

### Patch Changes

- 1be7f93: `env-manager run` and `env-manager values` now cover every variable `.env` declares, including ones without a type annotation, and any extra name the values file holds, so they give a command what loading `.env` and the values file would. `sync --check` reports the names it found.
- fe81f8e: `env-manager run` forwards SIGINT, SIGTERM and SIGHUP to the command it started, so stopping env-manager stops a long-running command such as a dev server instead of orphaning it.

## 1.4.0

### Minor Changes

- aa5ef49: Projects can be stored in a Cloudflare R2 bucket instead of AWS Secrets Manager: add `# env-manager storage: r2` to `.env`, or run `env-manager set storage r2` to move a stored project with every environment. R2 needs `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `R2_BUCKET` in `~/.config/env-manager/.env`. A `.env` without the directive still means AWS, and `--storage` reaches a project that has no `.env` in the current directory.
  
  `env-manager sync cloudflare <env>` sets a Worker's secrets from a stored environment through wrangler, taking the names from a `# env-manager sync.cloudflare: A,B,C?` line in `.env` (`sync.github` does the same for `sync github`), and `env-manager run [--env <env>] -- <command>` runs a command with the values in its environment (`env-manager values` prints them as JSON), so project scripts no longer parse values files or `print` output. Both `sync` commands gain `--optional` and `--check`, which names the secrets the host lacks and exits 1.

## 1.3.0

### Minor Changes

- 284933c: env-manager now reads its own credentials from `~/.config/env-manager/.env` (or `$XDG_CONFIG_HOME/env-manager/.env`) after the package's `.env` and `.env.local`, so a global install from npm can reach AWS and OpenRouter. Missing-credential errors name that file. `gen --check` says so plainly when a project generates no files.

## 1.2.0

### Minor Changes

- b4e011f: Add `env-manager gen --check`, which compares what `generate` would write with the files on disk without writing anything. It lists each stale or missing file with a short summary (reader lines that would change, or the names of the values that differ, never the values) and exits 1, or exits 0 when everything matches. `env-manager --version` now prints the installed version.

## 1.1.0

### Minor Changes

- c8b5d79: Generated readers treat an empty value as unset. A required variable that is blank now fails with its name instead of passing as `''` (or as `0` for a number), which is what the tracked `.env` placeholders produced under any dotenv loader. Regenerate with `env-manager generate`; the `optional()` helper is gone and optional fields read `.optional()`.
- 0467fe5: Swift targets can generate a check script: `generate=Config/check-env.sh` on a `format=swift` target (or `env-manager generate Config/check-env.sh` in a single Swift project) writes an executable `sh` script to commit. Run it as the Xcode target's first Run Script phase and a build or archive fails, naming each variable, when a required setting is unset or malformed. It never prints a value.
- a9a3efb: New command `env-manager sync github <env>`: sets the repository's GitHub Actions secrets from a stored environment through the `gh` CLI. It syncs every variable that has a value; `--only A,B` narrows it to a whitelist, `--repo owner/name` picks the repository, and `--dry-run` names the secrets without setting them. Values go to `gh` on stdin and are never printed.

### Patch Changes

- 769e8e1: `generate` no longer bumps the version of a file that already holds what it would write. A reader pulled from git used to be rewritten with a higher `| vN` whenever the checkout's own record was older, so every pull left a version-only diff. A version now changes only when values or the schema change, and `up` compares content instead of version labels when deciding whether to upload.

## 1.0.0

### Major Changes

- d27dcd8: First release on npm as `@stefan.inc/env-manager`. Install the CLI globally with `bun add -g @stefan.inc/env-manager`, or replace a `github:smirea/env-manager` dependency with `@stefan.inc/env-manager`.
