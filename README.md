# env-manager

Keep environment schemas in one `.env`, generate local values and typed access,
and optionally sync with AWS Secrets Manager or Cloudflare R2.

## Installation

Requires [Bun](https://bun.sh). Install the CLI globally:

```bash
bun add -g @stefan.inc/env-manager
```

It is a tool for your machine, not a project dependency: see [CI and deploys](#ci-and-deploys).
Put its storage credentials in `~/.config/env-manager/.env`: see [Storage](#storage).

For local development, `bun install && bun link` in this repo.

## Usage

```bash
env-manager <command> [options]
```

### Ordinary projects

Most projects only need one schema file. No targets or section headers are needed:

```bash
# .env
# env-manager: my-app
# env-manager local:true

API_URL=https://example.com # {url}
API_KEY= # {optional string}
PORT=3000 # {int:min(1),max(65535)}
```

```bash
env-manager init --local
bun add zod
# Add your schema entries, then:
env-manager gen
```

With `package.json`, values default to `.env.local` and the TypeScript reader to
`src/env.ts`. Fill in `.env.local` and load it in your app as usual. Generation
creates missing values files with defaults and empty placeholders; existing
single-project values files remain the source and are preserved. Readers contain
validation code, never secret values or embedded defaults.

After writing, `generate` runs each selected reader with that target's local
values, including defaults and overrides. It checks unchanged readers too.
Install Zod 4 in each TypeScript workspace first. Bun runs with automatic
installs and dotenv loading disabled. Swift checks run with `/bin/sh`.
If a reader fails, the command exits with an error and leaves the files in
place. Fill in missing required values in the root values file or fix the
dependency, then rerun `generate`. The read-only `--check` and values-only
`--env` modes do not execute readers.

For Swift, set one format directive; the values destination defaults to
`Config/LocalSecrets.xcconfig`:

```bash
# env-manager: my-ios-app
# env-manager local:true
# env-manager format: swift

API_URL=https://example.com # {url}
API_KEY= # {string}
```

```bash
env-manager init --local --values-format swift
env-manager generate
```

### Commands

| Command                                                          | Description                                                                               |
| ---------------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| `init`                                                           | Create `.env` from storage or new template and copy matching global defaults              |
| `up`                                                             | Upload `.env` schema and configured values for the current environment to storage         |
| `down [--env <name>]`                                            | Download `.env` and configured values for the current (or given) environment from storage |
| `rm [project]`                                                   | Delete the stored project without touching local files                                    |
| `generate [path]` (`gen`)                                        | Generate local values and run the generated readers for all selected targets              |
| `generate --check`                                               | Write nothing; list each stale or missing generated file and exit 1 if any is             |
| `ts [path]`                                                      | Deprecated alias for `generate`; still accepts the same options                           |
| `list` (`ls`)                                                    | List all stored projects and global keys                                                  |
| `print [project]`                                                | Print all stored environments for a project                                               |
| `print [project] -e <env>`                                       | Print one stored environment for a project                                                |
| `set <field> <value>`                                            | Set `.env` config: `local`, `storage`, `format`, `path`, or `generate`                    |
| `set storage <aws\|r2>`                                          | Move the stored project to the other storage and record it in `.env`                      |
| `check [--strict]`                                               | Validate root config and output paths without changing files                              |
| `info`                                                           | Print the project setup as JSON for scripts; exits 3 when there is no setup               |
| `format`                                                         | Normalize spacing while preserving comments, values, variable order, and target scopes    |
| `env set <env>`                                                  | Select an environment and download it, or seed a new one                                  |
| `env create <env> [--from <env>] [--set NAME=VALUE]`             | Store a new environment from the current values without switching to it                   |
| `env list` (`env ls`)                                            | List environments for a project                                                           |
| `env rm <env>`                                                   | Remove a stored environment                                                               |
| `sync github <env> [--only A,B] [--repo owner/name] [--dry-run]` | Set the repository's GitHub Actions secrets from a stored environment                     |
| `sync cloudflare <env> [--only A,B] [--optional C]`              | Set a Cloudflare Worker's secrets from a stored environment                               |
| `run [--env <env>] [--only A,B] -- <command>`                    | Run a command with the local values, or a stored environment's, in its environment        |
| `values [--env <env>] [--only A,B]`                              | Print the same values as JSON, for a script that picks its environment while it runs      |
| `global set`                                                     | Set a global default env var                                                              |
| `global get [NAME]`                                              | Get a global default env var                                                              |
| `global list` (`global ls`)                                      | List all global default env vars                                                          |
| `global rm <NAME>`                                               | Remove a global default env var                                                           |
| `new-key <KEY>`                                                  | Create and add API key (e.g., `ANTHROPIC_API_KEY`, `OPENROUTER_API_KEY`)                  |
| `new-key --list`                                                 | List available keys                                                                       |

### Project lookup

Commands look for an env-manager `.env` in the current directory, then in each
parent up to the Git repository root. Outside a Git repository, only the current
directory counts, so a `~/.env` shell file never becomes a project. A `.env`
without `# env-manager` metadata is never used: it is skipped with a warning
when a managed root sits above it, and named in the error when no project is
found. Commands that need a project exit with code 3 in that case. `print`, `rm`,
`env list`, and `env rm` accept `--project` instead. `down` refuses to overwrite
a `.env` it does not manage.

`init` always works in the current directory. It fails when an env-manager
`.env` above it already owns the directory; declare a target in that root
instead. It warns when the directory is below the repository root, because
monorepo subprojects belong in the root as targets. An existing `.env` without
metadata is adopted by adding the project header.

### Git updates

After a successful command, tracked files that were clean before the command and
changed by env-manager are committed together as `chore: env manager update`.
Files that were already staged are re-added, including any unstaged edits in those
files, and excluded from the automatic commit. Unrelated staged files stay staged.
Files with only unstaged edits, untracked files, and ignored files are not added
or committed. Unchanged writes do not create commits or change staging.
This applies within the current Git repository; commands outside Git still work.
Automatic commits stay local and are not pushed. Pass `--local` to supported
commands to leave changes unstaged and uncommitted (existing staging is preserved).
The persistent `# env-manager local:true` setting also disables all Git updates.

### Options

| Option                        | Description                                                                                                              |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `-p, --project <name>`        | Project name (default: `.env` header, then the project directory name)                                                   |
| `--local` / `--no-local`      | Override project local mode for this invocation                                                                          |
| `--target <name>`             | Generate only one declared target (`generate` and aliases)                                                               |
| `--env <name>`                | Render target values from a stored environment without selecting it (`generate` only)                                    |
| `--check`                     | Compare what `generate` would write with the files on disk, writing nothing (`generate` only)                            |
| `--strict`                    | Require type annotations in legacy files too (`check`)                                                                   |
| `-f, --force`                 | Replace the stored TypeScript output path (`generate` only, including aliases)                                           |
| `-y, --yes`                   | Accept defaults for prompts (non-interactive)                                                                            |
| `--values-format <ts\|swift>` | Values output format (`init` only)                                                                                       |
| `--values-path <path>`        | Values output path (`init` only; otherwise the format default)                                                           |
| `-e, --env <name>`            | Print only one environment (`print`), or read a stored environment (`run`)                                               |
| `--storage <aws\|r2>`         | Where to look for a project that has no `.env` here, such as `down -p`, `print`, `rm`, `list`, `global` (default: `aws`) |
| `--only <names>`              | The variables to sync or pass, comma-separated or repeated; each must have a value (`sync`, `run`)                       |
| `--optional <names>`          | Also sync these when they have a value (`sync`)                                                                          |
| `--check`                     | Set nothing; name each selected secret the host lacks and exit 1 if any is missing (`sync`)                              |
| `--cwd <dir>`                 | Directory that holds the wrangler config, relative to the project root (`sync cloudflare` only)                          |
| `--worker-env <name>`         | Wrangler environment of the Worker (`sync cloudflare` only)                                                              |
| `--prefix <text>`             | Prepend this to every variable name (`run` only)                                                                         |
| `--repo <owner/name>`         | Repository to write to (`sync github` only; default: the one `gh` resolves for the directory)                            |
| `--dry-run`                   | Name the secrets that would be set without setting them (`sync`)                                                         |
| `--name <name>`               | OpenRouter key name (`new-key OPENROUTER_API_KEY` only; default: project name)                                           |
| `--credit <usd>`              | OpenRouter key credit limit in USD/month (`new-key OPENROUTER_API_KEY` only; default: `10`)                              |
| `--unlimited`                 | Create OpenRouter key without a credit limit (`new-key OPENROUTER_API_KEY` only)                                         |
| `--expiration <utc-iso>`      | OpenRouter key expiration (UTC ISO-8601, `new-key OPENROUTER_API_KEY` only)                                              |
| `--version`                   | Print the installed version                                                                                              |
| `-h, --help`                  | Show help message                                                                                                        |

### Local mode

```bash
env-manager init --local        # persists local:true in .env
env-manager gen                 # uses the stored setting
env-manager check
env-manager format
env-manager set local false     # turn off the persistent setting
env-manager up --no-local       # explicitly allow storage for one invocation
```

Precedence: explicit `--local`/`--no-local`, then the root `.env` directive, then
normal command behavior. Flags on commands other than `init` are temporary.
`local` accepts only `true` or `false` and applies to the whole project wherever
it appears in `.env`.

Local mode skips secret storage and all automatic Git staging/commits.
`init` creates or configures local files and skips remote project lookup and global
defaults. `generate`/`gen`/deprecated `ts`, `set`, `env set`, `check`, `format`, and
`new-key --list` work locally. Storage commands (`up`, `down`, `rm`, `print`,
`list`, `env list`, `env rm`, `global`, and API key creation) fail before credentials,
network calls, or file changes. Pass `--no-local` to permit storage for that run.
The `# env-manager env: local` environment selector is separate from storage mode.

## Monorepos

Define every variable once in the root `.env`. Each target is a directory relative
to that file, with its format and optional output paths on one line:

```bash
# env-manager: my-monorepo
# env-manager local:true
# env-manager target: ios format=swift
# env-manager target: client format=ts
# env-manager target: server format=ts path=config/.env.local

# env-manager targets: ios,client,server
API_URL= # {url}
APP_NAME= # {string}

# env-manager targets: client
CLIENT_SETTING= # {optional string}

# env-manager targets: server
DATABASE_URL= # {url}
AUTH_SECRET= # {string}
```

Selection headers replace the previous scope and apply until the next header.
`# env-manager targets: *` selects every declared target. Variables before the
first selection are invalid. Every target must appear in at least one selection;
an empty section counts. There are no nested configuration files or implicit
broadcasts.

`# env-manager targets: none` selects no target. Its variables live only in the
root values file and storage, where `run`, `values` and `sync` read them, and
no child output receives them. Use it for deploy credentials such as
`CLOUDFLARE_API_TOKEN` that no app or script target should hold.

Target fields:

| Field                      | Meaning                                                                                                                                                                              |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `format=ts\|swift`         | Required output format                                                                                                                                                               |
| `path=<relative-file>`     | Values file, default `.env.local` for TS or `Config/LocalSecrets.xcconfig` for Swift                                                                                                 |
| `generate=<relative-file>` | The committed file that validates the environment: a TypeScript reader, default `src/env.ts`, or for Swift a check script, written only when named. `generate=none` writes no reader |

Paths are relative to the target directory. For example:

```bash
# env-manager target: client format=ts path=.env.local generate=src/config/env.ts
```

### Root values and generated children

The root `.env.local` is the single values source for the current environment.
It uses dotenv syntax, even when every target is Swift. Edit values there; do not
use generated child values as input. Schema defaults apply when root values are
missing. `generate` creates the source if it does not exist and otherwise preserves
it. The root schema and one root values/files payload per environment are what
`up` and `down` synchronize with the project's storage.

```bash
env-manager gen                 # materialize all targets
env-manager gen --target client # only this target; still validate the whole plan
env-manager env set staging     # selects and downloads the root environment
env-manager down --no-local     # fetch root values, regenerate child outputs
```

Git-ignore the root `.env.local` and generated target values files. Readers can
be committed. Child values include only selected variables; readers include
only their schema and never contain secret values.

### Rendering another environment

`env-manager gen --env prod` renders the target value files from the stored `prod`
values with the local schema. It does not select `prod`. It leaves `.env`, the root
values file, readers, and version records unchanged, and it ignores `.env.override`.
Use it for builds that need another environment's values, such as a release build
of an app. The next plain `env-manager gen` restores the children for the current
environment. Single-project setups have no children, so use `env set` there.

### Local overrides

A git-ignored `.env.override` next to the root `.env` pins values for this
checkout only, such as per-worktree ports:

```bash
CLIENT_PORT=6220
API_PORT=6221
API_URL=http://127.0.0.1:6221
```

Overrides are applied on top of the root values whenever target child outputs
are generated, so they survive `gen` and `down`. They never touch the root values
file, so `up` never uploads them. Every key must be declared in `.env` and pass
its type, and `.env.override` is rejected in single-project setups, where you
edit the values file directly.

Every child output identifies its owner with metadata (use `//` comments in
TypeScript and xcconfig):

```bash
# env-manager: my-monorepo | v1
# env-manager target: client
# env-manager root: ..
# env-manager env: staging
```

Readers omit the `env-manager env:` line because their content depends only on
the schema, so switching environments never rewrites a committed reader.

The root pointer is relative to the output file's directory. These are ownership
headers, not declarations. Commands from child directories find the owning root
through that pointer or by walking up to the root `.env` (see Project lookup). Broken or mismatched
ownership fails rather than turning the child into a new project.

## Project info

`env-manager info` is read-only and prints JSON for other tools: project, root,
local mode, the current environment (`current`, and `valuesLoadedFrom` from the
values marker), stored `environments`, `storage` (`aws` or `r2`), `storedSchema` (`in-sync`,
`differs`, or `missing`: whether `down` would rewrite `.env`), the values source, `.env.override`
keys, every planned output with whether it exists, targets with their variable
names, and each variable's type, optionality, default, and targets.

`environments` is `null` with `environmentsError` set when storage is unavailable,
including local mode. Without a `.env` or project header, `info` exits with code 3,
so callers can tell a missing setup from a broken one (exit 1).

## Validation and formatting

`check` is read-only. `format` normalizes directive and annotation spacing without
reordering variables or selections, changing values, or removing ordinary comments.
It refuses invalid configuration rather than guessing repairs. Schema-consuming
commands validate configuration before writing. Generation preflights every target
before writing any output, including with `--target`.

Errors report the source file and line. Checks reject unknown or malformed
metadata, invalid types and validators, invalid defaults, duplicate variables or
settings, duplicate targets and selections, unknown targets, unused targets,
untyped variables in the new format, and mixing target declarations with
single-project output settings. Paths must be relative and stay inside their
output directory, including through symlinks. Outputs cannot be directories,
collide, overwrite the root schema/values source, or replace managed files owned
by another project or target.

### Compatibility

Files without target declarations retain single-project behavior. Legacy dated
project headers are still read; the date is dropped on the next write. `values.format`, `values.path`, and `# env-manager ts: <reader-path>` remain
supported. New `format`, `path`, and `generate` names replace their legacy
counterparts; declaring both is an error. `generate [path]` preserves the existing
positional reader-path argument, and `--force` is still required to change a
configured path. In monorepos, use `--target <name>` with a positional path.

`ts` forwards to `generate` and prints a deprecation warning. Existing stored
`ts` paths still work. Configured output paths must now be relative; move any
absolute output paths inside the project. Introducing `format`, `path`, `generate`,
or target declarations opts into typed-variable checks. `local:true` alone does
not: use `check --strict` to find untyped variables in a legacy file.

## Schema Format

Define environment variable schemas as comments in your `.env` file:

```bash
# env-manager: my-project

API_KEY= # {string:format(/^sk-/)}
PORT=3000 # {int:min(3000),max(10000)}
DEBUG= # {optional bool}
CALLBACK= # {optional url}
ADMIN= # {optional email}

# Schema can also be on the line before
# {float:min(0),max(1)}
RATE_LIMIT=0.5
```

### Supported Types

| Type     | Validators         | Example                     |
| -------- | ------------------ | --------------------------- |
| `string` | `format(regex)`    | `# {string:format(/^sk-/)}` |
| `int`    | `min(n)`, `max(n)` | `# {int:min(0),max(100)}`   |
| `float`  | `min(n)`, `max(n)` | `# {float:min(0.0)}`        |
| `bool`   | -                  | `# {bool}`                  |
| `url`    | -                  | `# {url}`                   |
| `email`  | -                  | `# {email}`                 |
| `file`   | -                  | `# {file}`                  |

All types can be prefixed with `optional` (e.g., `# {optional string}`).

`file` values are file paths. On sync, file contents are stored in the secret and written back to the same path when downloading. Files must be valid UTF-8 text (binary files are rejected).

## Values Output

Single-project output settings are optional when `package.json` supplies the TS
defaults. Use `format: swift` to select Swift, and `path` or `generate` to override
format defaults:

```bash
# env-manager format: ts
# env-manager path: .env.local
# env-manager generate: src/config/env.ts
```

```bash
env-manager set format swift
env-manager set path Config/LocalSecrets.xcconfig
```

`# env-manager generate: none` writes the values file and no reader, for a
project whose values only `run`, `values` and `sync` read, such as an iOS app
whose `.env` holds just the App Store Connect key its upload workflow needs.

Swift generation encodes `//` as `/$()/` so URLs survive xcconfig comment parsing;
reading Swift values decodes that representation. This behavior is verified with
Xcode build settings. [Apple xcconfig syntax](https://help.apple.com/xcode/mac/current/en.lproj/dev745c5c974.html)
describes comment delimiters and setting expansion.

`generate` produces a reader for TS. For Swift it produces values, plus a check
script when `generate` names one:

```bash
# env-manager target: app-ios format=swift generate=Config/check-env.sh
```

The script is the Swift counterpart of the reader. It exits non-zero, naming
each variable, when a required setting is unset or a set one has the wrong
type, range, or format, and it never prints a value. Commit it and run it as
the first Run Script build phase of the Xcode target, where build settings
arrive as environment variables, so a build or archive stops before compiling:

```sh
"$SRCROOT/Config/check-env.sh"
```

A `format(/.../)` pattern that `grep -E` cannot run (`\d`, `\w`, lookarounds,
lazy quantifiers, flags other than `i`) is left unchecked and named in a comment
in the script. Without config or `package.json`, configure a format before
commands that read or write values.

## Environments

Project values are grouped by environment. The current environment is stored in
the configured `ts` values file, or in `.env.local` for non-`ts` values formats.
If no environment comment exists, the current environment is `local`.
It never belongs in the tracked `.env`: any command except `check` moves an
environment comment found there into the values file, or drops it if the values
file already has one. `check` reports it as an error.

```bash
env-manager env set staging
env-manager env ls
env-manager env rm staging
```

`env set` selects the environment and records which environment the values
came from:

```bash
# env-manager env: staging
# env-manager values env: staging
```

If the environment is stored, `env set` downloads it exactly like `down`
and regenerates target children. If it does not exist yet, `env set` keeps the
current values, warns that they will seed the new environment, and the next
`env-manager up` creates it from them. In local mode `env set` only moves the
selector and warns, since it cannot download; `generate` then warns that it is
labelling outputs with an environment whose values were not loaded.

`env create <env>` stores a new environment without selecting it: the values
come from the values file, or from a stored environment with `--from <env>`,
and each `--set NAME=VALUE` overrides one declared variable. The result must
pass the schema, the environment must not exist yet, and the values file and
selection stay as they were. It is how a project gets its first `prod`:

```bash
env-manager up
env-manager env create prod --set APP_ENV=production
```

`up` refuses to upload when the `values env` marker names a different
environment than the selected one, so a local-mode switch never pushes one
environment's values into another. Run `env-manager down` to load the selected
environment, or `env-manager env set <env> --no-local` to confirm seeding a new
one. Values files without a marker, such as ones written before this check
existed, are not blocked; the next `down` or `env set` adds it.
`env-manager down` downloads the current environment and fails if that
environment has been removed remotely. `env-manager down --env prod` picks the
environment explicitly and records it as the current one. With no recorded
environment, `down` uses the only stored environment, and fails listing the
available ones when there are several.

## CI and deploys

env-manager is a tool for the developer's machine. Install it globally; never
add it as a project dependency, and never install or run it in CI or a build.
What makes that work:

- **Commit what `generate` writes.** The readers and the Swift check script
  hold no values. They are what fails, naming the variable, when the
  environment is incomplete, wherever the code runs.
- **Required variables have a harmless default** in the tracked `.env`, such as
  a local URL or a port. Secrets stay optional in the schema, and the app's own
  config requires them in production.
- **CI reads defaults without a values file.** Bun loads the tracked `.env`
  for a script run from the repository root, which is all a single-root
  project needs. A script that runs from a subdirectory, as targets do, gets
  none of it, and neither does xcodebuild, so list the required defaults in
  the workflow's `env:`:

  ```yaml
  # The schema defaults the committed readers require. Nothing here is secret.
  env:
    API_URL: http://127.0.0.1:6121
    API_PORT: 6121
  ```

- **Xcode builds without a generated xcconfig.** Include it with
  `#include? "LocalSecrets.xcconfig"`. xcodebuild resolves `$(API_URL)` from
  its process environment when no xcconfig defines it, and the check script
  stops the build when no value arrives either way.
- **Credentials come from repository secrets.** Push them from a stored
  environment, then pass each one to the job that needs it:

  ```bash
  env-manager sync github prod --dry-run
  env-manager sync github prod --only CLOUDFLARE_API_TOKEN,CLOUDFLARE_ACCOUNT_ID
  ```

  ```yaml
  env:
    CLOUDFLARE_API_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN }}
  ```

`sync github <env>` sets every variable that has a value in that environment
as a GitHub Actions repository secret, through the `gh` CLI. `--only` narrows
it to the names given and fails before setting anything when one is unknown,
unset, or reserved by GitHub (`GITHUB_*`). `--optional` adds names that are
synced when they have a value and skipped when they do not. Without either,
unset and reserved variables are skipped and listed. A `file` variable sends
the stored file's contents. Values go to `gh` on stdin and are never printed.
`--repo owner/name` picks the repository; the default is the one `gh` resolves
for the directory.

### Cloudflare Workers

`sync cloudflare <env>` sets a Worker's secrets the same way, through
`wrangler secret bulk`. A Worker has no default selection, because a stored
environment also holds deploy credentials and build settings that must never
become Worker bindings. Declare its secrets in `.env`:

```bash
# env-manager sync.cloudflare: OWNER_TOKEN,SENTRY_DSN,GITHUB_TOKEN?
# env-manager sync.github: CLOUDFLARE_API_TOKEN,CLOUDFLARE_ACCOUNT_ID
```

```bash
env-manager up                                # sync reads the stored schema
env-manager sync cloudflare prod --dry-run
env-manager sync cloudflare prod
```

A name must be a declared variable. One that ends in `?` is synced when it has
a value and skipped when it does not; every other name must have a value, or
nothing is set. `sync.github` narrows `sync github` the same way.
`--only` and `--optional` replace the declared selection for one run. Sync
refuses to run while `.env` declares a different selection than the stored
schema, because it would push the old one. Wrangler resolves the Worker
from the config in the project root; `--cwd apps/server` points at a config
elsewhere, and `--worker-env production` picks a wrangler environment. When the
stored environment holds both `CLOUDFLARE_API_TOKEN` and
`CLOUDFLARE_ACCOUNT_ID`, wrangler runs with them; otherwise it uses its own
login. Setting secrets deploys a new version of the Worker at once.

List the required ones under `secrets.required` in the wrangler config, so
`wrangler deploy` fails when the Worker lacks one, in CI too.

### Checking for drift

`--check` sets nothing. It names each selected secret the host lacks and exits
1 when one is missing, which catches a value stored in env-manager and never
pushed. A host never reveals a value, so only names are compared.

```bash
env-manager sync cloudflare prod --check
env-manager sync github prod --check
```

### Running a command with the values

A script that needs a value reads its own environment. It never parses a
values file or the output of `print`:

```bash
env-manager run -- bun scripts/seed.ts                 # the local values
env-manager run --env prod -- bunx wrangler deploy     # a stored environment
env-manager run --env prod --only ASC_KEY_ID,ASC_ISSUER_ID -- ./scripts/archive
```

Without `--env` the command gets the root values file with
[`.env.override`](#local-overrides) on top, as a target's child file would.
With `--env` it gets that stored environment. Schema defaults apply either
way. `--only` passes just the named variables and refuses to run when one has
no value.

Every declared variable the command is not given arrives empty instead of
missing. Bun loads the checkout's `.env.local` into anything it runs, so a
variable `prod` leaves unset would otherwise reach the command with the `dev`
value from that file. The generated readers already treat empty as unset.

`--prefix` adds the values under prefixed names and leaves the rest of the
environment alone, which holds two environments side by side:

```bash
env-manager run --env dev --prefix DEV_ -- env-manager run --env prod --prefix PROD_ -- bun scripts/ios-config.ts
```

The command never sees env-manager's own storage credentials, and its exit
code is env-manager's.

A script that picks its environment while it runs asks for the same values as
JSON instead, and still parses nothing:

```bash
env-manager values --env prod --only PROD_API_URL,PROD_OWNER_TOKEN
```

```ts
const values = JSON.parse(execFileSync('env-manager', ['values', '--env', 'prod'], { encoding: 'utf8' }));
```

`values` prints every variable that has a value, with schema defaults applied,
and nothing that is unset.

### After upgrading env-manager

A new version can render readers and check scripts differently, and a project
only picks that up when someone regenerates in it. `env-manager gen --check`
renders everything `generate` would write and compares it with the files on
disk without writing. It lists each stale or missing file, with the reader
lines that would change, or for a values file only the names of the variables
that differ, and exits 1. It exits 0 when everything matches. A reader that a
formatter rewrote still counts as current. The root values file is not
compared: `generate` only refreshes its per-checkout output record. A legacy
project with no reader path recorded counts its default `src/env.ts` only once
that file exists, so a project that only keeps values passes.

```bash
env-manager gen --check || env-manager gen --local
```

## Global Defaults

Global defaults store shared env vars that can be reused across projects.

### Manage global defaults

```bash
env-manager global set -n ANTHROPIC_API_KEY -v sk-ant-... -l "claude console"
env-manager global set ANTHROPIC_API_KEY sk-ant-... "claude console"
env-manager global get ANTHROPIC_API_KEY
env-manager global list
env-manager global ls
env-manager global rm ANTHROPIC_API_KEY
```

### Adding a key

```bash
env-manager new-key ANTHROPIC_API_KEY
env-manager new-key OPENROUTER_API_KEY
env-manager new-key OPENROUTER_API_KEY --name my-app --credit 25 --expiration 2027-12-31T23:59:59Z
```

If the key exists in global defaults, you'll be prompted:

```
ANTHROPIC_API_KEY found in global defaults
  [1] Use existing from global defaults
  [2] Create new key
Choice:
```

When creating a new `OPENROUTER_API_KEY`, you'll also be prompted for monthly credit limit:

```
OpenRouter monthly credit limit in USD (default 10; type "unlimited" for no limit):
```

To run non-interactively and use the default choice:

```bash
env-manager new-key ANTHROPIC_API_KEY --yes
```

For OpenRouter, you can set the limit explicitly:

```bash
env-manager new-key OPENROUTER_API_KEY --credit 25
env-manager new-key OPENROUTER_API_KEY --unlimited
```

New keys are automatically saved to both your current project and global defaults for future reuse.

`OPENROUTER_API_KEY` creation requires `OPENROUTER_MANAGEMENT_KEY` in `~/.config/env-manager/.env`.

### Available keys

```bash
env-manager new-key --list
```

Shows all supported keys with descriptions.

## Workflow

### 1. Initialize a project

```bash
env-manager init
```

Creates `.env` from storage if the project exists there, otherwise creates a new template.
If `.env` is already present, `env-manager init` leaves it untouched and simply
re-syncs the configured values file with any global defaults that share a schema
entry.

If global defaults contains keys, you'll be prompted to copy them:

```
Found 1 key(s) in global defaults:
  - ANTHROPIC_API_KEY

Use ANTHROPIC_API_KEY from global defaults? (Y/n):
```

To copy all defaults without prompts:

```bash
env-manager init --yes
```

Re-running `env-manager init` later is an easy way to refresh the configured
values file with any new global defaults you've added. Only keys that exist in
`.env` are considered, so unrelated global values stay untouched.

### 2. Define your schema

Edit `.env` to add your variables with schema comments:

```bash
# env-manager: my-app

DATABASE_URL= # {string}
PORT=3000 # {int:min(1000),max(65535)}
DEBUG= # {optional bool}
```

### 3. Add values locally

Create the configured values file with actual values (not committed to git).
For the default `ts` format this is `.env.local`:

```bash
# env-manager: my-app | v3
# env-manager env: local

DATABASE_URL=postgres://localhost:5432/mydb
PORT=3000
DEBUG=true
```

`.env` is tracked in git, so its header carries no version. Every values file
and generated output has its own version instead: the root values file, each
target child, and each reader. The version sits at the end of the file's header
(`| vN`).

An output's version increments only when the content env-manager would write for
it changes, which means its values or the schema changed. A file is rewritten
only when its content no longer matches what env-manager would write; a file
that matches keeps the version it carries, so a reader pulled from git is never
relabelled by a checkout whose own record is older.
Readers are compared ignoring whitespace, quotes, semicolons, commas, and
parentheses; values files are compared by parsed values and `env-manager`
metadata lines. Formatter-only edits survive later runs, while hand edits and
children left over from another environment are replaced. Versions are numbered per
environment, so a child from another environment can carry a higher version
than the current render. Storage
holds each environment's output versions with a content hash and date. The root
values file mirrors them as `# env-manager output: <path> vN <hash>` lines, which
lets `generate` work offline. No dates are written into files. `up` skips the
upload when nothing changed. `down` rewrites the root values file only when
its values differ from the stored ones or its version is behind.

### 4. Generate typed env access

```bash
env-manager generate
```

Generates `src/env.ts`:

```typescript
// AUTO-GENERATED by env-manager - do not edit
import { z } from 'zod';

const env = z
	.object({
		DATABASE_URL: z.url(),
		PORT: z.coerce.number().int().min(1000).max(65535),
		DEBUG: z.stringbool().optional(),
	})
	.parse(Object.fromEntries(Object.entries(process.env).filter(([, value]) => value !== '')));

export default env;
```

An empty value counts as unset, so a required variable fails with its name when
it is missing or blank, and an optional one reads as `undefined`. Commit the
reader: it is what validates the environment wherever the code runs, including
CI, where no values file exists.

### 5. Sync with storage

```bash
# Upload to the project's storage
env-manager up

# Download from it
env-manager down

# Delete the remote project secret while leaving local files unchanged
env-manager rm

# Print the stored secret payload for a project
env-manager print
env-manager print my-project
env-manager print my-project -e staging
```

## Storage

A project's schema and environments are stored in AWS Secrets Manager or in a
Cloudflare R2 bucket. The `.env` names which:

```bash
# env-manager: my-app
# env-manager storage: r2
```

Without the directive a project is stored in AWS, which is what every `.env`
written before the directive means. Both storages hold the same payload: one
shared schema and one values/files payload per environment, under
`env-manager/<project-name>`. Global defaults live in each storage separately.

`env-manager set storage r2` moves a project: it copies every stored
environment to the new storage, records the directive in `.env` and in the
stored schema, and leaves the old copy in place. Commit the `.env`, then delete
the old copy with `env-manager rm <project> --storage aws` once every checkout
has the new `.env`. It refuses to overwrite a project the new storage already
holds.

A command run where no `.env` names the project looks in AWS unless told
otherwise: `env-manager down -p my-app --storage r2`,
`env-manager list --storage r2`, `env-manager init --storage r2`. Passing a
`--storage` that disagrees with the project's own `.env` is an error, except
for commands that only name a project, such as `print`, `rm` and `env list`.

When it starts, the CLI loads its own settings, each file overriding the one
before: `.env` and `.env.local` from the env-manager package directory (a source
checkout), then `~/.config/env-manager/.env` (`$XDG_CONFIG_HOME/env-manager/.env`
when that is set). Empty values never clear what the shell provides. It does not
load `.env*` files from whatever directory you run it in. A global install from
npm has no `.env.local` of its own, so its credentials go in the config file.

### AWS Secrets Manager

```bash
# ~/.config/env-manager/.env
AWS_ACCESS_KEY_ID=...
AWS_SECRET_ACCESS_KEY=...
AWS_REGION=us-east-1
OPENROUTER_MANAGEMENT_KEY=... # only for new-key OPENROUTER_API_KEY
```

Without them, the AWS SDK credential chain (environment, `~/.aws`, SSO) still
applies, but the region must come from `AWS_REGION` or `AWS_DEFAULT_REGION`.
Existing single-environment secrets are treated as `local`.

### R2 storage

```bash
# ~/.config/env-manager/.env
R2_ACCOUNT_ID=...          # the Cloudflare account id
R2_ACCESS_KEY_ID=...
R2_SECRET_ACCESS_KEY=...
R2_BUCKET=env-manager
```

All four are required. Each project is one object,
`env-manager/<project-name>.json`, read and written through R2's S3 API.

Use a private bucket and an R2 API token with **Object Read & Write** on that
bucket only, so the credential on your machine reaches nothing else in the
account. The dashboard shows the access key pair when you create the token.
For a token created through the Cloudflare API, the access key id is the
token's `id` and the secret access key is the SHA-256 hash of its `value`.

R2 encrypts objects at rest with keys Cloudflare manages. It has no object
versioning, so a stored environment that `up` overwrites cannot be recovered
from R2.

## File Structure

| File                           | Purpose                                                                |
| ------------------------------ | ---------------------------------------------------------------------- |
| `.env`                         | Schema, defaults, and env-manager config (committed to git)            |
| `.env.local`                   | Default `ts` values file and non-`ts` environment selector             |
| `.env.override`                | Checkout-local overrides applied to target child outputs (git-ignored) |
| `Config/LocalSecrets.xcconfig` | Common Swift/Xcode values file                                         |
| `src/env.ts`                   | Generated typed env access for `ts` mode                               |

## License

MIT
