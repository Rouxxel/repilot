"""ClickHouse telemetry sink with thread-safe local JSONL mirror via secure_file_io."""

from __future__ import annotations

import json
import os
import threading
from pathlib import Path
from typing import Any, Optional

from src.models.eval_models import (
    BenchmarkScorecard,
    TelemetryRecord,
    TelemetrySummaryResponse,
)
from src.utils import secure_file_io
from src.utils.custom_logger import log_handler

BACKEND_DIR = Path(__file__).resolve().parents[3]
DEFAULT_TELEMETRY_JSONL_PATH = BACKEND_DIR / "data" / "store" / "telemetry.jsonl"
_RECENT_RUNS_LIMIT = 20

_CREATE_VISIT_RUNS_SQL = """
CREATE TABLE IF NOT EXISTS visit_runs (
    run_id String,
    visit_id String,
    created_at String,
    total_duration_ms UInt32,
    photo_count UInt16,
    filled_count UInt16,
    missing_count UInt16,
    conflict_count UInt16,
    flag_count UInt16,
    average_confidence Float32,
    primary_provider String,
    fallback_used UInt8,
    flag_categories_json String
) ENGINE = MergeTree()
ORDER BY (created_at, run_id)
""".strip()

_CREATE_EVAL_BENCHMARKS_SQL = """
CREATE TABLE IF NOT EXISTS eval_benchmarks (
    run_id String,
    created_at String,
    overall_field_accuracy Float32,
    overall_slot_accuracy Float32,
    overall_conflict_recall Float32,
    overall_hazard_recall Float32,
    overall_zero_hallucination_rate Float32,
    case_count UInt16,
    scorecard_json String
) ENGINE = MergeTree()
ORDER BY (created_at, run_id)
""".strip()


def _parse_bool_env(name: str, default: bool = False) -> bool:
    raw = os.getenv(name)
    if raw is None:
        return default
    return raw.strip().lower() in {"1", "true", "yes", "on"}


def _sanitize_host(raw_host: str) -> str:
    """Strip scheme prefixes and trailing slashes from CLICKHOUSE_HOST."""
    host = raw_host.strip()
    for prefix in ("https://", "http://"):
        if host.lower().startswith(prefix):
            host = host[len(prefix) :]
            break
    return host.rstrip("/") or "localhost"


class ClickHouseService:
    """Mirrors pipeline and benchmark telemetry to local JSONL and optionally ClickHouse."""

    def __init__(self, local_jsonl_path: Optional[Path] = None) -> None:
        self._local_jsonl_path = (
            Path(local_jsonl_path) if local_jsonl_path is not None else DEFAULT_TELEMETRY_JSONL_PATH
        ).resolve()
        self._lock = threading.RLock()

    @property
    def local_jsonl_path(self) -> Path:
        """Return the resolved path of the local telemetry JSONL mirror."""
        return self._local_jsonl_path

    @staticmethod
    def is_enabled() -> bool:
        """Return True when CLICKHOUSE_ENABLED is set to a truthy value."""
        return _parse_bool_env("CLICKHOUSE_ENABLED", default=False)

    def _append_local_envelope(self, envelope: dict[str, Any]) -> None:
        """Thread-safely append one JSON object line to the local JSONL mirror via secure_file_io."""
        line = json.dumps(envelope, ensure_ascii=False)
        with self._lock:
            try:
                existing = secure_file_io.read_text(self._local_jsonl_path)
            except FileNotFoundError:
                existing = ""
            if existing and not existing.endswith("\n"):
                existing += "\n"
            secure_file_io.write_text(self._local_jsonl_path, existing + line + "\n")

    def _read_local_envelopes(self) -> list[dict[str, Any]]:
        """Read all valid JSON objects from the local JSONL mirror."""
        with self._lock:
            try:
                raw_text = secure_file_io.read_text(self._local_jsonl_path)
            except FileNotFoundError:
                return []

        envelopes: list[dict[str, Any]] = []
        for line in raw_text.splitlines():
            stripped = line.strip()
            if not stripped:
                continue
            try:
                parsed = json.loads(stripped)
            except json.JSONDecodeError:
                log_handler.warning("Skipping malformed line in local telemetry mirror '%s'", self._local_jsonl_path)
                continue
            if isinstance(parsed, dict):
                envelopes.append(parsed)
        return envelopes

    def _connect_and_ensure_tables(self) -> Any:
        """Create a ClickHouse client and ensure visit_runs & eval_benchmarks tables exist."""
        import clickhouse_connect

        host = _sanitize_host(os.getenv("CLICKHOUSE_HOST", "localhost"))
        try:
            port = int(os.getenv("CLICKHOUSE_PORT", "8443").strip())
        except ValueError:
            port = 8443
        username = os.getenv("CLICKHOUSE_USER", "default").strip() or "default"
        password = os.getenv("CLICKHOUSE_PASSWORD", "")
        database = os.getenv("CLICKHOUSE_DATABASE", "repilot").strip() or "repilot"

        client = clickhouse_connect.get_client(
            host=host,
            port=port,
            username=username,
            password=password,
            database=database,
            secure=(port == 8443),
            connect_timeout=5,
        )
        client.command(_CREATE_VISIT_RUNS_SQL)
        client.command(_CREATE_EVAL_BENCHMARKS_SQL)
        return client

    def record_visit_run(
        self,
        record: TelemetryRecord,
        flag_categories: dict[str, int] | None = None,
    ) -> None:
        """Persist a pipeline run telemetry record locally and mirror to ClickHouse when enabled."""
        normalized_flags = {str(k): int(v) for k, v in (flag_categories or {}).items() if int(v) > 0}
        self._append_local_envelope(
            {
                "recordType": "visit_run",
                "record": record.model_dump(mode="json"),
                "flagCategories": normalized_flags,
            }
        )

        if not self.is_enabled():
            return

        try:
            client = self._connect_and_ensure_tables()
            client.insert(
                "visit_runs",
                [
                    [
                        record.runId,
                        record.visitId,
                        record.createdAt,
                        int(record.totalDurationMs),
                        int(record.photoCount),
                        int(record.filledCount),
                        int(record.missingCount),
                        int(record.conflictCount),
                        int(record.flagCount),
                        float(record.averageConfidence),
                        record.primaryProvider,
                        1 if record.fallbackUsed else 0,
                        json.dumps(normalized_flags, ensure_ascii=False),
                    ]
                ],
                column_names=[
                    "run_id",
                    "visit_id",
                    "created_at",
                    "total_duration_ms",
                    "photo_count",
                    "filled_count",
                    "missing_count",
                    "conflict_count",
                    "flag_count",
                    "average_confidence",
                    "primary_provider",
                    "fallback_used",
                    "flag_categories_json",
                ],
            )
        except Exception as exc:
            log_handler.warning("ClickHouse visit_runs insert failed (mirrored locally): %s", exc)

    def record_benchmark_scorecard(self, scorecard: BenchmarkScorecard) -> None:
        """Persist a benchmark scorecard locally and mirror to ClickHouse when enabled."""
        payload = scorecard.model_dump(mode="json")
        self._append_local_envelope(
            {
                "recordType": "eval_benchmark",
                "scorecard": payload,
            }
        )

        if not self.is_enabled():
            return

        try:
            client = self._connect_and_ensure_tables()
            client.insert(
                "eval_benchmarks",
                [
                    [
                        scorecard.runId,
                        scorecard.createdAt,
                        float(scorecard.overallFieldAccuracy),
                        float(scorecard.overallSlotAccuracy),
                        float(scorecard.overallConflictRecall),
                        float(scorecard.overallHazardRecall),
                        float(scorecard.overallZeroHallucinationRate),
                        len(scorecard.cases),
                        json.dumps(payload, ensure_ascii=False),
                    ]
                ],
                column_names=[
                    "run_id",
                    "created_at",
                    "overall_field_accuracy",
                    "overall_slot_accuracy",
                    "overall_conflict_recall",
                    "overall_hazard_recall",
                    "overall_zero_hallucination_rate",
                    "case_count",
                    "scorecard_json",
                ],
            )
        except Exception as exc:
            log_handler.warning("ClickHouse eval_benchmarks insert failed (mirrored locally): %s", exc)

    def get_telemetry_summary(self) -> TelemetrySummaryResponse:
        """Aggregate telemetry metrics and latest benchmark scorecard from local JSONL and ClickHouse status."""
        enabled = self.is_enabled()
        connected = False
        if enabled:
            try:
                client = self._connect_and_ensure_tables()
                client.command("SELECT 1")
                connected = True
            except Exception as exc:
                log_handler.warning("ClickHouse health probe failed; serving local telemetry mirror: %s", exc)
                connected = False

        envelopes = self._read_local_envelopes()
        runs: list[TelemetryRecord] = []
        provider_breakdown: dict[str, int] = {}
        flag_category_breakdown: dict[str, int] = {}
        latest_scorecard: Optional[BenchmarkScorecard] = None

        for envelope in envelopes:
            record_type = envelope.get("recordType")
            if record_type == "visit_run" and isinstance(envelope.get("record"), dict):
                try:
                    rec = TelemetryRecord.model_validate(envelope["record"])
                except Exception:
                    continue
                runs.append(rec)
                provider_breakdown[rec.primaryProvider] = provider_breakdown.get(rec.primaryProvider, 0) + 1
                raw_flags = envelope.get("flagCategories")
                if isinstance(raw_flags, dict):
                    for category, count in raw_flags.items():
                        try:
                            flag_category_breakdown[str(category)] = (
                                flag_category_breakdown.get(str(category), 0) + int(count)
                            )
                        except (TypeError, ValueError):
                            continue
            elif record_type == "eval_benchmark" and isinstance(envelope.get("scorecard"), dict):
                try:
                    scorecard = BenchmarkScorecard.model_validate(envelope["scorecard"])
                except Exception:
                    continue
                if latest_scorecard is None or scorecard.createdAt >= latest_scorecard.createdAt:
                    latest_scorecard = scorecard

        total_runs = len(runs)
        avg_duration = round(sum(r.totalDurationMs for r in runs) / total_runs, 2) if total_runs else 0.0
        avg_confidence = round(sum(r.averageConfidence for r in runs) / total_runs, 4) if total_runs else 0.0
        recent_runs = sorted(runs, key=lambda r: (r.createdAt, r.runId), reverse=True)[:_RECENT_RUNS_LIMIT]

        return TelemetrySummaryResponse(
            clickhouseEnabled=enabled,
            clickhouseConnected=connected,
            totalRuns=total_runs,
            averageDurationMs=avg_duration,
            averageConfidence=avg_confidence,
            providerBreakdown=provider_breakdown,
            flagCategoryBreakdown=flag_category_breakdown,
            recentRuns=recent_runs,
            latestScorecard=latest_scorecard,
        )


clickhouse_service = ClickHouseService()
