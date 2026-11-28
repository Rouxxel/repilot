# Project Learnings & Gotchas

> **Rule:** Keep this file concise (under 30 bullet points). Only add reusable, non-obvious technical gotchas discovered during execution (e.g., build quirks, test environment rules, library pitfalls). Every subagent must read this before starting work.

## Environment & Tooling
- **Windows / Antigravity Sandbox in `Documents/`:** Read-only shell commands and built-in file tools (`read_file`, `write_file`, `edit_file`) work directly, but shell commands that mutate files, `.git/`, or `.agents/` inside `C:\Users\...\Documents\GitHub\repilot` fail with `UnauthorizedAccessException` in the sandbox and require `BypassSandbox: true`.
- **Antigravity MCP Plugin Location:** Antigravity loads workspace MCP servers from `.agents/plugins/factory-loop/mcp_config.json` (registered via `install.py --host antigravity`), not `.agents/mcp_config.json`. Restart/reload Antigravity after first running `install.py` so `factory-session-hub` tools load.

## Codebase & Architecture Gotchas
- *(None yet)*
