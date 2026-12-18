---
'@stefan.inc/env-manager': minor
---

`generate` now runs the selected TypeScript readers and Swift check scripts with their local settings, even when the files are unchanged. Install Zod 4 in each TypeScript workspace before generation. Missing dependencies or required settings now return an error and leave the files available to fix.
