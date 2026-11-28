"""factory_status.py -- Live dashboard for factory-loop worker sessions.

Reads the shared session state the `factory-session-hub` MCP server maintains
in ``<main-repo>/.factory/sessions/`` and renders it as a table. Read-only: it
never writes to or locks the session files.

Usage:
    python factory_status.py                  # one-shot table of active sessions
    python factory_status.py --watch          # refresh every 3s (Ctrl+C to exit)
    python factory_status.py sess_m1-02       # full activity of one session
    python factory_status.py --archived       # include torn-down sessions too

Options: ``--repo PATH`` (default: current dir), ``--interval SEC`` (default 3),
``--no-color``. Stdlib only, Python 3.9+.
"""

import argparse
import json
import os
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

STALL_MINUTES = 15

RESET, DIM, RED, YEL, GRN, CYN = "", "", "", "", "", ""
if "--no-color" not in sys.argv and os.environ.get("NO_COLOR") is None:
    if os.name == "nt":
        os.system("")  # enable ANSI on Windows Terminal / modern conhost
    RESET, DIM, RED, YEL, GRN, CYN = (
        "\033[0m", "\033[2m", "\033[31m", "\033[33m", "\033[32m", "\033[36m")


def log_err(msg: str) -> None:
    print(f"[factory_status] {msg}", file=sys.stderr)


def find_repo_root(start: Path) -> Path:
    """Resolve the main repo root, following worktrees via .git file or dir."""
    cur = start.resolve()
    for cand in (cur, *cur.parents):
        git = cand / ".git"
        if git.is_dir():
            return cand
        if git.is_file():  # worktree: "gitdir: <main>/.git/worktrees/<name>"
            target = git.read_text(encoding="utf-8").split(":", 1)[1].strip()
            main_git = Path(target)
            for _ in range(2):  # .../.git/worktrees/<name> -> .../.git -> repo root
                if main_git.name in ("worktrees", ".git") or main_git.parent.name == "worktrees":
                    main_git = main_git.parent
            # main_git now points at the worktree's gitdir; climb to the real .git
            while main_git.name != ".git" and main_git.parent != main_git:
                main_git = main_git.parent
            return main_git.parent
    return cur


def read_jsonl(path: Path) -> list:
    if not path.is_file():
        return []
    out = []
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        line = line.strip()
        if line:
            try:
                out.append(json.loads(line))
            except json.JSONDecodeError:
                pass
    return out


def minutes_since(ts: str) -> int:
    try:
        then = datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except (ValueError, AttributeError):
        return -1
    return max(0, int((datetime.now(timezone.utc) - then).total_seconds() // 60))


def fmt_age(ts: str) -> str:
    m = minutes_since(ts)
    if m < 0:
        return "?"
    if m < 60:
        return f"{m}m"
    if m < 1440:
        return f"{m // 60}h{m % 60:02d}m"
    return f"{m // 1440}d"


def load_sessions(sessions_dir: Path, include_archived: bool) -> list:
    dirs = []
    if sessions_dir.is_dir():
        dirs += [d for d in sessions_dir.iterdir()
                 if d.is_dir() and d.name != "archive" and (d / "session.json").is_file()]
    if include_archived:
        arch = sessions_dir / "archive"
        if arch.is_dir():
            dirs += [d for d in arch.iterdir() if d.is_dir() and (d / "session.json").is_file()]
    out = []
    for d in sorted(dirs):
        try:
            s = json.loads((d / "session.json").read_text(encoding="utf-8", errors="replace"))
            s["_dir"] = d
            s["_archived"] = d.parent.name == "archive"
            out.append(s)
        except json.JSONDecodeError:
            log_err(f"skipping unreadable {d / 'session.json'}")
    return out


def open_incidents(sessions_dir: Path) -> list:
    incidents = {}
    for ev in read_jsonl(sessions_dir / "incidents.jsonl"):
        inc = incidents.get(ev.get("id"))
        if ev.get("event") == "open":
            incidents[ev["id"]] = {**ev, "occurrences": 1, "sessions": [ev["sessionId"]] if ev.get("sessionId") else []}
        elif inc and ev.get("event") == "repeat":
            inc["occurrences"] += 1
            if ev.get("sessionId") and ev["sessionId"] not in inc["sessions"]:
                inc["sessions"].append(ev["sessionId"])
        elif inc and ev.get("event") == "resolve":
            inc["status"] = "RESOLVED"
    return [i for i in incidents.values() if i.get("status") != "RESOLVED"]


def status_text(s: dict) -> tuple:
    """Return (status string, color) for one session record."""
    if s.get("_archived"):
        return "ARCHIVED", DIM
    status = s.get("status") or "?"
    if status == "BLOCKED":
        suffix = f" ({s['blockerType']})" if s.get("blockerType") else ""
        return status + suffix, RED
    if status == "WAITING_FOR_REVIEW":
        return status, YEL
    if status == "CHANGES_REQUESTED":
        return f"{status} (R{s.get('reviewRound', 0)})", YEL
    if status == "IN_PROGRESS":
        contact = s.get("lastWorkerContactAt")
        age = minutes_since(contact) if contact else minutes_since(s.get("createdAt", ""))
        if age >= STALL_MINUTES:
            return "IN_PROGRESS (STALLED)", RED
        return status, GRN
    return status, ""


def render_table(repo_root: Path, include_archived: bool) -> str:
    sessions_dir = repo_root / ".factory" / "sessions"
    sessions = load_sessions(sessions_dir, include_archived)
    lines = [
        f"{CYN}factory status{RESET} - {repo_root}   {DIM}{datetime.now().strftime('%H:%M:%S')}"
        f" - {len(sessions)} session(s){RESET}",
        "",
    ]
    if not sessions:
        lines.append(f"  {DIM}No sessions yet.{RESET}")
    else:
        header = f"{'SESSION':<14} {'ISSUE':<8} {'STATUS':<28} {'CI':<18} {'CONTACT':<8} LAST PROGRESS"
        lines += [DIM + header + RESET, DIM + "-" * len(header) + RESET]
        for s in sessions:
            status, color = status_text(s)
            ci = s.get("ciStatus") or "-"
            contact = fmt_age(s["lastWorkerContactAt"]) if s.get("lastWorkerContactAt") else "never"
            prog = (s.get("lastProgress") or {}).get("note") or ""
            lines.append(
                f"{s.get('sessionId', '?'):<14} {s.get('issueId', '?'):<8} {color}{status:<28}{RESET} "
                f"{ci:<18} {contact:<8} {DIM}{prog[:60]}{RESET}"
            )
    incidents = open_incidents(sessions_dir)
    lines.append("")
    if incidents:
        lines.append(f"{RED}Open incidents:{RESET}")
        for i in incidents:
            human = " [needs you]" if i.get("needsHuman") else ""
            occ = f" x{i['occurrences']}" if i.get("occurrences", 1) > 1 else ""
            lines.append(f"  {i['id']} {i.get('category', '?')}{occ} {i.get('summary', '')[:70]}{human}")
    else:
        lines.append(f"{DIM}No open incidents.{RESET}")
    return "\n".join(lines)


def render_detail(repo_root: Path, session_id: str) -> str:
    sessions_dir = repo_root / ".factory" / "sessions"
    for base in (sessions_dir, sessions_dir / "archive"):
        d = base / session_id
        if (d / "session.json").is_file():
            break
    else:
        raise SystemExit(f"No session {session_id!r} under {sessions_dir}")
    s = json.loads((d / "session.json").read_text(encoding="utf-8", errors="replace"))
    status, color = status_text({**s, "_archived": d.parent.name == "archive"})
    lines = [
        f"{CYN}{session_id}{RESET} - {color}{status}{RESET}",
        f"  issue:    {s.get('issueId')}   branch: {s.get('branchName')}   review round: {s.get('reviewRound', 0)}",
        f"  worktree: {s.get('worktreePath')}",
        f"  PR:       {s.get('prUrl') or '-'}   CI: {s.get('ciStatus') or '-'}",
        f"  created:  {s.get('createdAt')}   last contact: {s.get('lastWorkerContactAt') or 'never'}",
    ]
    if s.get("blockedReason"):
        lines.append(f"  {RED}blocked: {s['blockedReason']}{RESET}")
    if s.get("ciDetails"):
        lines.append(f"  ci details: {s['ciDetails'][:200]}")

    progress = read_jsonl(d / "progress.jsonl")
    lines.append(f"\n{CYN}progress trail{RESET} ({len(progress)}):")
    for p in progress[-15:]:
        lines.append(f"  {DIM}{p.get('at', '?'):<21}{RESET} {p.get('note', '')}")

    inbox = read_jsonl(d / "inbox.jsonl")
    if inbox:
        lines.append(f"\n{CYN}inbox{RESET} ({len(inbox)} message(s), worker read {s.get('inboxReadCount', 0)}):")
        for m in inbox[-5:]:
            kind = f"{m.get('kind', '?')}" + (f" R{m['round']}" if m.get("round") else "")
            preview = " ".join((m.get("markdown") or "").split())[:110]
            lines.append(f"  {DIM}{m.get('createdAt', '?'):<21} [{kind}]{RESET} {preview}")

    reports = read_jsonl(d / "reports.jsonl")
    if reports:
        lines.append(f"\n{CYN}reports{RESET} ({len(reports)}):")
        for r in reports[-3:]:
            detail = (
                r.get("blockedReason")
                or r.get("ciDetails")
                or r.get("testResults")
                or r.get("prUrl")
                or ""
            )
            ci_tag = f" [CI:{r['ciStatus']}]" if r.get("ciStatus") else ""
            lines.append(
                f"  {DIM}{r.get('at', r.get('createdAt', '?')):<21}{RESET} "
                f"{r.get('status', '?')}{ci_tag} - {' '.join(str(detail).split())[:110]}"
            )
    wt = s.get("worktreePath")
    if wt and not s.get("_archived") and s.get("status") == "IN_PROGRESS":
        lines += ["", f"{DIM}Watch it live: open a terminal in {wt} and start your AI tool there.{RESET}"]
    return "\n".join(lines)


def main() -> None:
    ap = argparse.ArgumentParser(description="Live dashboard for factory-loop worker sessions.")
    ap.add_argument("session", nargs="?", help="Show one session's full activity.")
    ap.add_argument("--repo", default=".", help="Repo path (default: current directory).")
    ap.add_argument("-w", "--watch", action="store_true", help="Refresh continuously (Ctrl+C to exit).")
    ap.add_argument("--interval", type=float, default=3.0, help="Watch refresh seconds (default 3).")
    ap.add_argument("--archived", action="store_true", help="Include torn-down sessions.")
    ap.add_argument("--no-color", action="store_true", help="Disable ANSI colors.")
    args = ap.parse_args()

    repo_root = find_repo_root(Path(args.repo))
    if args.session:
        print(render_detail(repo_root, args.session))
        return
    if not args.watch:
        print(render_table(repo_root, args.archived))
        return
    try:
        while True:
            out = render_table(repo_root, args.archived)
            print("\033[H\033[2J" if os.name != "nt" else "", end="")
            if os.name == "nt":
                os.system("cls")
            print(out)
            print(f"\n{DIM}refreshing every {args.interval:g}s - Ctrl+C to exit{RESET}")
            time.sleep(args.interval)
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
