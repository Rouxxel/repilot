# Skill: Milestone / Project Closeout (Closeout Mode)

## Objective
When every issue of a milestone is `DONE` — and again when the whole backlog is `DONE` — verify the merged work actually delivers the milestone goal, bring the specs and project memory up to date, and report before the next milestone begins. Issues can pass individually while the milestone fails together; this is the check that catches it.

## Step 1: Confirm Scope
- Every issue in the milestone is `DONE` in `.factory/BACKLOG.md`, and no session is in flight (`factory_session_list`, or `SESSION_STATE.md` without session tools).
- **Milestone closeout:** later milestones still have `TODO` issues.
- **Final closeout:** the entire backlog is `DONE`, Follow-ups included.

## Step 2: Verify the Goal on the Base Branch
Verify on the merged base branch, never inside a worktree:
1. Re-read the milestone **Goal** and the `PRD.md` requirements it covers.
2. Run the project's full verification from `TECH_STACK.md` on the base branch (build, full test suite, lint, typecheck) — not just what each issue ran.
3. Walk any milestone-level criteria that single issues could not cover (end-to-end flows, integration between separately merged features).
- **Something fails:** create a blocking bugfix issue per `triage-request.md`, tell the user, and get it fixed (Orchestrator Step 2, dispatched with `bugfix-issue.md`) before the next milestone starts. Never start a new milestone on a broken base branch.

## Step 3: Spec Drift Check
Compare the real directory tree, modules, and commands against `ARCHITECTURE.md` and `TECH_STACK.md`:
- **Intentional divergence** (the shipped design deliberately differs): update the spec to match reality and list the edits in the report.
- **Unintentional drift** (dead code, misplaced modules, undocumented dependencies or commands): create follow-up issues per `triage-request.md`.

## Step 4: Consolidate Memory
- Deduplicate `.factory/LEARNINGS.md`; keep one bullet per gotcha.
- Promote a learning into `steering/coding-standards.md` only when it applies to every issue; otherwise leave it in `LEARNINGS.md`.

## Step 5: Record & Report
Append a line under **Milestone Closeouts** in `.factory/SESSION_STATE.md`: date, milestone, goal met / not met, spec edits, issues created.
Then report to the user: what shipped, which criteria were verified and how, unmet items, spec updates, new issues, and open incidents.
- **Milestone closeout:** if the goal is met and nothing needs a decision, continue to the next ready issues (mention that the user can say stop). If criteria are unmet or a trade-off needs deciding, ask first.
- **Final closeout:** set `SESSION_STATE.md`'s Phase to `COMPLETE` and report the state of the whole project. A release tag or changelog is an option to offer — never create tags or releases without asking.
