# Project Learnings & Gotchas

> **Rule:** Keep this file concise (under 30 bullet points). Only add reusable, non-obvious technical gotchas discovered during execution (e.g., build quirks, test environment rules, library pitfalls). Every subagent must read this before starting work.

## Environment & Tooling
- **Windows PowerShell 5.1 Shell Syntax:** The default shell is Windows PowerShell 5.1, where `&&` is NOT a valid statement separator (causes `ParserError`). Chain commands with `; if ($LASTEXITCODE -eq 0) { ... }` instead of `&&`.
- **Worktree Path Discipline in Subagents:** Each `run_command` session starts in the main workspace (`C:\Users\Acer\Documents\GitHub\repilot`), so every worker command MUST start with `Set-Location '<worktreePath>';` and every `read_file`/`write_file`/`edit_file` path MUST target `<worktreePath>\...` — never touch the main repo checkout.
- **Protected `.agents/` Folder:** Antigravity protects `.agents/` against unapproved shell writes (`PermissionError`), while normal project directories (`backend/`, `frontend/`, `documentation/`, `.factory/`) and `git` / `gh` commands work directly.
- **Antigravity MCP Plugin Location:** Antigravity loads workspace MCP servers from `.agents/plugins/factory-loop/mcp_config.json` (already hot-loaded as `factory-loop_factory-session-hub`).

## Codebase & Architecture Gotchas
- *(None yet)*
