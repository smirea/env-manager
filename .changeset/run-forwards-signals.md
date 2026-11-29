---
'@stefan.inc/env-manager': patch
---

`env-manager run` forwards SIGINT, SIGTERM and SIGHUP to the command it started, so stopping env-manager stops a long-running command such as a dev server instead of orphaning it.
