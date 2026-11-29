---
'@stefan.inc/env-manager': minor
---

Projects can be stored in a Cloudflare R2 bucket instead of AWS Secrets Manager: add `# env-manager storage: r2` to `.env`, or run `env-manager set storage r2` to move a stored project with every environment. R2 needs `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` and `R2_BUCKET` in `~/.config/env-manager/.env`. A `.env` without the directive still means AWS, and `--storage` reaches a project that has no `.env` in the current directory.

`env-manager sync cloudflare <env>` sets a Worker's secrets from a stored environment through wrangler, taking the names from a `# env-manager sync.cloudflare: A,B,C?` line in `.env` (`sync.github` does the same for `sync github`), and `env-manager run [--env <env>] -- <command>` runs a command with the values in its environment (`env-manager values` prints them as JSON), so project scripts no longer parse values files or `print` output. Both `sync` commands gain `--optional` and `--check`, which names the secrets the host lacks and exits 1.
