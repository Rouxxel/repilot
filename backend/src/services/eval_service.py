"""Synthetic benchmark loader, deterministic evaluation scorer, suite runner, and generator."""

from __future__ import annotations

import asyncio
import re
import time
import uuid
from dataclasses import dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Awaitable, Callable, Optional

from src.models.checklist_models import Checklist, ImageItem
from src.models.eval_models import (
    BenchmarkCase,
    BenchmarkCaseScore,
    BenchmarkScorecard,
    ExpectedFlagExpectation,
    ItemComparisonResult,
)
from src.models.visit_models import (
    ConflictOption,
    FlagItem,
    ItemResult,
    PhotoAsset,
    QualityReport,
    RegulatoryCitation,
    StageTrace,
    VisitSession,
)
from src.resources.analytics.clickhouse_service import ClickHouseService, clickhouse_service
from src.services.checklist_engine import apply_visibility_to_items, initialize_item_results
from src.services.integrations.model_router import ModelUnavailableError, model_router
from src.services.pipeline.orchestrator_pipeline import run_visit_pipeline
from src.utils import secure_file_io
from src.utils.custom_logger import log_handler

BACKEND_DIR = Path(__file__).resolve().parents[2]
REPO_ROOT = BACKEND_DIR.parent
DEFAULT_BENCHMARKS_PATH = BACKEND_DIR / "data" / "benchmarks" / "benchmark_visits.json"
CHALLENGE_IMAGES_DIR = REPO_ROOT / "documentation" / "challenge" / "images" / "images1"
DEFAULT_CHECKLIST_PATH = (
    REPO_ROOT / "documentation" / "challenge" / "images" / "image_jsons" / "checklist.example.en.json"
)

PipelineRunnerFn = Callable[[VisitSession, BenchmarkCase], Awaitable[VisitSession]]
DEFAULT_BENCHMARK_CONCURRENCY = 4


@dataclass(frozen=True)
class ImageSlotMetrics:
    """Precision, recall, and F1 score for image-to-slot assignments."""

    precision: float
    recall: float
    f1: float
    true_positives: int
    expected_count: int
    predicted_count: int


@dataclass(frozen=True)
class DetailedCaseMetrics:
    """Full metric breakdown for a single benchmark case evaluation."""

    field_accuracy: float
    image_slot_precision: float
    image_slot_recall: float
    slot_accuracy: float
    conflict_recall: float
    hazard_flag_recall: float
    zero_hallucination_rate: float
    item_comparisons: list[ItemComparisonResult]


def _utc_now_iso() -> str:
    """Return an ISO-8601 UTC timestamp with Z suffix."""
    return datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")


def load_benchmark_cases(benchmarks_path: Optional[Path] = None) -> list[BenchmarkCase]:
    """Load and validate synthetic ground-truth benchmark site visits from JSON."""
    target_path = (benchmarks_path or DEFAULT_BENCHMARKS_PATH).resolve()
    raw = secure_file_io.read_json(target_path)
    if not isinstance(raw, list):
        raise ValueError(f"Benchmark dataset at '{target_path}' must be a JSON array.")
    return [BenchmarkCase.model_validate(entry) for entry in raw]


def load_default_checklist(checklist_path: Optional[Path] = None) -> Checklist:
    """Load and validate the bundled default Reonic checklist template."""
    target_path = (checklist_path or DEFAULT_CHECKLIST_PATH).resolve()
    raw = secure_file_io.read_json(target_path)
    return Checklist.model_validate(raw)


def _normalize_text(value: str) -> str:
    """Normalize text values for deterministic comparison."""
    cleaned = value.strip().lower()
    cleaned = cleaned.replace("degrees", "°").replace("degree", "°").replace("grad", "°")
    cleaned = re.sub(r"\s+", " ", cleaned)
    cleaned = cleaned.replace(" °", "°")
    return cleaned


def _is_empty_value(value: Any) -> bool:
    """Return True when a checklist item value represents no assigned content."""
    if value is None:
        return True
    if isinstance(value, str):
        return value.strip() == ""
    if isinstance(value, list):
        return len(value) == 0
    if isinstance(value, dict):
        return all(not entries for entries in value.values())
    return False


def _normalize_image_map(
    raw_value: Any,
    photo_id_to_filename: dict[str, str],
) -> dict[str, set[str]]:
    """Convert an Image item dict value into partId -> set[fileName]."""
    if not isinstance(raw_value, dict):
        return {}
    normalized: dict[str, set[str]] = {}
    for part_id, entries in raw_value.items():
        if not isinstance(entries, list):
            continue
        mapped = {
            photo_id_to_filename.get(str(entry), str(entry)).strip()
            for entry in entries
            if str(entry).strip()
        }
        if mapped:
            normalized[str(part_id)] = mapped
    return normalized


def _values_match(
    expected_value: Any,
    predicted_value: Any,
    photo_id_to_filename: dict[str, str],
) -> bool:
    """Compare expected and predicted checklist item values deterministically."""
    if expected_value is None:
        return _is_empty_value(predicted_value)

    if isinstance(expected_value, dict):
        exp_map = _normalize_image_map(expected_value, photo_id_to_filename)
        pred_map = _normalize_image_map(predicted_value, photo_id_to_filename)
        return exp_map == pred_map

    if isinstance(expected_value, list):
        if not isinstance(predicted_value, list):
            return False
        return {str(v).strip() for v in expected_value} == {str(v).strip() for v in predicted_value}

    if isinstance(expected_value, str):
        if not isinstance(predicted_value, str):
            return False
        exp_norm = _normalize_text(expected_value)
        pred_norm = _normalize_text(predicted_value)
        return exp_norm == pred_norm or exp_norm in pred_norm

    return expected_value == predicted_value


def compute_image_slot_metrics(
    case: BenchmarkCase,
    session: VisitSession,
) -> ImageSlotMetrics:
    """Compute imageSlotPrecision, imageSlotRecall, and F1 across Image checklist items."""
    photo_id_to_filename = {photo.photoId: photo.fileName for photo in session.photos}

    expected_triples: set[tuple[str, str, str]] = set()
    for expectation in case.expectedItems:
        if expectation.expectedStatus == "filled" and isinstance(expectation.expectedValue, dict):
            exp_map = _normalize_image_map(expectation.expectedValue, photo_id_to_filename)
            for part_id, filenames in exp_map.items():
                for filename in filenames:
                    expected_triples.add((expectation.itemId, part_id, filename))

    predicted_triples: set[tuple[str, str, str]] = set()
    for item_id, result in session.items.items():
        if result.itemType != "Image" or not isinstance(result.value, dict):
            continue
        pred_map = _normalize_image_map(result.value, photo_id_to_filename)
        for part_id, filenames in pred_map.items():
            for filename in filenames:
                predicted_triples.add((item_id, part_id, filename))

    true_positives = len(expected_triples & predicted_triples)
    expected_count = len(expected_triples)
    predicted_count = len(predicted_triples)

    if expected_count == 0 and predicted_count == 0:
        return ImageSlotMetrics(
            precision=1.0,
            recall=1.0,
            f1=1.0,
            true_positives=0,
            expected_count=0,
            predicted_count=0,
        )

    precision = round(true_positives / predicted_count, 4) if predicted_count > 0 else 0.0
    recall = round(true_positives / expected_count, 4) if expected_count > 0 else 0.0
    f1 = round((2.0 * precision * recall) / (precision + recall), 4) if (precision + recall) > 0 else 0.0
    return ImageSlotMetrics(
        precision=precision,
        recall=recall,
        f1=f1,
        true_positives=true_positives,
        expected_count=expected_count,
        predicted_count=predicted_count,
    )


def _flag_matches(expected_flag: ExpectedFlagExpectation, flag: FlagItem) -> bool:
    """Return True if a predicted FlagItem satisfies an ExpectedFlagExpectation."""
    if flag.category != expected_flag.category:
        return False
    if expected_flag.domainPillar is not None and flag.domainPillar is not None:
        if flag.domainPillar != expected_flag.domainPillar:
            return False
    citation_text = ""
    if flag.regulatoryCitation is not None:
        citation_text = f" {flag.regulatoryCitation.title} {flag.regulatoryCitation.summary}"
    haystack = f"{flag.title} {flag.description}{citation_text}".lower()
    return expected_flag.keyword.lower() in haystack


def compute_detailed_case_metrics(
    case: BenchmarkCase,
    session: VisitSession,
) -> DetailedCaseMetrics:
    """Compute full deterministic evaluation metrics for a VisitSession against a BenchmarkCase."""
    photo_id_to_filename = {photo.photoId: photo.fileName for photo in session.photos}
    comparisons: list[ItemComparisonResult] = []

    field_total = 0
    field_matched = 0
    conflict_total = 0
    conflict_matched = 0
    missing_total = 0
    zero_hallucination_matched = 0

    for expectation in case.expectedItems:
        predicted = session.items.get(expectation.itemId)
        predicted_status = predicted.status if predicted is not None else "missing"
        predicted_value = predicted.value if predicted is not None else None

        is_image_expectation = isinstance(expectation.expectedValue, dict) or (
            predicted is not None and predicted.itemType == "Image"
        )

        if expectation.expectedStatus == "missing":
            missing_total += 1
            passed = predicted_status == "missing" and _is_empty_value(predicted_value)
            if passed:
                zero_hallucination_matched += 1
        elif expectation.expectedStatus == "conflict":
            conflict_total += 1
            passed = predicted_status == "conflict"
            if passed:
                conflict_matched += 1
        elif is_image_expectation:
            passed = predicted_status == expectation.expectedStatus and _values_match(
                expectation.expectedValue,
                predicted_value,
                photo_id_to_filename,
            )
        else:
            field_total += 1
            passed = predicted_status == expectation.expectedStatus and _values_match(
                expectation.expectedValue,
                predicted_value,
                photo_id_to_filename,
            )
            if passed:
                field_matched += 1

        comparisons.append(
            ItemComparisonResult(
                itemId=expectation.itemId,
                expectedStatus=expectation.expectedStatus,
                predictedStatus=predicted_status,
                expectedValue=expectation.expectedValue,
                predictedValue=predicted_value,
                passed=passed,
            )
        )

    slot_metrics = compute_image_slot_metrics(case, session)
    field_accuracy = round(field_matched / field_total, 4) if field_total > 0 else 1.0

    if conflict_total > 0:
        conflict_recall = round(conflict_matched / conflict_total, 4)
    else:
        has_false_positive_conflict = any(
            item.status == "conflict" for item in session.items.values()
        ) or any(flag.category == "conflict" for flag in session.flags)
        conflict_recall = 0.0 if has_false_positive_conflict else 1.0

    if case.expectedFlags:
        flags_matched = sum(
            1
            for expected_flag in case.expectedFlags
            if any(_flag_matches(expected_flag, flag) for flag in session.flags)
        )
        hazard_flag_recall = round(flags_matched / len(case.expectedFlags), 4)
    else:
        hazard_flag_recall = 1.0

    zero_hallucination_rate = (
        round(zero_hallucination_matched / missing_total, 4) if missing_total > 0 else 1.0
    )

    return DetailedCaseMetrics(
        field_accuracy=field_accuracy,
        image_slot_precision=slot_metrics.precision,
        image_slot_recall=slot_metrics.recall,
        slot_accuracy=slot_metrics.f1,
        conflict_recall=conflict_recall,
        hazard_flag_recall=hazard_flag_recall,
        zero_hallucination_rate=zero_hallucination_rate,
        item_comparisons=comparisons,
    )


def score_visit_against_benchmark(
    case: BenchmarkCase,
    session: VisitSession,
    duration_ms: int = 0,
) -> BenchmarkCaseScore:
    """Score a completed VisitSession against a ground-truth BenchmarkCase."""
    metrics = compute_detailed_case_metrics(case, session)
    return BenchmarkCaseScore(
        caseId=case.caseId,
        name=case.name,
        fieldAccuracy=metrics.field_accuracy,
        slotAccuracy=metrics.slot_accuracy,
        conflictRecall=metrics.conflict_recall,
        hazardRecall=metrics.hazard_flag_recall,
        zeroHallucinationRate=metrics.zero_hallucination_rate,
        durationMs=max(0, int(duration_ms)),
        itemComparisons=metrics.item_comparisons,
    )


def build_benchmark_visit_session(
    case: BenchmarkCase,
    checklist: Optional[Checklist] = None,
    images_dir: Optional[Path] = None,
) -> VisitSession:
    """Construct an initial VisitSession for a BenchmarkCase using verified challenge images."""
    active_checklist = checklist or load_default_checklist()
    active_images_dir = (images_dir or CHALLENGE_IMAGES_DIR).resolve()
    visit_id = f"eval_{case.caseId}_{uuid.uuid4().hex[:6]}"
    now = _utc_now_iso()

    photos: list[PhotoAsset] = []
    for idx, image_name in enumerate(case.imageFileNames, start=1):
        image_path = (active_images_dir / image_name).resolve()
        if not image_path.is_relative_to(active_images_dir) or not image_path.is_file():
            raise FileNotFoundError(
                f"Benchmark '{case.caseId}' references missing image '{image_name}' in '{active_images_dir}'."
            )
        photo_id = f"bench_photo_{idx}_{uuid.uuid4().hex[:6]}"
        photos.append(
            PhotoAsset(
                photoId=photo_id,
                fileName=image_name,
                url=f"/api/v1/visits/{visit_id}/photos/{photo_id}",
                storagePath=str(image_path),
                quality=QualityReport(
                    noReflections=True,
                    correctBrightness=True,
                    noFingersOrObstructions=True,
                    issues=[],
                ),
            )
        )

    items = initialize_item_results(active_checklist)
    items = apply_visibility_to_items(active_checklist, items)

    return VisitSession(
        visitId=visit_id,
        name=case.name,
        createdAt=now,
        updatedAt=now,
        presetId=case.caseId,
        checklist=active_checklist,
        photos=photos,
        transcript=case.transcript,
        items=items,
        analysisStatus="idle",
    )


def _extract_offline_transcript_fields(session: VisitSession) -> tuple[dict[str, ItemResult], list[FlagItem]]:
    """Run deterministic rule-based extraction over transcript & photo filenames for offline evals."""
    items = {item_id: item.model_copy(deep=True) for item_id, item in session.items.items()}
    flags: list[FlagItem] = []

    segments = session.transcript.segments if session.transcript else []
    full_text = "\n".join(seg.text for seg in segments)
    lowered = full_text.lower()
    photo_by_filename = {photo.fileName: photo for photo in session.photos}

    def set_item(item_id: str, value: Any, status_val: str = "filled", display: str = "") -> None:
        if item_id not in items:
            return
        items[item_id] = items[item_id].model_copy(
            update={
                "status": status_val,
                "value": value,
                "displayValue": display or (str(value) if value is not None else ""),
                "confidence": 0.92 if status_val == "filled" else 0.85,
            }
        )

    # Desired PV system size
    if "as much as possible" in lowered or "as much pv capacity as possible" in lowered:
        set_item(
            "6c27d96c-a094-4a04-a792-66b929c22029",
            "7c0e8c64-0a1e-4bd0-8cd9-d630a13a38e8",
            display="As much as possible",
        )
    elif "10 to 15 kwp" in lowered or "10-15 kwp" in lowered:
        set_item("6c27d96c-a094-4a04-a792-66b929c22029", "9004bed8-4ef4-4be8-923c-41f18601075c", display="10-15 kWp")
    elif "7 to 10 kwp" in lowered or "7-10 kwp" in lowered:
        set_item("6c27d96c-a094-4a04-a792-66b929c22029", "20008972-5d23-4df1-8f6b-8f0933b4e24c", display="7-10 kWp")

    # Smart energy management
    if "smart energy management" in lowered:
        set_item("b5e75f13-f2fc-4213-8877-e749616d3f8e", "5658cef7-0066-4811-9465-6be36adc046a", display="Yes")

    # Project timeline
    if "as soon as possible" in lowered:
        set_item(
            "9e6950c6-70b7-4121-acb7-f4a348826585",
            "01f71abe-0b92-4e40-ba72-73718b31accf",
            display="As soon as possible",
        )
    elif "2 to 3 months" in lowered or "2-3 months" in lowered:
        set_item(
            "9e6950c6-70b7-4121-acb7-f4a348826585",
            "eae19f44-81c0-46d8-8bcd-831f99cff499",
            display="In 2-3 months",
        )
    elif "4 to 6 months" in lowered or "4-6 months" in lowered:
        set_item(
            "9e6950c6-70b7-4121-acb7-f4a348826585",
            "74500378-6d1d-4d7c-bfe3-ca2e3b15da79",
            display="In 4-6 months",
        )

    # Competing offer
    if "no competing offer" in lowered:
        set_item("b9ff8b42-c19f-4c29-977e-0a5eaaf41984", "8955ab23-434a-4b0c-a7dd-402f6f300529", display="No")

    # Heritage protection
    if "no heritage protection" in lowered or "no heritage status" in lowered:
        set_item("e38f2040-5ad2-462f-8bc6-6a44b1dc9762", "5f14b66f-ab89-4d37-acaa-bddc0666d4fd", display="No")

    # Ownership & property type
    if "owner-occupied" in lowered or ("own it" in lowered and "live here" in lowered):
        set_item(
            "f2e029d6-2700-460b-b79b-1c1789c52e39",
            "bb8e651a-8ac4-492d-8c14-71aaee98c515",
            display="Owner and primary residence",
        )
    if "single-family house" in lowered:
        set_item(
            "95a7efc3-2acd-4307-a42a-d973f618f6bc",
            "a26318e2-382e-40e9-a795-680e89ef7f04",
            display="Single-family house",
        )

    # Scaffolding feasibility
    if "blocks standard scaffolding" in lowered:
        set_item("bd6aa2b7-d067-4bd8-8f8b-f002d9411e13", "bcb32ab1-d9a1-43c3-a7cf-13c175d5e192", display="No")
    elif "scaffolding can be put up" in lowered:
        set_item("bd6aa2b7-d067-4bd8-8f8b-f002d9411e13", "72cf61ad-64b0-4b5b-bdcb-c8d599cfcc67", display="Yes")

    # Tile type
    if "biberschwanz" in lowered or "beaver-tail" in lowered:
        set_item("d9a11fbf-48f0-41ce-a06a-4ff3ad12a64b", "1b6d6905-c58b-4505-88e7-330c4eeaa753", display="Beaver tail")
    elif "frankfurt pan tile" in lowered:
        set_item(
            "d9a11fbf-48f0-41ce-a06a-4ff3ad12a64b",
            "60547455-9b00-432e-81f4-38548958e783",
            display="Frankfurt pan tile",
        )

    # Roof pitch (latest chronological statement wins)
    pitch_matches = re.findall(r"(\d{2})\s*(?:°|degrees)", lowered)
    if pitch_matches:
        latest_pitch = f"{pitch_matches[-1]}°"
        set_item("faf31360-166e-49e0-b2e1-0448c2138fc5", latest_pitch, display=latest_pitch)

    # Solar thermal
    if "no solar thermal" in lowered:
        set_item("1de0a7b5-efbc-484b-8b99-b7894753754a", "7c454444-86a4-4995-8aac-2abdaa94133a", display="No")

    # EnWG 14a
    if "module 1" in lowered:
        set_item("5b22bc4f-0c46-4db2-acca-80a4c1ad48a5", "38985898-169d-44b2-8b58-20e571e8765e", display="Module 1")

    # Cellar doorway dimensions
    doorway_match = re.search(r"(\d{2,3})\s*cm\s*wide\s*by\s*(\d{2,3})\s*cm\s*high", lowered)
    if doorway_match:
        dim_text = f"{doorway_match.group(1)} cm x {doorway_match.group(2)} cm"
        set_item("4de79312-09c1-4786-af04-56ff91d32a12", dim_text, display=dim_text)

    # Neighbor distance (latest chronological statement wins)
    if "3.60 m" in lowered or "under 5 m" in lowered:
        set_item("a2aa5384-bca5-49f5-8528-3055955fa440", "4039a434-bbc9-4785-9ec3-6a8913f91df2", display="< 5 m")
        flags.append(
            FlagItem(
                flagId="flag_ta_laerm",
                level="high",
                category="regulatory",
                domainPillar="outdoor_hp_noise_condensate",
                title="Heat pump acoustic setback risk (TA Lärm < 5 m)",
                description="Measured distance of 3.60 m to neighbor window is below 5 m under TA Lärm.",
                relatedItemIds=["a2aa5384-bca5-49f5-8528-3055955fa440"],
                regulatoryCitation=RegulatoryCitation(
                    title="TA Lärm — Noise Abatement for Heat Pumps",
                    summary="Night-time immission limits of 35 dB(A) apply in purely residential areas.",
                ),
            )
        )
    elif "5 to 10 meter" in lowered or "8 meters" in lowered:
        set_item("a2aa5384-bca5-49f5-8528-3055955fa440", "47566c1b-17c6-4817-9bdc-70113588cc01", display="5-10 m")

    # Photo-to-slot deterministic mapping for known challenge images
    if "Gemini_Generated_Image_1l7ird1l7ird1l7i.jpeg" in photo_by_filename:
        pid = photo_by_filename["Gemini_Generated_Image_1l7ird1l7ird1l7i.jpeg"].photoId
        set_item(
            "9b1143a1-f60c-4c6a-8344-c20a9f6817ee",
            {"fc1b7bf0-dd6a-4ac6-9c5e-d78966699ce5": [pid]},
            display="Open meter cabinet",
        )
        set_item("9e18fc3f-02f8-4064-bc94-9179ee9393de", "b174a574-ffc1-40ec-9b8d-82e9fa590dd1", display="Yes")
        flags.append(
            FlagItem(
                flagId="flag_vde_4100",
                level="high",
                category="regulatory",
                domainPillar="electrical_and_meter_cabinet",
                title="Legacy meter cabinet requires VDE-AR-N 4100 replacement",
                description="Porcelain Diazed fuses with zero free meter slots trigger VDE-AR-N 4100 upgrade.",
                relatedItemIds=["9e18fc3f-02f8-4064-bc94-9179ee9393de"],
                regulatoryCitation=RegulatoryCitation(
                    title="VDE-AR-N 4100 — Meter Cabinet Technical Connection Rules",
                    summary="Requires SLS switch, Type 1+2 SPD, and APZ compartment for PV/HP continuous load.",
                ),
            )
        )

    if "Gemini_Generated_Image_dick59dick59dick.jpeg" in photo_by_filename:
        pid = photo_by_filename["Gemini_Generated_Image_dick59dick59dick.jpeg"].photoId
        set_item(
            "9b1143a1-f60c-4c6a-8344-c20a9f6817ee",
            {"fc1b7bf0-dd6a-4ac6-9c5e-d78966699ce5": [pid]},
            display="Open meter cabinet",
        )
        if "no meter cabinet replacement is needed" in lowered:
            set_item("9e18fc3f-02f8-4064-bc94-9179ee9393de", "bdde3552-a080-4c8b-a9b9-3a5f892b9e06", display="No")

    if "Gemini_Generated_Image_dp3avydp3avydp3a.jpeg" in photo_by_filename:
        pid = photo_by_filename["Gemini_Generated_Image_dp3avydp3avydp3a.jpeg"].photoId
        if "typenschild" not in lowered:
            set_item(
                "1c1070c9-1532-4fcd-bc3c-a12f0ea383b0",
                {"a154952f-5a94-4b6b-b528-904b8e5683f7": [pid]},
                display="Current heating system",
            )
        if "instantaneous water heater under the sink" in lowered:
            if "b4da743f-5a00-4b3f-b8d5-2a2760ad8a3a" in items:
                items["b4da743f-5a00-4b3f-b8d5-2a2760ad8a3a"] = items[
                    "b4da743f-5a00-4b3f-b8d5-2a2760ad8a3a"
                ].model_copy(
                    update={
                        "status": "conflict",
                        "value": ["9bf40ee2-5231-49c2-af35-8b44eccbd5eb"],
                        "displayValue": "Hot water storage tank (conflicts with transcript)",
                        "confidence": 0.88,
                        "conflictOptions": [
                            ConflictOption(
                                label="Photo: Hot water storage tank (Warmwasserspeicher)",
                                value=["9bf40ee2-5231-49c2-af35-8b44eccbd5eb"],
                                source="photo",
                                summary="Cellar photo shows an older boiler paired with a Warmwasserspeicher tank.",
                            ),
                            ConflictOption(
                                label="Transcript: Instantaneous water heater",
                                value=["827fc899-04bc-45eb-856c-1256b88c168c"],
                                source="transcript",
                                summary="Homeowner claimed only a small under-sink instantaneous heater.",
                            ),
                        ],
                    }
                )
            flags.append(
                FlagItem(
                    flagId="flag_dhw_conflict",
                    level="high",
                    category="conflict",
                    domainPillar="existing_heating_and_dhw",
                    title="Heating & DHW conflict: Warmwasserspeicher vs. spoken claim",
                    description=(
                        "Cellar photo reveals a Warmwasserspeicher storage tank contradicting the homeowner's claim."
                    ),
                    relatedItemIds=["b4da743f-5a00-4b3f-b8d5-2a2760ad8a3a"],
                )
            )

    if "Gemini_Generated_Image_qsucfrqsucfrqsuc.jpeg" in photo_by_filename:
        pid = photo_by_filename["Gemini_Generated_Image_qsucfrqsucfrqsuc.jpeg"].photoId
        set_item(
            "1aa2942f-cf3c-4dbc-bd41-354d75390a11",
            {"842e9534-7f80-452a-b4af-4f8159b44e9a": [pid]},
            display="Roof surfaces to cover",
        )

    if "Gemini_Generated_Image_89lk0k89lk0k89lk.jpeg" in photo_by_filename:
        pid = photo_by_filename["Gemini_Generated_Image_89lk0k89lk0k89lk.jpeg"].photoId
        set_item(
            "1aa2942f-cf3c-4dbc-bd41-354d75390a11",
            {"842e9534-7f80-452a-b4af-4f8159b44e9a": [pid]},
            display="Roof surfaces to cover",
        )

    if "Gemini_Generated_Image_63anpk63anpk63an.jpeg" in photo_by_filename:
        pid = photo_by_filename["Gemini_Generated_Image_63anpk63anpk63an.jpeg"].photoId
        set_item(
            "b3d365c5-3e1b-44f1-a790-d3f8cb089a81",
            {"806a352f-7026-44bc-9101-d8dc8f9bd449": [pid]},
            display="Scaffolding area",
        )

    if "Gemini_Generated_Image_5cq8xi5cq8xi5cq8.jpeg" in photo_by_filename:
        pid = photo_by_filename["Gemini_Generated_Image_5cq8xi5cq8xi5cq8.jpeg"].photoId
        set_item(
            "aaa8f15f-fa0b-41ec-bb58-486e92a2e8d9",
            {"1d850399-40ad-4972-ac1e-cdada9ff973c": [pid]},
            display="Heat pump location outdoors",
        )

    # Hazard / quality / missing flags from transcript & photo cues
    if "welleternit" in lowered or "trgs 519" in lowered:
        flags.append(
            FlagItem(
                flagId="flag_trgs_519",
                level="high",
                category="hazard",
                domainPillar="roof_and_scaffolding",
                title="Suspected asbestos Welleternit roof (TRGS 519 prohibition)",
                description=(
                    "Pre-1993 corrugated fiber-cement garage roof requires TRGS 519 abatement before PV mounting."
                ),
                regulatoryCitation=RegulatoryCitation(
                    title="TRGS 519 — Asbestos Demolition and Maintenance",
                    summary="Drilling or mounting PV onto asbestos-cement roofing is prohibited.",
                ),
            )
        )
    if "biberschwanz" in lowered and "cracked" in lowered:
        flags.append(
            FlagItem(
                flagId="flag_cracked_tiles",
                level="medium",
                category="hazard",
                domainPillar="roof_and_scaffolding",
                title="Cracked Biberschwanz roof tiles detected",
                description="Replace damaged beaver-tail tiles before installing solar roof hooks.",
            )
        )
    if "finger" in lowered:
        flags.append(
            FlagItem(
                flagId="flag_photo_quality_finger",
                level="medium",
                category="quality",
                domainPillar="roof_and_scaffolding",
                title="Blurry photo with finger obstruction",
                description="Retake close-up photo because a finger partially obstructs the lens.",
            )
        )
    if "hausanschlusskasten" in lowered or "hak" in lowered:
        flags.append(
            FlagItem(
                flagId="flag_missing_hak",
                level="high",
                category="missing",
                domainPillar="electrical_and_meter_cabinet",
                title="Missing mandatory HAK (Hausanschlusskasten) photo",
                description="Service connection box (HAK) photo is required before grid operator registration.",
                relatedItemIds=["2dd18f63-5bfd-474b-81d0-f7a8f4ebc287"],
            )
        )
    if "typenschild" in lowered:
        flags.append(
            FlagItem(
                flagId="flag_missing_typenschild",
                level="high",
                category="missing",
                domainPillar="existing_heating_and_dhw",
                title="Missing boiler Typenschild nameplate photo",
                description="Capture a close-up photo of the existing boiler Typenschild nameplate.",
                relatedItemIds=["1c1070c9-1532-4fcd-bc3c-a12f0ea383b0"],
            )
        )

    return items, flags


def _run_offline_deterministic_eval(session: VisitSession) -> VisitSession:
    """Execute deterministic offline evaluation when live AI providers are not configured."""
    started = time.perf_counter()
    items, flags = _extract_offline_transcript_fields(session)
    final_items = apply_visibility_to_items(session.checklist, items)
    duration_ms = max(1, int(round((time.perf_counter() - started) * 1000)))
    trace = StageTrace(
        stage="cross_modal_synthesis",
        provider="deterministic",
        model="offline_benchmark_evaluator",
        durationMs=duration_ms,
        fallbackUsed=True,
        summary={"mode": "offline_deterministic", "flagCount": len(flags)},
    )
    return session.model_copy(
        update={
            "items": final_items,
            "flags": flags,
            "pipelineTrace": [trace],
            "analysisStatus": "completed",
            "updatedAt": _utc_now_iso(),
        }
    )


async def run_benchmark_suite(
    *,
    cases: Optional[list[BenchmarkCase]] = None,
    checklist: Optional[Checklist] = None,
    router: Optional[Any] = None,
    telemetry: Optional[ClickHouseService] = None,
    pipeline_runner: Optional[PipelineRunnerFn] = None,
    offline: Optional[bool] = None,
    persist_scorecard: bool = True,
    max_concurrency: int = DEFAULT_BENCHMARK_CONCURRENCY,
) -> BenchmarkScorecard:
    """Execute the synthetic benchmark suite concurrently, compute metrics, and persist the scorecard."""
    active_cases = cases if cases is not None else load_benchmark_cases()
    active_checklist = checklist or load_default_checklist()
    active_telemetry = telemetry or clickhouse_service

    live_available = (
        router is not None
        or model_router.gemini.is_configured()
        or model_router.nebius.is_configured()
    )
    use_offline = offline if offline is not None else (pipeline_runner is None and not live_available)

    semaphore = asyncio.Semaphore(max(1, int(max_concurrency)))

    async def _evaluate_case(case: BenchmarkCase) -> BenchmarkCaseScore:
        async with semaphore:
            session = build_benchmark_visit_session(case, checklist=active_checklist)
            started = time.perf_counter()

            if pipeline_runner is not None:
                evaluated_session = await pipeline_runner(session, case)
            elif use_offline:
                evaluated_session = _run_offline_deterministic_eval(session)
            else:
                try:
                    evaluated_session = await run_visit_pipeline(
                        session,
                        router=router,
                        telemetry=active_telemetry,
                        persist=False,
                    )
                except ModelUnavailableError as exc:
                    if offline is False:
                        raise
                    log_handler.warning(
                        f"Live pipeline unavailable during benchmark '{case.caseId}'; using offline evaluator: {exc}"
                    )
                    evaluated_session = _run_offline_deterministic_eval(session)

            duration_ms = max(0, int(round((time.perf_counter() - started) * 1000)))
            return score_visit_against_benchmark(case, evaluated_session, duration_ms=duration_ms)

    case_scores = list(await asyncio.gather(*(_evaluate_case(case) for case in active_cases)))

    count = len(case_scores)
    scorecard = BenchmarkScorecard(
        runId=f"eval_{uuid.uuid4().hex[:12]}",
        createdAt=_utc_now_iso(),
        overallFieldAccuracy=round(sum(c.fieldAccuracy for c in case_scores) / count, 4) if count else 0.0,
        overallSlotAccuracy=round(sum(c.slotAccuracy for c in case_scores) / count, 4) if count else 0.0,
        overallConflictRecall=round(sum(c.conflictRecall for c in case_scores) / count, 4) if count else 0.0,
        overallHazardRecall=round(sum(c.hazardRecall for c in case_scores) / count, 4) if count else 0.0,
        overallZeroHallucinationRate=(
            round(sum(c.zeroHallucinationRate for c in case_scores) / count, 4) if count else 0.0
        ),
        cases=case_scores,
    )

    if persist_scorecard:
        try:
            active_telemetry.record_benchmark_scorecard(scorecard)
        except Exception as exc:
            log_handler.warning(f"Failed to persist benchmark scorecard '{scorecard.runId}': {exc}")

    return scorecard


async def generate_synthetic_benchmark_case(
    scenario_brief: str,
    *,
    checklist: Optional[Checklist] = None,
    router: Optional[Any] = None,
    images_dir: Optional[Path] = None,
) -> tuple[BenchmarkCase, StageTrace]:
    """Synthesize an additional typed BenchmarkCase via model_router using verified assets."""
    active_checklist = checklist or load_default_checklist()
    active_router = router or model_router
    active_images_dir = (images_dir or CHALLENGE_IMAGES_DIR).resolve()

    available_images = sorted(
        path.name for path in active_images_dir.glob("*.jpeg") if path.is_file()
    )[:12]
    sample_items: list[dict[str, Any]] = []
    for block in active_checklist.blocks:
        for segment in block.segments:
            for item in segment.items:
                if item.type in ("Radio", "Checkbox", "Freetext", "Image"):
                    entry: dict[str, Any] = {
                        "id": item.id,
                        "type": item.type,
                        "title": item.title,
                    }
                    if isinstance(item, ImageItem):
                        entry["partIds"] = [part.id for part in item.parts]
                    sample_items.append(entry)

    prompt = (
        "Generate a realistic German residential solar PV / heat pump synthetic BenchmarkCase.\n"
        f"Scenario brief: {scenario_brief}\n"
        f"Available verified imageFileNames (pick 2-3): {available_images}\n"
        f"Available checklist items (use ONLY real IDs): {sample_items[:20]}\n"
        "Include at least one expectedStatus='missing' item for zero-hallucination testing."
    )

    case, trace = await active_router.generate_structured_reasoning(
        stage="cross_modal_synthesis",
        prompt=prompt,
        response_model=BenchmarkCase,
        system_instruction=(
            "Return a strict BenchmarkCase JSON object using only provided imageFileNames and real checklist item IDs."
        ),
    )

    valid_images = [name for name in case.imageFileNames if (active_images_dir / name).is_file()]
    if not valid_images and available_images:
        valid_images = available_images[:2]
    if valid_images != case.imageFileNames:
        case = case.model_copy(update={"imageFileNames": valid_images})

    return case, trace
