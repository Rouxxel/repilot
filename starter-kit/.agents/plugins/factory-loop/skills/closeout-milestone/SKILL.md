---
name: closeout-milestone
description: Run a milestone or project closeout - verify the milestone goal against PRD.md on the merged base branch, check spec drift, consolidate LEARNINGS.md, record the closeout in SESSION_STATE.md, and report. Used by the Orchestrator at each milestone boundary and when the backlog is done.
---

Read and follow `.factory/skills/closeout-milestone.md` (the source of truth). If the `factory-session-hub` MCP tools are available, confirm with `factory_session_list` that no session is in flight before verifying. If closeout verification fails on the base branch, create the blocking bugfix issue per `.factory/skills/triage-request.md` and dispatch it as a normal `BUGFIX` issue before starting the next milestone.
