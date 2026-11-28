---
'@stefan.inc/env-manager': minor
---

Add `env-manager gen --check`, which compares what `generate` would write with the files on disk without writing anything. It lists each stale or missing file with a short summary (reader lines that would change, or the names of the values that differ, never the values) and exits 1, or exits 0 when everything matches. `env-manager --version` now prints the installed version.
