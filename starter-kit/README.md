# AI Starter Kit (Spec-Driven Development with Milestones & Issues)

A portable, AI-agnostic starter kit that you copy into a repository and let your AI assistant bootstrap, plan, and execute using isolated subagent sessions.

## System Architecture

```mermaid
flowchart TD
    subgraph Kit["Phase 1 - Reusable Starter Kit (Copy-Paste)"]
        AGENTS["AGENTS.md"]
        STEER[".factory/steering/<br/>workflow-rules.md<br/>coding-standards.md<br/>spec-blueprints.md"]
        SKILLS[".factory/skills/<br/>onboard-repo.md<br/>decompose-backlog.md<br/>schedule-dag.md<br/>triage-request.md<br/>orchestrator.md<br/>closeout-milestone.md<br/>subagent-worker.md<br/>bugfix-issue.md"]
    end

    EXISTING["Existing Undocumented Repo<br/>(Brownfield)"]
    USER["New request after planning<br/>(bug / feature / change)"]
    GH["GitHub Issues + Milestones<br/>(one-way mirror)"]

    subgraph Plan["Phase 2 - Planning (Project-Specific Specs)"]
        SPECS["PRD.md + ARCHITECTURE.md<br/>TECH_STACK.md + MCPS.md"]
        BACKLOG["BACKLOG.md<br/>(Milestones + Issues, Serial/Parallel)"]
    end

    subgraph Exec["Phase 3 - Execution (Issue by Issue)"]
        ORCH["Orchestrator Session<br/>(Reads SESSION_STATE.md & LEARNINGS.md)"]
        WT1["Worktree + Subagent 1<br/>(Ready Issue A)"]
        WT2["Worktree + Subagent 2<br/>(Ready Issue B)"]
        PR["PRs + Green CI + Orchestrator Review"]
        MAIN[("Base Branch - Merged")]
        CLOSEOUT["Milestone Closeout<br/>(goal vs PRD, drift check, report)"]
    end

    AGENTS --> STEER
    AGENTS --> SKILLS
    STEER -->|"Blueprints"| SPECS
    SKILLS -->|"onboard-repo"| EXISTING
    EXISTING -->|"Baseline TECH_STACK, ARCHITECTURE, MCPS, LEARNINGS"| SPECS
    SPECS -->|"decompose-backlog + schedule-dag"| BACKLOG
    USER -->|"triage-request"| BACKLOG
    BACKLOG -.->|"mirrored"| GH
    BACKLOG --> ORCH
    ORCH -->|"Serial or Parallel Dispatch"| WT1
    ORCH -->|"Parallel Dispatch"| WT2
    WT1 --> PR
    WT2 --> PR
    PR -->|"Approved"| MAIN
    PR -->|"Closes #N"| GH
    MAIN -->|"Update BACKLOG, LEARNINGS and SESSION_STATE"| ORCH
    MAIN -->|"Milestone DONE"| CLOSEOUT
    CLOSEOUT -->|"Verified - next milestone"| ORCH
```

### Per-Issue Subagent & Quality Gate Loop

```mermaid
sequenceDiagram
    participant O as Orchestrator
    participant W as Subagent (Isolated Worktree)
    participant CI as GitHub / CI

    O->>W: Assign Issue + Specs + LEARNINGS.md
    loop Local Verification (Max 5 tries)
        W->>W: Implement or Reproduce, then Build, Lint, Test
    end
    W->>CI: Push Branch and Open PR
    loop CI Gate (Max 3 fix attempts)
        W->>CI: Check CI status
        CI-->>W: CI result
        opt CI failed
            W->>CI: Inspect logs and push fix
        end
    end
    W->>O: Worker Report (Green CI and PR Link)
    O->>O: Review Diff vs ARCHITECTURE and BACKLOG
    alt Changes Requested (Max 3 rounds)
        O->>W: Send Review Feedback to Same Session
        W->>CI: Push fix and re-verify Green CI
        W->>O: Updated Worker Report
    else Approved
        O->>CI: Merge PR
        O->>W: Close Session and Remove Worktree
    end
```

---

## Folder Layout

```text
starter-kit/
├── README.md                          # You are here
├── AGENTS.md                          # Universal entry point & "Handle It" bootstrap rules
├── .agents/plugins/factory-loop/      # Optional session plugin (MCP tools for worktree sessions & messaging)
│   ├── plugin.json                    # Plugin manifest
│   ├── scripts/
│   │   ├── factory_session_mcp.py     # Stdio MCP server: sessions, worktrees, Orchestrator <-> subagent mailbox
│   │   ├── install.py                 # Registers the MCP server in each AI tool's config
│   │   └── factory_status.py          # Read-only live dashboard of worker sessions (--watch)
│   ├── skills/                        # Thin adapters pointing to .factory/skills/
│   │   ├── orchestrator/SKILL.md
│   │   ├── triage-request/SKILL.md
│   │   ├── closeout-milestone/SKILL.md
│   │   ├── subagent-worker/SKILL.md
│   │   └── review-gate/SKILL.md
│   └── rules/AGENTS.md                # Points tools back to AGENTS.md and .factory/steering/
└── .factory/
    ├── LEARNINGS.md                   # Cross-session gotchas log (read by every subagent)
    ├── SESSION_STATE.md               # Orchestrator checkpoint for instant session resume
    ├── steering/
    │   ├── workflow-rules.md          # Universal guardrails, Hard Red Lines, & MCP rules
    │   ├── coding-standards.md        # Stack-agnostic implementation and quality standards
    │   └── spec-blueprints.md         # Blank templates for project-specific specs
    └── skills/
        ├── onboard-repo.md            # Reverse-engineers baseline specs for an existing undocumented repo
        ├── decompose-backlog.md       # Breaks specs into atomic milestones & issues
        ├── schedule-dag.md            # Marks each issue Serial or Parallel (deps + file conflicts)
        ├── triage-request.md          # Scopes & schedules new bugs/features into an existing backlog
        ├── orchestrator.md            # Dispatches ready issues, manages worktrees, retries, and PR reviews
        ├── closeout-milestone.md      # Verifies each finished milestone's goal before the next begins
        ├── subagent-worker.md         # Executes a single feature/task issue through green CI
        └── bugfix-issue.md            # Reproduce-first workflow for bugfix issues
```

When run on a project, the AI generates project-specific files inside `.factory/`:
- `PRD.md` — Product scope, user flows, and non-goals
- `ARCHITECTURE.md` — Directory layout, module boundaries, contracts, and shared files
- `TECH_STACK.md` — Stack details and exact build, lint, and test commands
- `MCPS.md` — Active MCP servers and when agents should use them
- `BACKLOG.md` — Generated milestones, issues, dependencies, and per-issue schedule

---

## Step-by-Step Workflow on Any New Project

### Step 1: Copy-Paste the Starter Kit into Your Repo
Copy `AGENTS.md` and the `.factory/` folder from `starter-kit/` into the root of your target repository. To use the optional session plugin (worktree sessions and Orchestrator ↔ subagent messaging over MCP), also copy the `.agents/` folder.

#### Optional: Register the Session Plugin
AI tools don't pick up MCP servers just because the plugin folder is in the repo. Each tool reads MCP servers from its own config file. Register the plugin once per tool by running the installer from the repository root (or ask your AI to run it during the Tool Adaptation step in `AGENTS.md`):

```bash
python .agents/plugins/factory-loop/scripts/install.py                # auto-detect tools
python .agents/plugins/factory-loop/scripts/install.py --host claude  # or: cursor, vscode, kiro, devin, antigravity, codex
```

Run it with `--help` or read the docstring at the top of `install.py` for all options (`--dry-run`, `--uninstall`, `--list-hosts`, ...). The generated config contains absolute paths for your machine, so keep it out of version control or have each teammate run the installer.

> **Warning: You will most likely need to restart your AI session.** Most tools only read their MCP config at startup, so the `factory_*` tools won't appear in the session that ran the installer. Fully restart or reload the tool (not just open a new chat), approve the `factory-session-hub` server if the tool asks, and confirm that `factory_session_list` is available before starting Orchestrator Mode.

### Step 2: Bootstrap & Co-Author Your Project Specs
Open your AI coding tool in the repository and tell it to read `AGENTS.md` and help you create the project-specific planning docs:
- `.factory/PRD.md`
- `.factory/ARCHITECTURE.md`
- `.factory/TECH_STACK.md`
- `.factory/MCPS.md`

Iterate with the AI until requirements, directory structure, API/data contracts, and build/test commands are unambiguous. *(Spend most of your upfront time here—clear boundaries prevent subagent drift later.)*

> **Existing codebase with no `.factory/` docs?** Skip the from-scratch interview. Ask your AI to run `.factory/skills/onboard-repo.md`. It inspects the repo read-only and generates fact-based baseline `TECH_STACK.md`, `ARCHITECTURE.md`, `MCPS.md`, and `LEARNINGS.md` (unverifiable commands are marked `[VERIFY WITH USER]`). It then asks whether you are adding a **new feature** (draft a delta `PRD.md`, then continue at Step 4) or fixing a **specific bug** (run `bugfix-issue.md`, or add it to `BACKLOG.md` for the Orchestrator).

### Step 3: Enable the Necessary MCPs
Based on what you defined in `.factory/MCPS.md` (e.g., GitHub/Linear for issues & PRs, Context7/docs, Playwright), enable and authenticate those MCP servers in your AI tool before starting execution.

### Step 4: Generate & Schedule Milestones and Issues
Once the planning specs are locked in, instruct your AI to generate the backlog and execution schedule:
1. Run `.factory/skills/decompose-backlog.md` to generate `.factory/BACKLOG.md` with Milestones and atomic, single-session issues.
2. Run `.factory/skills/schedule-dag.md` to mark each issue **Serial** or **Parallel** and record `Depends On` and `Conflicts With` (issues editing the same file run in parallel only if they touch disjoint functions/sections).
3. Review `.factory/BACKLOG.md` to make sure the schedule, dependencies, and target files look right.
4. Once approved, every issue is mirrored to GitHub (one issue per backlog issue, filed under a matching GitHub milestone) so progress is visible on the repo — see "GitHub Issue mirroring" below.

### Step 5: Start Orchestrator Mode & Execute Issues
Tell your AI: **"You are now the Orchestrator. Follow `.factory/skills/orchestrator.md` and begin with the first ready issues."**

From here, the loop runs issue by issue, re-checking which issues are ready after every merge:
1. The Orchestrator spins up a fresh subagent session (in an isolated branch/worktree) for each ready issue using `subagent-worker.md` (or `bugfix-issue.md` for bugs).
2. Each subagent builds, runs local tests/linters (retrying failures), opens a PR, and waits for green CI.
3. The Orchestrator reviews the PR diff against `ARCHITECTURE.md` and `BACKLOG.md`—either sending feedback back into that open subagent session or approving and merging before dispatching the next ready issues.

> **Tip for your first run:** Start with 1–2 small foundational issues so you can verify how your AI tool handles worktrees, MCP calls, and PR creation before scaling up parallel issues.

### Step 6: Milestone Closeouts & New Work
- **Closeout Mode (automatic):** when a milestone's issues are all `DONE`, the Orchestrator runs `.factory/skills/closeout-milestone.md` before starting the next milestone. It re-verifies the milestone goal against `PRD.md` on the merged base branch, checks `ARCHITECTURE.md`/`TECH_STACK.md` for drift, consolidates `LEARNINGS.md`, records the closeout in `SESSION_STATE.md`, and reports. When the whole backlog is done, the final closeout sets the phase to `COMPLETE`.
- **Triage Mode (on demand):** to add work after the backlog exists — a bug you hit, a feature idea, a change — just describe it. Per `AGENTS.md`, the AI runs `.factory/skills/triage-request.md`: it classifies the request, writes properly scheduled issues into `BACKLOG.md` (bugs and loose work go in a `Follow-ups` milestone; large features update the specs first), and the Orchestrator picks the new issues up in its normal loop.

---

## Steering vs. Skills vs. Project Docs

- **Steering (`steering/*.md`):** Reusable behavioral rules, coding standards, Hard Red Lines, and blank spec templates that stay consistent across projects.
- **Skills (`skills/*.md`):** Reusable task playbooks invoked for specific phases (repo onboarding, backlog decomposition, issue scheduling, request triage, orchestration, milestone closeout, feature execution, and bugfixing).
- **State & Memory (`SESSION_STATE.md`, `LEARNINGS.md`):** Live project memory so fresh subagents avoid repeated mistakes and the Orchestrator can resume seamlessly across sessions.
- **Project Docs (`PRD.md`, `ARCHITECTURE.md`, `TECH_STACK.md`, `MCPS.md`, `BACKLOG.md`):** Generated fresh per project so reusable rules stay clean and project details never pollute the kit.

## Cross-Tool Compatibility

`AGENTS.md` acts as the shared entry point across AI tools and instructs the AI to adapt or mirror files into tool-specific paths (such as `CLAUDE.md`, `.cursor/rules/`, or `.kiro/steering/`) when needed.
`.factory/` is the single source of truth for rules, skills, and state. The optional `factory-loop` session plugin only adds MCP tools for worktree sessions and Orchestrator ↔ subagent messaging; its skills point back to `.factory/` instead of copying it. Each AI tool must register the plugin's MCP server in its own config file via `install.py` (see Step 1), followed by a restart of the tool.

**How the Orchestrator and subagents communicate:** every AI session (the Orchestrator and each subagent) runs its own copy of `factory_session_mcp.py`, and all copies share one folder, `<main-repo>/.factory/sessions/`, which is never committed. A subagent records progress with `factory_worker_progress` and reports by calling `factory_worker_report`; the Orchestrator sends review feedback with `factory_session_send_feedback`, and the subagent reads it with `factory_worker_check_inbox`. No background listener is needed: agents only act on their own turns, and your AI tool hands a finished subagent's result back to the Orchestrator, which then reads the full report with `factory_session_get_status`.

**Watching your workers:** run `python .agents/plugins/factory-loop/scripts/factory_status.py --watch` in a side terminal for a live table of every session — issue, status, CI result, last contact, and latest progress note, plus open incidents. `factory_status.py <sessionId>` shows one worker's full trail (progress notes, inbox, reports). It's read-only and needs no MCP. To watch or steer a worker *inside its own session*, ask the Orchestrator for an **interactive worker**: it runs the worker as a normal session in its own terminal window inside the worktree, where you can read along and type. The trade-off: the Orchestrator can't message or resume such a worker itself, so steering goes through you or the worker's next inbox check.

**Blockers outside the code:** when a subagent hits something it can't fix with code (a permission or security block, an expired credential, an API key, rate, quota, or billing limit, a CI/CD or third-party outage), it records an incident with `factory_report_incident` instead of retrying. Open incidents appear in `.factory/SESSION_STATE.md`. The Orchestrator either applies a safe fix that needs no human input, or asks you once with numbered options, then resumes the affected subagents.

**GitHub Issue mirroring:** every backlog issue is mirrored as a GitHub Issue (`[<issue-id>] <title>` with the acceptance criteria as a task list), filed under a GitHub milestone matching its backlog milestone. Each worker's PR includes `Closes #<n>`, so merging closes the mirror automatically, and `BLOCKED` issues get a `blocked` label. The mirror is **one-way**: `BACKLOG.md` stays the source of truth and GitHub state is never read back. It uses the GitHub tooling declared in `.factory/MCPS.md` (`gh` CLI or a GitHub MCP); if none is configured, mirroring is skipped and noted in `SESSION_STATE.md`.

## Troubleshooting

- **A subagent's file write is approved but the file never appears, and the subagent hangs (Windows).** Windows Security's Controlled Folder Access (ransomware protection) protects `Documents`, `Desktop`, and similar folders, and silently blocks programs it doesn't trust, including some AI tools. Check **Windows Security > Virus & threat protection > Protection history** for "Protected folder access blocked", then allow that program under **Manage ransomware protection > Allow an app through Controlled folder access** (needs admin), or keep projects outside protected folders (e.g. `C:\dev\`).
- **Tool permission prompts keep interrupting the loop.** These come from your AI tool, not the kit. Pre-approve the workflow's tools in the tool's own permission settings (e.g. Kiro's `permissions.yaml`), including the `factory-session-hub` MCP tools.
- **CI never starts, or a job fails before any step runs.** Usually billing, spending limits, or runner availability on the CI provider. Workers report it as `INFRA_BLOCKED`; fix it on the provider's side, then tell the Orchestrator to re-run the checks.
