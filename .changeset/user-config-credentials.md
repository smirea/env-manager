---
'@stefan.inc/env-manager': minor
---

env-manager now reads its own credentials from `~/.config/env-manager/.env` (or `$XDG_CONFIG_HOME/env-manager/.env`) after the package's `.env` and `.env.local`, so a global install from npm can reach AWS and OpenRouter. Missing-credential errors name that file. `gen --check` says so plainly when a project generates no files.
