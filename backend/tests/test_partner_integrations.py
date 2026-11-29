"""Offline unit tests for Tavily regulatory grounding, Gradium voice, and ClickHouse telemetry."""

from __future__ import annotations

import asyncio
import base64
import sys
import types
from pathlib import Path
from typing import Any

import pytest

from src.models.eval_models import BenchmarkCaseScore, BenchmarkScorecard, TelemetryRecord
from src.models.visit_models import FlagItem, RegulatoryCitation
from src.resources.analytics.clickhouse_service import ClickHouseService
from src.services.integrations.gradium_service import GradiumService
from src.services.integrations.tavily_service import TavilyService


# ---------------------------------------------------------------------------
# TavilyService tests
# ---------------------------------------------------------------------------
async def test_tavily_offline_fallback_and_cache(
    clean_partner_env: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """When TAVILY_API_KEY is unset, TavilyService returns curated domain_rules.json citations and caches them."""
    del clean_partner_env
    service = TavilyService(ttl_seconds=3600, cache_path=tmp_path / "tavily_cache.json")
    assert service.is_configured() is False

    citation = await service.lookup_regulation("TRGS_519", "TRGS 519 asbestos PV roof")
    assert "TRGS 519" in citation.title
    assert "asbestos" in citation.summary.lower()
    assert citation.url and "baua.de" in citation.url

    # Repeat call hits the TTL cache
    cached = await service.lookup_regulation("TRGS_519", "TRGS 519 asbestos PV roof")
    assert cached == citation


async def test_tavily_live_sdk_path_and_caching(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """When TAVILY_API_KEY is configured, AsyncTavilyClient.search is called once and cached per (topic, query)."""
    calls: list[dict[str, Any]] = []

    class FakeAsyncTavilyClient:
        def __init__(self, api_key: str) -> None:
            self.api_key = api_key

        async def search(self, *, query: str, max_results: int = 2, search_depth: str = "basic") -> dict[str, Any]:
            calls.append({"api_key": self.api_key, "query": query, "max_results": max_results, "depth": search_depth})
            return {
                "results": [
                    {
                        "title": "BAuA TRGS 519 Official Guidance",
                        "content": "Drilling into asbestos-cement roofing is strictly prohibited under TRGS 519.",
                        "url": "https://www.baua.de/trgs-519-live",
                    }
                ]
            }

    fake_module = types.ModuleType("tavily")
    fake_module.AsyncTavilyClient = FakeAsyncTavilyClient  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "tavily", fake_module)
    monkeypatch.setenv("TAVILY_API_KEY", "tvly-live-test-key")

    cache_file = tmp_path / "tavily_cache.json"
    service = TavilyService(ttl_seconds=3600, cache_path=cache_file)
    assert service.is_configured() is True

    first = await service.lookup_regulation("TRGS_519", "TRGS 519 PV")
    second = await service.lookup_regulation("TRGS_519", "TRGS 519 PV")

    assert len(calls) == 1
    assert calls[0]["api_key"] == "tvly-live-test-key"
    assert calls[0]["max_results"] == 2
    assert calls[0]["depth"] == "basic"
    assert first.title == "BAuA TRGS 519 Official Guidance"
    assert first.url == "https://www.baua.de/trgs-519-live"
    assert second == first
    assert cache_file.is_file()


async def test_tavily_live_error_falls_back_gracefully(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """Network or API failures from Tavily fall back cleanly to curated domain_rules.json citations."""

    class FailingAsyncTavilyClient:
        def __init__(self, api_key: str) -> None:
            del api_key

        async def search(self, **kwargs: Any) -> dict[str, Any]:
            del kwargs
            raise RuntimeError("Simulated Tavily 503 timeout")

    fake_module = types.ModuleType("tavily")
    fake_module.AsyncTavilyClient = FailingAsyncTavilyClient  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "tavily", fake_module)
    monkeypatch.setenv("TAVILY_API_KEY", "tvly-live-test-key")

    service = TavilyService(cache_path=tmp_path / "tavily_cache.json")
    citation = await service.lookup_regulation("VDE_AR_N_4100", "VDE-AR-N 4100 meter cabinet")
    assert "VDE-AR-N 4100" in citation.title
    assert citation.url and "vde.com" in citation.url


async def test_tavily_enrich_flags_filters_by_severity_and_topic(
    clean_partner_env: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """enrich_flags attaches citations to high/medium matching flags and skips low or pre-cited flags."""
    del clean_partner_env
    service = TavilyService(cache_path=tmp_path / "tavily_cache.json")
    existing_citation = RegulatoryCitation(title="Existing", summary="Already grounded")

    flags = [
        FlagItem(
            flagId="f-asbestos",
            level="high",
            category="hazard",
            domainPillar="roof_and_scaffolding",
            title="Suspected Welleternit asbestos roof",
            description="Corrugated fibre-cement panels require TRGS 519 check.",
        ),
        FlagItem(
            flagId="f-meter",
            level="high",
            category="regulatory",
            domainPillar="electrical_and_meter_cabinet",
            title="Legacy Zählerschrank upgrade needed",
            description="Porcelain Diazed fuses without SLS or APZ.",
        ),
        FlagItem(
            flagId="f-noise",
            level="medium",
            category="regulatory",
            domainPillar="outdoor_hp_noise_condensate",
            title="Heat pump acoustic setback risk",
            description="Outdoor unit is 3.2 m from neighbor window under TA Lärm.",
        ),
        FlagItem(
            flagId="f-enwg",
            level="medium",
            category="regulatory",
            domainPillar="electrical_and_meter_cabinet",
            title="Controllable load § 14a EnWG",
            description="Wallbox and battery exceed 4.2 kW.",
        ),
        FlagItem(
            flagId="f-low",
            level="low",
            category="missing",
            title="Minor asbestos mention in low flag",
            description="Should be ignored because level is low.",
        ),
        FlagItem(
            flagId="f-already",
            level="high",
            category="regulatory",
            title="Asbestos already cited",
            description="Keep existing citation.",
            regulatoryCitation=existing_citation,
        ),
    ]

    enriched, trace = await service.enrich_flags(flags)
    by_id = {flag.flagId: flag for flag in enriched}

    assert by_id["f-asbestos"].regulatoryCitation is not None
    assert "TRGS 519" in by_id["f-asbestos"].regulatoryCitation.title
    assert by_id["f-meter"].regulatoryCitation is not None
    assert "VDE-AR-N 4100" in by_id["f-meter"].regulatoryCitation.title
    assert by_id["f-noise"].regulatoryCitation is not None
    assert "TA Lärm" in by_id["f-noise"].regulatoryCitation.title
    assert by_id["f-enwg"].regulatoryCitation is not None
    assert "14a EnWG" in by_id["f-enwg"].regulatoryCitation.title
    assert by_id["f-low"].regulatoryCitation is None
    assert by_id["f-already"].regulatoryCitation == existing_citation

    assert trace.stage == "regulatory_grounding"
    assert trace.provider == "deterministic"
    assert trace.fallbackUsed is True
    assert trace.summary["enrichedCount"] == 4


async def test_tavily_enrich_flags_parallel_and_deduplicated(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """enrich_flags deduplicates identical topics and fetches distinct topics concurrently via asyncio.gather."""
    calls: list[str] = []
    in_flight = 0
    max_in_flight = 0
    started_two = asyncio.Event()

    class ConcurrentFakeAsyncTavilyClient:
        def __init__(self, api_key: str) -> None:
            self.api_key = api_key

        async def search(self, *, query: str, max_results: int = 2, search_depth: str = "basic") -> dict[str, Any]:
            nonlocal in_flight, max_in_flight
            del max_results, search_depth
            calls.append(query)
            in_flight += 1
            max_in_flight = max(max_in_flight, in_flight)
            if in_flight >= 2:
                started_two.set()
            try:
                await asyncio.wait_for(started_two.wait(), timeout=1.0)
                await asyncio.sleep(0.01)
                return {
                    "results": [
                        {
                            "title": f"Live Citation for {query[:24]}",
                            "content": f"Grounded live summary for {query}",
                            "url": "https://example.org/regulation",
                        }
                    ]
                }
            finally:
                in_flight -= 1

    fake_module = types.ModuleType("tavily")
    fake_module.AsyncTavilyClient = ConcurrentFakeAsyncTavilyClient  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "tavily", fake_module)
    monkeypatch.setenv("TAVILY_API_KEY", "tvly-live-parallel-key")

    cache_file = tmp_path / "tavily_cache.json"
    service = TavilyService(ttl_seconds=3600, cache_path=cache_file)

    flags = [
        FlagItem(
            flagId="f-asbestos-1",
            level="high",
            category="hazard",
            title="Suspected Welleternit asbestos roof",
            description="Corrugated fibre-cement panels require TRGS 519 check.",
        ),
        FlagItem(
            flagId="f-asbestos-2",
            level="medium",
            category="hazard",
            title="Garage asbestos cement panels",
            description="Second flag referencing TRGS 519.",
        ),
        FlagItem(
            flagId="f-meter",
            level="high",
            category="regulatory",
            title="Legacy Zählerschrank upgrade needed",
            description="Porcelain Diazed fuses without SLS or APZ.",
        ),
        FlagItem(
            flagId="f-noise",
            level="medium",
            category="regulatory",
            title="Heat pump acoustic setback risk",
            description="Outdoor unit near neighbor window under TA Lärm.",
        ),
    ]

    enriched, trace = await service.enrich_flags(flags)
    assert len(calls) == 3  # TRGS_519 deduplicated across 2 flags
    assert max_in_flight >= 2  # Distinct topics fetched concurrently
    assert [f.flagId for f in enriched] == ["f-asbestos-1", "f-asbestos-2", "f-meter", "f-noise"]
    assert all(f.regulatoryCitation is not None for f in enriched)
    assert enriched[0].regulatoryCitation == enriched[1].regulatoryCitation
    assert trace.provider == "tavily"
    assert trace.fallbackUsed is False
    assert trace.summary["enrichedCount"] == 4
    assert trace.summary["liveLookups"] == 4
    assert trace.summary["cacheHits"] == 1
    assert cache_file.is_file()


async def test_tavily_disk_cache_persists_and_reloads_across_restarts(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """Resolved live citations persist atomically to disk and reload on restart without repeat network calls."""
    calls: list[str] = []

    class RecordingAsyncTavilyClient:
        def __init__(self, api_key: str) -> None:
            self.api_key = api_key

        async def search(self, *, query: str, max_results: int = 2, search_depth: str = "basic") -> dict[str, Any]:
            del max_results, search_depth
            calls.append(query)
            return {
                "results": [
                    {
                        "title": "Persisted Live Regulation",
                        "content": f"Persisted content for {query}",
                        "url": "https://example.org/persisted",
                    }
                ]
            }

    fake_module = types.ModuleType("tavily")
    fake_module.AsyncTavilyClient = RecordingAsyncTavilyClient  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "tavily", fake_module)
    monkeypatch.setenv("TAVILY_API_KEY", "tvly-live-persist-key")

    cache_file = tmp_path / "tavily_cache.json"
    flags = [
        FlagItem(
            flagId="f-asbestos",
            level="high",
            category="hazard",
            title="Suspected asbestos roof",
            description="Check TRGS 519 rules.",
        ),
        FlagItem(
            flagId="f-r290",
            level="medium",
            category="regulatory",
            title="R290 propane protective zone",
            description="Check DIN EN 378 clearance.",
        ),
    ]

    first_service = TavilyService(ttl_seconds=3600, cache_path=cache_file)
    first_enriched, first_trace = await first_service.enrich_flags(flags)
    assert len(calls) == 2
    assert cache_file.is_file()
    assert first_trace.summary["cacheHits"] == 0

    class NoNetworkAsyncTavilyClient:
        def __init__(self, api_key: str) -> None:
            del api_key

        async def search(self, **kwargs: Any) -> dict[str, Any]:
            raise AssertionError(f"Unexpected network call after restart: {kwargs}")

    fake_module.AsyncTavilyClient = NoNetworkAsyncTavilyClient  # type: ignore[attr-defined]

    restarted_service = TavilyService(ttl_seconds=3600, cache_path=cache_file)
    second_enriched, second_trace = await restarted_service.enrich_flags(flags)

    assert len(calls) == 2  # Zero repeat network calls
    assert second_enriched == first_enriched
    assert second_trace.provider == "tavily"
    assert second_trace.fallbackUsed is False
    assert second_trace.summary["cacheHits"] == 2
    assert second_trace.summary["liveLookups"] == 2


async def test_tavily_disk_cache_resilient_to_corrupt_or_unwritable_path(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """Corrupt or unwritable disk cache paths never crash startup or regulatory lookups."""
    corrupt_file = tmp_path / "corrupt_cache.json"
    corrupt_file.write_text("{not valid json", encoding="utf-8")

    monkeypatch.delenv("TAVILY_API_KEY", raising=False)
    service = TavilyService(cache_path=corrupt_file)
    citation = await service.lookup_regulation("TRGS_519", "TRGS 519 check")
    assert "TRGS 519" in citation.title

    unwritable_dir = tmp_path / "dir_as_cache_path"
    unwritable_dir.mkdir()

    class SingleLiveClient:
        def __init__(self, api_key: str) -> None:
            del api_key

        async def search(self, **kwargs: Any) -> dict[str, Any]:
            del kwargs
            return {
                "results": [
                    {
                        "title": "Live Unwritable Test",
                        "content": "Works even if disk persistence fails.",
                        "url": "https://example.org/unwritable",
                    }
                ]
            }

    fake_module = types.ModuleType("tavily")
    fake_module.AsyncTavilyClient = SingleLiveClient  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "tavily", fake_module)
    monkeypatch.setenv("TAVILY_API_KEY", "tvly-live-key")

    unwritable_service = TavilyService(cache_path=unwritable_dir)
    live_citation = await unwritable_service.lookup_regulation("TA_LAERM", "TA Laerm")
    assert live_citation.title == "Live Unwritable Test"


# ---------------------------------------------------------------------------
# GradiumService tests
# ---------------------------------------------------------------------------
async def test_gradium_offline_fallbacks_and_briefing_text(clean_partner_env: pytest.MonkeyPatch) -> None:
    """When GRADIUM_API_KEY is unset, STT uses fallback_text and TTS returns deterministic text-only."""
    del clean_partner_env
    service = GradiumService()
    assert service.is_configured() is False

    text, stt_provider = await service.transcribe_audio(
        b"RIFF\x00\x00\x00\x00WAVE",
        mime_type="audio/wav",
        fallback_text="Set doorway width to 71 cm.",
    )
    assert text == "Set doorway width to 71 cm."
    assert stt_provider == "fallback"

    empty_text, empty_provider = await service.transcribe_audio(b"", fallback_text=None)
    assert empty_text == ""
    assert empty_provider == "fallback"

    audio_b64, audio_mime, tts_provider = await service.synthesize_briefing("Updated 1 checklist item.")
    assert audio_b64 is None
    assert audio_mime is None
    assert tts_provider == "deterministic"

    briefing = service.build_gap_briefing_text(
        applied_updates=["Roof pitch", "Meter cabinet replacement"],
        missing_items=["HAK photo", "Boiler nameplate"],
        high_flags=["Suspected asbestos roofing"],
    )
    assert "Updated 2 checklist items: Roof pitch, Meter cabinet replacement." in briefing
    assert "High-priority alert: Suspected asbestos roofing." in briefing
    assert "Before leaving, still capture 2 missing items: HAK photo, Boiler nameplate." in briefing

    idle_briefing = service.build_gap_briefing_text([], [], [])
    assert "up to date" in idle_briefing.lower()


async def test_gradium_live_stt_and_tts_stream(monkeypatch: pytest.MonkeyPatch) -> None:
    """When GRADIUM_API_KEY is configured, GradiumClient stt and tts_stream are invoked and base64 audio returned."""
    recorded_stt: list[dict[str, Any]] = []
    recorded_tts: list[dict[str, Any]] = []

    class FakeTTSStream:
        async def iter_bytes(self):
            yield b"RIFF"
            yield b"WAVE_PAYLOAD"

    class FakeSTTResult:
        def __init__(self, text: str) -> None:
            self.text = text

    class FakeGradiumClient:
        def __init__(self, api_key: str | None = None) -> None:
            self.api_key = api_key

        async def stt(self, *, setup: dict[str, Any], audio: bytes) -> FakeSTTResult:
            recorded_stt.append({"api_key": self.api_key, "setup": setup, "audio_len": len(audio)})
            return FakeSTTResult("Meter cabinet needs replacement under VDE-AR-N 4100.")

        async def tts_stream(self, *, setup: dict[str, Any], text: str) -> FakeTTSStream:
            recorded_tts.append({"api_key": self.api_key, "setup": setup, "text": text})
            return FakeTTSStream()

    fake_gradium = types.ModuleType("gradium")
    fake_gradium_client = types.ModuleType("gradium.client")
    fake_gradium_client.GradiumClient = FakeGradiumClient  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "gradium", fake_gradium)
    monkeypatch.setitem(sys.modules, "gradium.client", fake_gradium_client)
    monkeypatch.setenv("GRADIUM_API_KEY", "gd-live-test-key")
    monkeypatch.setenv("GRADIUM_VOICE_ID", "voice-reonic-en")

    service = GradiumService()
    assert service.is_configured() is True

    transcript, stt_provider = await service.transcribe_audio(b"fake-wav-bytes", mime_type="audio/wav")
    assert stt_provider == "gradium"
    assert "VDE-AR-N 4100" in transcript
    assert recorded_stt[0]["api_key"] == "gd-live-test-key"
    assert recorded_stt[0]["setup"]["input_format"] == "wav"

    audio_b64, audio_mime, tts_provider = await service.synthesize_briefing("All items checked.")
    assert tts_provider == "gradium"
    assert audio_mime == "audio/wav"
    assert audio_b64 is not None
    assert base64.b64decode(audio_b64) == b"RIFFWAVE_PAYLOAD"
    assert recorded_tts[0]["setup"]["voice_id"] == "voice-reonic-en"


async def test_gradium_live_errors_fallback_cleanly(monkeypatch: pytest.MonkeyPatch) -> None:
    """SDK exceptions from Gradium STT/TTS never crash and fall back cleanly."""

    class FailingGradiumClient:
        def __init__(self, api_key: str | None = None) -> None:
            del api_key

        async def stt(self, **kwargs: Any) -> Any:
            del kwargs
            raise RuntimeError("STT connection dropped")

        async def tts_stream(self, **kwargs: Any) -> Any:
            del kwargs
            raise RuntimeError("TTS stream unavailable")

    fake_gradium = types.ModuleType("gradium")
    fake_gradium_client = types.ModuleType("gradium.client")
    fake_gradium_client.GradiumClient = FailingGradiumClient  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "gradium", fake_gradium)
    monkeypatch.setitem(sys.modules, "gradium.client", fake_gradium_client)
    monkeypatch.setenv("GRADIUM_API_KEY", "gd-live-test-key")

    service = GradiumService()
    text, stt_provider = await service.transcribe_audio(b"wav", fallback_text="Backup note")
    assert text == "Backup note"
    assert stt_provider == "fallback"

    audio_b64, audio_mime, tts_provider = await service.synthesize_briefing("Briefing text")
    assert audio_b64 is None
    assert audio_mime is None
    assert tts_provider == "deterministic"


# ---------------------------------------------------------------------------
# ClickHouseService tests
# ---------------------------------------------------------------------------
def _sample_record(run_id: str, created_at: str, duration_ms: int, confidence: float, provider: str) -> TelemetryRecord:
    return TelemetryRecord(
        runId=run_id,
        visitId=f"visit-{run_id}",
        createdAt=created_at,
        totalDurationMs=duration_ms,
        photoCount=4,
        filledCount=12,
        missingCount=3,
        conflictCount=1,
        flagCount=2,
        averageConfidence=confidence,
        primaryProvider=provider,
        fallbackUsed=(provider == "nebius"),
    )


def _sample_scorecard(run_id: str, created_at: str) -> BenchmarkScorecard:
    return BenchmarkScorecard(
        runId=run_id,
        createdAt=created_at,
        overallFieldAccuracy=0.92,
        overallSlotAccuracy=0.95,
        overallConflictRecall=1.0,
        overallHazardRecall=1.0,
        overallZeroHallucinationRate=0.98,
        cases=[
            BenchmarkCaseScore(
                caseId="case-01",
                name="Asbestos + Legacy Meter",
                fieldAccuracy=0.92,
                slotAccuracy=0.95,
                conflictRecall=1.0,
                hazardRecall=1.0,
                zeroHallucinationRate=0.98,
                durationMs=1840,
            )
        ],
    )


def test_clickhouse_local_jsonl_mirror_and_aggregation(
    clean_partner_env: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """When CLICKHOUSE_ENABLED=false, telemetry persists to local JSONL and aggregates accurately."""
    del clean_partner_env
    jsonl_path = tmp_path / "telemetry.jsonl"
    service = ClickHouseService(local_jsonl_path=jsonl_path)

    empty_summary = service.get_telemetry_summary()
    assert empty_summary.clickhouseEnabled is False
    assert empty_summary.clickhouseConnected is False
    assert empty_summary.totalRuns == 0
    assert empty_summary.latestScorecard is None

    service.record_visit_run(
        _sample_record("run-1", "2026-11-28T10:00:00Z", 1200, 0.90, "gemini"),
        flag_categories={"hazard": 1, "regulatory": 1},
    )
    service.record_visit_run(
        _sample_record("run-2", "2026-11-28T10:05:00Z", 1800, 0.80, "nebius"),
        flag_categories={"conflict": 1, "regulatory": 2},
    )
    scorecard = _sample_scorecard("bench-1", "2026-11-28T10:10:00Z")
    service.record_benchmark_scorecard(scorecard)

    assert jsonl_path.is_file()
    summary = service.get_telemetry_summary()
    assert summary.clickhouseEnabled is False
    assert summary.clickhouseConnected is False
    assert summary.totalRuns == 2
    assert summary.averageDurationMs == 1500.0
    assert summary.averageConfidence == 0.85
    assert summary.providerBreakdown == {"gemini": 1, "nebius": 1}
    assert summary.flagCategoryBreakdown == {"hazard": 1, "regulatory": 3, "conflict": 1}
    assert [run.runId for run in summary.recentRuns] == ["run-2", "run-1"]
    assert summary.latestScorecard == scorecard


def test_clickhouse_live_enabled_creates_tables_inserts_and_strips_https(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """When CLICKHOUSE_ENABLED=true, host strips https://, tables auto-create, and rows insert cleanly."""
    connect_calls: list[dict[str, Any]] = []
    commands: list[str] = []
    inserts: list[tuple[str, list[list[Any]], list[str]]] = []

    class FakeClickHouseClient:
        def command(self, sql: str) -> int:
            commands.append(sql)
            return 1

        def insert(self, table: str, data: list[list[Any]], column_names: list[str]) -> None:
            inserts.append((table, data, column_names))

    def fake_get_client(**kwargs: Any) -> FakeClickHouseClient:
        connect_calls.append(kwargs)
        return FakeClickHouseClient()

    fake_module = types.ModuleType("clickhouse_connect")
    fake_module.get_client = fake_get_client  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "clickhouse_connect", fake_module)
    monkeypatch.setenv("CLICKHOUSE_ENABLED", "true")
    monkeypatch.setenv("CLICKHOUSE_HOST", "https://abc123.eu-central-1.aws.clickhouse.cloud/")
    monkeypatch.setenv("CLICKHOUSE_PORT", "8443")
    monkeypatch.setenv("CLICKHOUSE_USER", "default")
    monkeypatch.setenv("CLICKHOUSE_PASSWORD", "secret")
    monkeypatch.setenv("CLICKHOUSE_DATABASE", "repilot")

    service = ClickHouseService(local_jsonl_path=tmp_path / "telemetry.jsonl")
    service.record_visit_run(
        _sample_record("run-live", "2026-11-28T12:00:00Z", 950, 0.94, "gemini"),
        flag_categories={"hazard": 1},
    )
    service.record_benchmark_scorecard(_sample_scorecard("bench-live", "2026-11-28T12:01:00Z"))
    summary = service.get_telemetry_summary()

    assert connect_calls[0]["host"] == "abc123.eu-central-1.aws.clickhouse.cloud"
    assert connect_calls[0]["port"] == 8443
    assert connect_calls[0]["secure"] is True
    assert connect_calls[0]["connect_timeout"] == 5
    assert any("CREATE TABLE IF NOT EXISTS visit_runs" in cmd for cmd in commands)
    assert any("CREATE TABLE IF NOT EXISTS eval_benchmarks" in cmd for cmd in commands)
    assert [tbl for tbl, _, _ in inserts] == ["visit_runs", "eval_benchmarks"]
    assert summary.clickhouseEnabled is True
    assert summary.clickhouseConnected is True
    assert summary.totalRuns == 1


def test_clickhouse_unreachable_never_crashes_and_mirrors_locally(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """When ClickHouse is enabled but unreachable, writes still mirror locally and summary never crashes."""

    def failing_get_client(**kwargs: Any) -> Any:
        del kwargs
        raise ConnectionError("ClickHouse host unreachable")

    fake_module = types.ModuleType("clickhouse_connect")
    fake_module.get_client = failing_get_client  # type: ignore[attr-defined]
    monkeypatch.setitem(sys.modules, "clickhouse_connect", fake_module)
    monkeypatch.setenv("CLICKHOUSE_ENABLED", "true")
    monkeypatch.setenv("CLICKHOUSE_HOST", "https://unreachable.clickhouse.cloud")

    service = ClickHouseService(local_jsonl_path=tmp_path / "telemetry.jsonl")
    service.record_visit_run(_sample_record("run-err", "2026-11-28T13:00:00Z", 1100, 0.88, "gemini"))
    service.record_benchmark_scorecard(_sample_scorecard("bench-err", "2026-11-28T13:01:00Z"))

    summary = service.get_telemetry_summary()
    assert summary.clickhouseEnabled is True
    assert summary.clickhouseConnected is False
    assert summary.totalRuns == 1
    assert summary.latestScorecard is not None
    assert summary.latestScorecard.runId == "bench-err"
