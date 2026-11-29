"""Unit and FastAPI integration tests for synthetic benchmarks, eval_service, and /api/v1/evals."""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any, Literal, cast

import pytest
from fastapi.testclient import TestClient

from src.api_endpoints.routers.evals import eval_router
from src.models.checklist_models import CheckboxItem, ImageItem, RadioItem
from src.models.eval_models import (
    BenchmarkCase,
    BenchmarkScorecard,
    TelemetrySummaryResponse,
)
from src.models.visit_models import FlagItem, StageTrace, VisitSession
from src.resources.analytics.clickhouse_service import ClickHouseService
from src.services.eval_service import (
    CHALLENGE_IMAGES_DIR,
    build_benchmark_visit_session,
    compute_detailed_case_metrics,
    generate_synthetic_benchmark_case,
    load_benchmark_cases,
    load_default_checklist,
    run_benchmark_suite,
    score_visit_against_benchmark,
)


def test_benchmark_dataset_assets_and_checklist_ids_are_valid() -> None:
    """Verify all 4 benchmark cases exist, reference real JPEGs, and use real checklist item/part IDs."""
    cases = load_benchmark_cases()
    assert len(cases) == 4

    checklist = load_default_checklist()
    items_by_id: dict[str, Any] = {}
    for block in checklist.blocks:
        for segment in block.segments:
            for item in segment.items:
                items_by_id[item.id] = item

    scenario_tags = {case.scenarioTag for case in cases}
    assert scenario_tags == {
        "conflict-vde4100",
        "asbestos-roof-quality",
        "missing-hak-chronological",
        "clean-modern-baseline",
    }

    for case in cases:
        assert case.imageFileNames, f"Case '{case.caseId}' must reference at least one image"
        for filename in case.imageFileNames:
            image_path = CHALLENGE_IMAGES_DIR / filename
            assert image_path.is_file(), f"Missing challenge image '{filename}' in case '{case.caseId}'"

        assert case.transcript.segments, f"Case '{case.caseId}' must include transcript segments"

        for expectation in case.expectedItems:
            assert expectation.itemId in items_by_id, (
                f"Unknown itemId '{expectation.itemId}' in case '{case.caseId}'"
            )
            checklist_item = items_by_id[expectation.itemId]

            if isinstance(checklist_item, RadioItem) and isinstance(expectation.expectedValue, str):
                valid_part_ids = {part.id for part in checklist_item.parts}
                assert expectation.expectedValue in valid_part_ids, (
                    f"Unknown Radio partId '{expectation.expectedValue}' for item '{expectation.itemId}'"
                )
            elif isinstance(checklist_item, CheckboxItem) and isinstance(expectation.expectedValue, list):
                valid_part_ids = {part.id for part in checklist_item.parts}
                for part_id in expectation.expectedValue:
                    assert part_id in valid_part_ids, (
                        f"Unknown Checkbox partId '{part_id}' for item '{expectation.itemId}'"
                    )
            elif isinstance(checklist_item, ImageItem) and isinstance(expectation.expectedValue, dict):
                valid_part_ids = {part.id for part in checklist_item.parts}
                for part_id, filenames in expectation.expectedValue.items():
                    assert part_id in valid_part_ids, (
                        f"Unknown Image partId '{part_id}' for item '{expectation.itemId}'"
                    )
                    for filename in filenames:
                        assert filename in case.imageFileNames, (
                            f"Expected slot image '{filename}' not in case.imageFileNames for '{case.caseId}'"
                        )


def _build_perfect_session_for_case(case: BenchmarkCase) -> VisitSession:
    """Populate a VisitSession with exact ground-truth predictions for scoring tests."""
    session = build_benchmark_visit_session(case)
    photo_id_by_name = {photo.fileName: photo.photoId for photo in session.photos}
    updated_items = {iid: item.model_copy(deep=True) for iid, item in session.items.items()}

    for expectation in case.expectedItems:
        if expectation.expectedStatus == "missing":
            updated_items[expectation.itemId] = updated_items[expectation.itemId].model_copy(
                update={"status": "missing", "value": None}
            )
            continue

        value = expectation.expectedValue
        if isinstance(value, dict):
            value = {
                part_id: [photo_id_by_name.get(name, name) for name in filenames]
                for part_id, filenames in value.items()
            }

        updated_items[expectation.itemId] = updated_items[expectation.itemId].model_copy(
            update={"status": expectation.expectedStatus, "value": value, "confidence": 0.95}
        )

    flags = [
        FlagItem(
            flagId=f"flag_{idx}",
            level="high",
            category=cast(
                Literal["hazard", "conflict", "missing", "quality", "regulatory"],
                exp_flag.category,
            ),
            domainPillar=exp_flag.domainPillar,
            title=f"Expected {exp_flag.keyword}",
            description=f"Detected {exp_flag.keyword} during evaluation.",
        )
        for idx, exp_flag in enumerate(case.expectedFlags, start=1)
    ]

    return session.model_copy(update={"items": updated_items, "flags": flags, "analysisStatus": "completed"})


def test_deterministic_scoring_perfect_and_hallucinated_predictions() -> None:
    """Verify fieldAccuracy, slot precision/recall, conflictRecall, hazardRecall, and zeroHallucinationRate."""
    cases = load_benchmark_cases()
    case1 = cases[0]  # Conflict + VDE-AR-N 4100 + missing DOB
    case4 = cases[3]  # Clean baseline (no conflicts expected)

    # 1. Perfect predictions -> all 1.0
    perfect_session = _build_perfect_session_for_case(case1)
    perfect_metrics = compute_detailed_case_metrics(case1, perfect_session)
    assert perfect_metrics.field_accuracy == 1.0
    assert perfect_metrics.image_slot_precision == 1.0
    assert perfect_metrics.image_slot_recall == 1.0
    assert perfect_metrics.slot_accuracy == 1.0
    assert perfect_metrics.conflict_recall == 1.0
    assert perfect_metrics.hazard_flag_recall == 1.0
    assert perfect_metrics.zero_hallucination_rate == 1.0

    score = score_visit_against_benchmark(case1, perfect_session, duration_ms=42)
    assert score.durationMs == 42
    assert score.fieldAccuracy == 1.0
    assert score.slotAccuracy == 1.0
    assert score.conflictRecall == 1.0
    assert score.hazardRecall == 1.0
    assert score.zeroHallucinationRate == 1.0
    assert all(comp.passed for comp in score.itemComparisons)

    # 2. Degraded predictions: hallucinated missing item, missed conflict, wrong field, spurious image slot, missed flag
    degraded_items = {iid: item.model_copy(deep=True) for iid, item in perfect_session.items.items()}
    # Hallucinate customer date of birth (expected missing)
    degraded_items["04111cdb-40ae-4417-a193-33ded8e28e7d"] = degraded_items[
        "04111cdb-40ae-4417-a193-33ded8e28e7d"
    ].model_copy(update={"status": "filled", "value": "1980-05-12"})
    # Miss the DHW conflict by marking it filled
    degraded_items["b4da743f-5a00-4b3f-b8d5-2a2760ad8a3a"] = degraded_items[
        "b4da743f-5a00-4b3f-b8d5-2a2760ad8a3a"
    ].model_copy(update={"status": "filled"})
    # Corrupt desired system size
    degraded_items["6c27d96c-a094-4a04-a792-66b929c22029"] = degraded_items[
        "6c27d96c-a094-4a04-a792-66b929c22029"
    ].model_copy(update={"value": "71481414-335a-49f3-998f-733251db7ab7"})
    # Add a spurious image slot assignment to lower precision, and remove one expected slot to lower recall
    degraded_items["1c1070c9-1532-4fcd-bc3c-a12f0ea383b0"] = degraded_items[
        "1c1070c9-1532-4fcd-bc3c-a12f0ea383b0"
    ].model_copy(update={"status": "missing", "value": None})
    degraded_items["2dd18f63-5bfd-474b-81d0-f7a8f4ebc287"] = degraded_items[
        "2dd18f63-5bfd-474b-81d0-f7a8f4ebc287"
    ].model_copy(
        update={
            "status": "filled",
            "value": {"d9ccf6b2-9ec7-43bb-b41a-c7a26471bcd0": [perfect_session.photos[0].photoId]},
        }
    )

    degraded_session = perfect_session.model_copy(
        update={
            "items": degraded_items,
            "flags": perfect_session.flags[:1],  # Drop VDE-AR-N 4100 flag
        }
    )
    degraded_metrics = compute_detailed_case_metrics(case1, degraded_session)
    assert degraded_metrics.zero_hallucination_rate == 0.0
    assert degraded_metrics.conflict_recall == 0.0
    assert degraded_metrics.hazard_flag_recall == 0.5
    assert degraded_metrics.image_slot_precision == 0.5
    assert degraded_metrics.image_slot_recall == 0.5
    assert degraded_metrics.slot_accuracy == 0.5
    assert degraded_metrics.field_accuracy < 1.0

    # 3. Clean baseline with a false-positive conflict flag -> conflictRecall drops to 0.0
    clean_session = _build_perfect_session_for_case(case4)
    assert compute_detailed_case_metrics(case4, clean_session).conflict_recall == 1.0
    fp_conflict_session = clean_session.model_copy(
        update={
            "flags": [
                FlagItem(
                    flagId="fp_conflict",
                    level="high",
                    category="conflict",
                    domainPillar="electrical_and_meter_cabinet",
                    title="False positive conflict",
                    description="Spurious conflict flag on clean baseline.",
                )
            ]
        }
    )
    assert compute_detailed_case_metrics(case4, fp_conflict_session).conflict_recall == 0.0


@pytest.mark.asyncio
async def test_run_benchmark_suite_persists_scorecard_via_clickhouse_service(tmp_path: Path) -> None:
    """Verify offline benchmark suite runs all 4 cases and persists scorecard to local JSONL."""
    telemetry = ClickHouseService(local_jsonl_path=tmp_path / "eval_telemetry.jsonl")

    scorecard = await run_benchmark_suite(
        telemetry=telemetry,
        offline=True,
        persist_scorecard=True,
    )
    assert isinstance(scorecard, BenchmarkScorecard)
    assert len(scorecard.cases) == 4
    assert scorecard.overallFieldAccuracy == 1.0
    assert scorecard.overallSlotAccuracy == 1.0
    assert scorecard.overallConflictRecall == 1.0
    assert scorecard.overallHazardRecall == 1.0
    assert scorecard.overallZeroHallucinationRate == 1.0

    summary = telemetry.get_telemetry_summary()
    assert summary.latestScorecard is not None
    assert summary.latestScorecard.runId == scorecard.runId
    assert len(summary.latestScorecard.cases) == 4


@pytest.mark.asyncio
async def test_run_benchmark_suite_executes_concurrently_and_preserves_case_order(
    tmp_path: Path,
) -> None:
    """Verify concurrent benchmark execution runs cases in parallel while preserving exact case order."""
    cases = load_benchmark_cases()
    telemetry = ClickHouseService(local_jsonl_path=tmp_path / "concurrent_eval_telemetry.jsonl")

    delays_by_case_id = {
        case.caseId: 0.02 * (len(cases) - idx)
        for idx, case in enumerate(cases)
    }
    in_flight = 0
    max_in_flight = 0

    async def _timed_runner(session: VisitSession, case: BenchmarkCase) -> VisitSession:
        nonlocal in_flight, max_in_flight
        in_flight += 1
        max_in_flight = max(max_in_flight, in_flight)
        try:
            await asyncio.sleep(delays_by_case_id[case.caseId])
            return _build_perfect_session_for_case(case)
        finally:
            in_flight -= 1

    scorecard = await run_benchmark_suite(
        cases=cases,
        telemetry=telemetry,
        pipeline_runner=_timed_runner,
        persist_scorecard=False,
    )

    assert max_in_flight >= 2
    assert max_in_flight <= 4
    assert [case_score.caseId for case_score in scorecard.cases] == [case.caseId for case in cases]
    assert scorecard.overallFieldAccuracy == 1.0
    assert scorecard.overallSlotAccuracy == 1.0
    assert scorecard.overallConflictRecall == 1.0
    assert scorecard.overallHazardRecall == 1.0
    assert scorecard.overallZeroHallucinationRate == 1.0


@pytest.mark.asyncio
async def test_generate_synthetic_benchmark_case_filters_unverified_images() -> None:
    """Verify generate_synthetic_benchmark_case uses router and sanitizes invalid image filenames."""
    base_case = load_benchmark_cases()[0]

    class _StubRouter:
        async def generate_structured_reasoning(
            self,
            stage: Any,
            prompt: str,
            response_model: type[BenchmarkCase],
            system_instruction: str | None = None,
        ) -> tuple[BenchmarkCase, StageTrace]:
            del stage, prompt, response_model, system_instruction
            generated = base_case.model_copy(
                update={
                    "caseId": "bench-synth-05",
                    "imageFileNames": ["does_not_exist.jpeg"],
                }
            )
            trace = StageTrace(
                stage="cross_modal_synthesis",
                provider="gemini",
                model="gemini-2.5-pro",
                durationMs=12,
                fallbackUsed=False,
            )
            return generated, trace

    generated_case, trace = await generate_synthetic_benchmark_case(
        "R290 propane heat pump near basement light well",
        router=_StubRouter(),
    )
    assert generated_case.caseId == "bench-synth-05"
    assert trace.provider == "gemini"
    assert generated_case.imageFileNames
    for image_name in generated_case.imageFileNames:
        assert (CHALLENGE_IMAGES_DIR / image_name).is_file()


def test_evals_api_endpoints_integration(
    client: TestClient,
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    """Verify GET /benchmarks, POST /run, and GET /telemetry match frontend contract 1:1."""
    isolated_telemetry = ClickHouseService(local_jsonl_path=tmp_path / "api_telemetry.jsonl")
    monkeypatch.setattr(eval_router, "get_clickhouse_service", lambda: isolated_telemetry)

    # 1. GET /api/v1/evals/benchmarks
    bench_resp = client.get("/api/v1/evals/benchmarks")
    assert bench_resp.status_code == 200
    benchmarks = [BenchmarkCase.model_validate(item) for item in bench_resp.json()]
    assert len(benchmarks) == 4

    # 2. POST /api/v1/evals/run
    run_resp = client.post("/api/v1/evals/run")
    assert run_resp.status_code == 200
    scorecard = BenchmarkScorecard.model_validate(run_resp.json())
    assert len(scorecard.cases) == 4
    assert scorecard.overallZeroHallucinationRate == 1.0

    # 3. GET /api/v1/evals/telemetry
    telemetry_resp = client.get("/api/v1/evals/telemetry")
    assert telemetry_resp.status_code == 200
    summary = TelemetrySummaryResponse.model_validate(telemetry_resp.json())
    assert summary.clickhouseEnabled is False
    assert summary.clickhouseConnected is False
    assert summary.latestScorecard is not None
    assert summary.latestScorecard.runId == scorecard.runId
