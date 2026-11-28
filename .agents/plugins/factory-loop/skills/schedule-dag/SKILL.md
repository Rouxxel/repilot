---
name: schedule-dag
description: Analyze dependencies and file conflicts across .factory/BACKLOG.md issues, marking each SERIAL or PARALLEL with Depends On, Conflicts With, and a top-level Execution Schedule table. Use immediately after decompose-backlog or when scheduling new issues.
---

Read and follow `.factory/skills/schedule-dag.md` (the source of truth). Verify zero circular dependencies, symmetric `Conflicts With` links, explicit symbol ownership on any parallel shared files, and that every post-CI issue depends on the `SERIAL` CI workflow issue.
