---
'@stefan.inc/env-manager': patch
---

`env-manager run` and `env-manager values` now cover every variable `.env` declares, including ones without a type annotation, and any extra name the values file holds, so they give a command what loading `.env` and the values file would. `sync --check` reports the names it found.
