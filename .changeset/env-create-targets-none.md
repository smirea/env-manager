---
'@stefan.inc/env-manager': minor
---

Adds `env-manager env create <env> [--from <env>] [--set NAME=VALUE]`, which stores a new environment from the current values (or another stored one) with overrides, without switching the checkout to it. Adds `# env-manager targets: none` for variables no target receives, such as deploy credentials that only `run`, `values` and `sync` read.
