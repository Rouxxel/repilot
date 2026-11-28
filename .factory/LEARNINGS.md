# Project Learnings & Gotchas

> **Rule:** Keep this file concise (under 30 bullet points). Only add reusable, non-obvious technical gotchas discovered during execution (e.g., build quirks, test environment rules, library pitfalls). Every subagent must read this before starting work.

## Environment & Tooling
- **Windows PowerShell 5.1 Shell Syntax:** The default shell is Windows PowerShell 5.1, where `&&` is NOT a valid statement separator (causes `ParserError`). Chain commands with `; if ($LASTEXITCODE -eq 0) { ... }` instead of `&&`. When opening PRs via `gh pr create`, pipe a single-quoted here-string (`@' ... '@ | gh pr create --title "..." --body-file -`) so PowerShell does not eat backticks or split quotes.
- **Worktree Path Discipline in Subagents:** Each `run_command` session starts in the main workspace (`C:\Users\Acer\Documents\GitHub\repilot`), so every worker command MUST start with `Set-Location '<worktreePath>';` and every `read_file`/`write_file`/`edit_file` path MUST target `<worktreePath>\...` — never touch the main repo checkout.
- **Protected `.agents/` Folder:** Antigravity protects `.agents/` against unapproved shell writes (`PermissionError`), while normal project directories (`backend/`, `frontend/`, `documentation/`, `.factory/`) and `git` / `gh` commands work directly.
- **Antigravity MCP Plugin Location:** Antigravity loads workspace MCP servers from `.agents/plugins/factory-loop/mcp_config.json` (already hot-loaded as `factory-loop_factory-session-hub`).

## Codebase & Architecture Gotchas
- **Pytest `tmp_path` on Windows Sandbox:** Default `%TEMP%\pytest-of-<user>` raises `PermissionError` (`WinError 5`) on Windows; `backend/tests/conftest.py` automatically redirects `basetemp` to `backend/.pytest_tmp` (gitignored).
- **Zero-Branding Test Guard (`test_foundation_and_branding.py`):** `backend/tests/test_foundation_and_branding.py` recursively scans every file inside `backend/` and fails if any file path or content contains `rest api template`, `example_router`, `models_example`, `specific_router_group`, `example_endpoint`, `general_data`, `subsection`, or `redis` — never re-introduce any of those substrings inside `backend/`!
- **Vitest `jsdom` File Resolution:** In `frontend/src/__tests__/`, Vitest's `jsdom` environment rewrites `import.meta.url` to `http://localhost:3000/...`; use `node:path` `resolve(__dirname, ...)` when reading local fixture files in frontend tests.
- **Frontend `import.meta.env` Typing:** `frontend/tsconfig.json` explicitly scopes `types` (`vitest/globals`, `@testing-library/jest-dom`, `node`) without `vite/client`, so type `import.meta` via an explicit intersection (`ImportMeta & { readonly env?: Record<string, string | undefined> }`).
- **Multipart Upload Field Names (`client.ts` <-> `M2-07`):** `POST /api/v1/visits/{visitId}/photos` sends `files`; `POST /api/v1/visits/{visitId}/voice-note` sends `audio` and `fallback_text`.
