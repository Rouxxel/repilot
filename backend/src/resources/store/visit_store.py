"""Thread-safe, path-confined atomic JSON persistence for VisitSession state."""

from __future__ import annotations

import re
import shutil
import threading
from pathlib import Path
from typing import Optional

from src.models.visit_models import VisitSession
from src.utils import secure_file_io

BACKEND_DIR = Path(__file__).resolve().parents[3]
DEFAULT_VISIT_STORE_DIR = BACKEND_DIR / "data" / "store" / "visits"
DEFAULT_UPLOADS_DIR = BACKEND_DIR / "data" / "uploads"
SAFE_VISIT_ID_PATTERN = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$")


class VisitStore:
    """Persist and load VisitSession records atomically inside a confined directory."""

    def __init__(self, store_dir: Optional[Path] = None) -> None:
        self._store_dir = (Path(store_dir) if store_dir is not None else DEFAULT_VISIT_STORE_DIR).resolve()
        self._lock = threading.RLock()

    @property
    def store_dir(self) -> Path:
        """Return the resolved directory holding persisted visit JSON files."""
        return self._store_dir

    def _resolve_visit_path(self, visit_id: str) -> Path:
        """Validate ``visit_id`` against traversal/injection and return its confined JSON path."""
        if not isinstance(visit_id, str) or not visit_id:
            raise ValueError("visit_id must be a non-empty string.")
        if "\x00" in visit_id or "/" in visit_id or "\\" in visit_id or ".." in visit_id:
            raise ValueError(f"Unsafe visit_id rejected: {visit_id!r}")
        if not SAFE_VISIT_ID_PATTERN.fullmatch(visit_id):
            raise ValueError(
                f"Invalid visit_id {visit_id!r}: must match {SAFE_VISIT_ID_PATTERN.pattern}."
            )

        candidate = (self._store_dir / f"{visit_id}.json").resolve()
        if candidate.parent != self._store_dir or not candidate.is_relative_to(self._store_dir):
            raise ValueError(f"Resolved path for visit_id {visit_id!r} escapes store directory.")
        return candidate

    def save(self, session: VisitSession) -> VisitSession:
        """Atomically persist ``session`` to ``<store_dir>/<visitId>.json``."""
        target_path = self._resolve_visit_path(session.visitId)
        payload = session.model_dump(mode="json")
        with self._lock:
            try:
                secure_file_io.write_json(target_path, payload)
            except secure_file_io.PathSecurityError as exc:
                raise ValueError(f"Path security check failed for visit {session.visitId!r}.") from exc
        return session

    def get(self, visit_id: str) -> Optional[VisitSession]:
        """Load and validate a persisted VisitSession, or return None if absent."""
        target_path = self._resolve_visit_path(visit_id)
        with self._lock:
            try:
                raw = secure_file_io.read_json(target_path, default=None)
            except secure_file_io.PathSecurityError as exc:
                raise ValueError(f"Path security check failed for visit {visit_id!r}.") from exc
        if raw is None:
            return None
        return VisitSession.model_validate(raw)

    def list_all(self) -> list[VisitSession]:
        """Return all persisted VisitSessions ordered from most recently updated to oldest."""
        with self._lock:
            if not self._store_dir.is_dir():
                return []
            sessions: list[VisitSession] = []
            for file_path in sorted(self._store_dir.glob("*.json")):
                if file_path.name.startswith("."):
                    continue
                resolved = file_path.resolve()
                if resolved.parent != self._store_dir or not SAFE_VISIT_ID_PATTERN.fullmatch(resolved.stem):
                    continue
                try:
                    raw = secure_file_io.read_json(resolved, default=None)
                except secure_file_io.PathSecurityError as exc:
                    raise ValueError(f"Path security check failed while listing {resolved.name!r}.") from exc
                if raw is not None:
                    sessions.append(VisitSession.model_validate(raw))

        sessions.sort(
            key=lambda item: (item.updatedAt, item.createdAt, item.visitId),
            reverse=True,
        )
        return sessions

    def delete_visit(self, visit_id: str, uploads_dir: Optional[Path] = None) -> bool:
        """Delete a persisted visit JSON file and its uploaded photo directory if present."""
        target_path = self._resolve_visit_path(visit_id)
        allowed_root = secure_file_io.get_allowed_root()
        if allowed_root is not None and not target_path.is_relative_to(allowed_root):
            raise ValueError(f"Path security check failed for visit {visit_id!r}.")

        resolved_uploads_root = (
            Path(uploads_dir) if uploads_dir is not None else DEFAULT_UPLOADS_DIR
        ).resolve()
        visit_upload_dir = (resolved_uploads_root / visit_id).resolve()

        with self._lock:
            if not target_path.is_file():
                return False
            target_path.unlink()
            if (
                visit_upload_dir.parent == resolved_uploads_root
                and visit_upload_dir.is_relative_to(resolved_uploads_root)
                and (allowed_root is None or visit_upload_dir.is_relative_to(allowed_root))
                and visit_upload_dir.is_dir()
            ):
                shutil.rmtree(visit_upload_dir, ignore_errors=True)
            return True

    def delete(self, visit_id: str) -> bool:
        """Alias for ``delete_visit`` preserving backwards compatibility."""
        return self.delete_visit(visit_id)


visit_store = VisitStore()
