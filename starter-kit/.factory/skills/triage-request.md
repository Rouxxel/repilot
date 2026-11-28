# Skill: Triage New Work into the Backlog (Triage Mode)

## Objective
Turn a new request (bug report, feature idea, change, or chore) into correctly scoped and scheduled issues in an **existing** `.factory/BACKLOG.md` — or answer directly when no work is needed. Run this instead of Planning Mode whenever a backlog already exists. The Orchestrator also uses this skill for follow-up issues discovered during execution.

## Step 1: Load Context
Read `.factory/BACKLOG.md` (all issues, statuses, and the Execution Schedule table), `.factory/PRD.md`, `.factory/ARCHITECTURE.md`, and `.factory/LEARNINGS.md`. Check what is in flight right now (`.factory/SESSION_STATE.md`, or `factory_session_list` if the session tools are available).

## Step 2: Classify the Request
- **Already covered:** An existing issue covers the request. Say so and point to it; offer to widen that issue's Acceptance Criteria instead of duplicating it.
- **Bug:** Something already built behaves wrong -> write a **bugfix issue** (Step 3a).
- **Change / small feature:** Fits the existing specs and needs roughly 1-3 issues -> write **feature issue(s)** (Step 3b).
- **Large feature:** Changes scope, adds modules, or contradicts `PRD.md` / `ARCHITECTURE.md` -> **update the specs first** (Step 3c), then write the issues.
- **Question / no work needed:** Answer directly; add nothing to the backlog.

## Step 3: Scope It
### 3a. Bugfix Issues
Write the issue so a `bugfix-issue.md` worker can reproduce-first:
- Observed vs. expected behavior, exact repro steps or error text, and the suspected files.
- Under `**Status:**`, add a Type field marking it as a bugfix: `Type: BUGFIX`. This makes the Orchestrator dispatch it with `bugfix-issue.md` instead of `subagent-worker.md`.

### 3b. Feature Issues
Follow every Core Rule of `decompose-backlog.md` (single-session scope, explicit Target Files, testable Acceptance Criteria, Verification Command). No `Type` field needed (defaults to feature work).

### 3c. Large Features
Never let a big request bypass the specs.
1. Draft a delta PRD: append a `## Delta: <name>` section to `.factory/PRD.md` (or create `.factory/PRD-<slug>.md` and link it from the main PRD).
2. Update `ARCHITECTURE.md` and `TECH_STACK.md` wherever boundaries, contracts, or commands change.
3. Get the user's approval on the spec changes, then write the issues per Step 3b.

## Step 4: Schedule It
Apply `schedule-dag.md`'s rules to every new issue and add its row to the Execution Schedule table:
- **Placement:** bugs and work that fits no milestone's goal go in a `## Follow-ups` milestone at the end of `BACKLOG.md` (IDs `F-01`, `F-02`, ...). Work that fits an upcoming milestone's goal joins that milestone with the next free `MX-NN` ID.
- **Depends On:** contract and foundational dependencies as usual; every new issue that opens a PR depends on the CI workflow issue; a new issue touching files of an `IN_PROGRESS` or `WAITING_FOR_REVIEW` issue must list that issue — never leave new work free to collide with work already in flight.
- **Urgency:** to land a new issue before existing `TODO` work (e.g. a bugfix for a failure that would fail CI), place it earlier and add it to the `Depends On` of the issues it must precede.
- **Conflicts With:** fill in symmetrically on both issues, including in-flight ones.
- Re-run the self-checks: zero circular dependencies, the CI rule, symmetric `Conflicts With`.

## Step 5: Mirror, Report & Hand Off
Mirror each new issue to GitHub per `steering/workflow-rules.md` §8 and write the returned number into its block as `**GitHub:** #<n>` (`Follow-ups` issues go under a `Follow-ups` GitHub milestone or label).
Then tell the user what was added (issue IDs, milestone, where each lands in the schedule) plus any spec updates, and update `SESSION_STATE.md`'s Next Action. If you are the Orchestrator, simply resume the loop — the new `TODO` issues are picked up by normal ready-issue selection.
