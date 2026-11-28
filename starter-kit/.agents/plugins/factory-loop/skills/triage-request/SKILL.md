---
name: triage-request
description: Triage new work into an existing BACKLOG.md - classify a bug report, feature idea, or change, write properly scheduled issues (Follow-ups milestone, Depends On / Conflicts With), and update the specs first for large features. Use when the user asks for new work after the backlog already exists.
---

Read and follow `.factory/skills/triage-request.md` (the source of truth). If the `factory-session-hub` MCP tools are available, call `factory_session_list` in Step 1 to see which issues are `IN_PROGRESS` or `WAITING_FOR_REVIEW` before assigning `Depends On` / `Conflicts With`; otherwise read `.factory/SESSION_STATE.md`.
