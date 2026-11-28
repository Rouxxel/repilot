---
name: bugfix-issue
description: Execute a single BUGFIX issue inside an isolated git worktree using a reproduce-first workflow (failing regression test -> minimal root-cause fix -> green local checks & CI -> PR). Use when assigned a Type: BUGFIX issue or standalone bug fix.
---

Read and follow `.factory/skills/bugfix-issue.md` and the Session Tools / CI rules in `.factory/skills/subagent-worker.md` (the sources of truth). Always reproduce the bug with a failing automated test before changing application code, then verify locally, reach green CI, and report via `factory_worker_report` when given a `sessionId`.
