# Configured MCP Servers & Usage Rules

## Active MCPs
- **`factory-session-hub` (Local Stdio MCP — `.agents/plugins/factory-loop/mcp_config.json`):**
  - **When to use:** Used by the Orchestrator (`factory_session_dispatch`, `factory_session_list`, `factory_session_get_status`, `factory_session_send_feedback`, `factory_session_teardown`, `factory_resolve_incident`) and isolated Subagent Workers (`factory_worker_check_inbox`, `factory_worker_progress`, `factory_worker_report`, `factory_report_incident`) to coordinate git worktrees, heartbeats, PR review gates, and environment incidents.
  - **Rules:** Never edit `.factory/sessions/*` files manually. Workers must report progress at startup and after major steps, and must never poll `factory_worker_check_inbox` in a loop. Note: reload/restart Antigravity once after running `install.py` before starting Orchestrator Mode so `factory_session_list` is injected.

- **GitHub CLI (`gh` v2.105.0 — CLI integration for GitHub Issues, Milestones & PRs):**
  - **When to use:** One-way mirroring of `.factory/BACKLOG.md` Milestones and Issues to `Rouxxel/repilot` on GitHub (`workflow-rules.md` §8), opening Pull Requests (`Closes #<n>`), inspecting GitHub Actions CI checks (`gh pr checks`, `gh run view`), and merging approved PRs in Orchestrator Mode.
  - **Rules:** `.factory/BACKLOG.md` is always the authoritative source of truth (one-way mirror only). Workers may push feature branches and open/update PRs, but **never** merge PRs or force-push `main`; only the Orchestrator merges after passing the Review Gate. If `gh auth status` is unauthenticated or blocked by network/sandbox, degrade gracefully per `workflow-rules.md` §7–8 without failing code progress.
