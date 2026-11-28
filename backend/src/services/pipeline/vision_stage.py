"""Stage A: Parallel pixel-only vision inspection, slot assignment, and photo quality checks."""

from __future__ import annotations

import asyncio
import json
import time
from collections import defaultdict
from pathlib import Path
from typing import Any, Literal, Optional, Protocol, TypeVar, Union

from pydantic import BaseModel, ConfigDict, Field

from src.models.checklist_models import CheckboxItem, CheckboxPart, Checklist
from src.models.visit_models import (
    AssignedSlot,
    DomainPillar,
    FlagItem,
    PhotoAsset,
    PhotoEvidenceRef,
    QualityReport,
    StageName,
    StageProvider,
    StageTrace,
)
from src.services.checklist_engine import build_image_slot_catalog
from src.services.integrations.model_router import model_router
from src.utils import secure_file_io
from src.utils.custom_logger import log_handler

TModel = TypeVar("TModel", bound=BaseModel)


class VisionRouterProtocol(Protocol):
    """Minimal structural interface satisfied by ModelRouter and offline test doubles."""

    async def generate_structured_vision(
        self,
        stage: StageName,
        image_bytes: bytes,
        mime_type: str,
        prompt: str,
        response_model: type[TModel],
    ) -> tuple[TModel, StageTrace]: ...

DEFAULT_VISION_CONCURRENCY: int = 4

FactScalar = Union[str, int, float, bool, None]
QualityCriterion = Literal[
    "noReflections",
    "correctBrightness",
    "noFingersOrObstructions",
    "multipleAngles",
]

_QUALITY_ITEM_TITLE_KEYWORDS: tuple[str, ...] = (
    "photo quality",
    "fotoqualität",
    "fotoqualitaet",
    "bildqualität",
    "bildqualitaet",
    "image quality",
)

_CRITERION_KEYWORDS: dict[QualityCriterion, tuple[str, ...]] = {
    "noReflections": ("reflection", "glare", "spiegelung", "blendung", "reflexion"),
    "correctBrightness": ("brightness", "exposure", "dark", "overexpos", "underexpos", "helligkeit", "belichtung"),
    "noFingersOrObstructions": (
        "finger",
        "shadow",
        "obstruction",
        "other object",
        "schatten",
        "verdeck",
        "objekt",
    ),
    "multipleAngles": ("different angle", "multiple angle", "angles", "perspektiv", "winkel", "ansicht"),
}


class SlotMatchCandidate(BaseModel):
    """Single VLM-proposed mapping from a photo to an ImagePart upload slot."""

    model_config = ConfigDict(extra="ignore")

    itemId: str
    partId: str
    confidence: float = Field(ge=0.0, le=1.0)
    rationale: str = ""


class VisualObservation(BaseModel):
    """Structured domain observation extracted purely from image pixels."""

    model_config = ConfigDict(extra="ignore")

    key: str
    value: str
    confidence: float = Field(default=0.8, ge=0.0, le=1.0)
    hazardHint: Optional[str] = None


class PhotoQualityAssessment(BaseModel):
    """VLM photo quality assessment for glare, exposure, obstructions, and view angle."""

    model_config = ConfigDict(extra="ignore")

    noReflections: bool
    correctBrightness: bool
    noFingersOrObstructions: bool
    issues: list[str] = Field(default_factory=list)
    viewAngle: str = ""


class PhotoVisionResponse(BaseModel):
    """Structured VLM output schema compatible with Gemini response_schema and Nebius JSON."""

    model_config = ConfigDict(extra="ignore")

    caption: str = ""
    detectedCategory: str = "unclassified"
    domainPillar: Optional[DomainPillar] = None
    assignedSlots: list[SlotMatchCandidate] = Field(default_factory=list)
    observations: list[VisualObservation] = Field(default_factory=list)
    quality: PhotoQualityAssessment


class QualityCheckEvaluation(BaseModel):
    """Deterministic visit-level evaluation of one Photo quality check CheckboxItem."""

    model_config = ConfigDict(extra="forbid")

    itemId: str
    itemTitle: str
    checkedPartIds: list[str] = Field(default_factory=list)
    uncheckedPartIds: list[str] = Field(default_factory=list)
    status: Literal["filled", "missing"]
    displayValue: str
    warnings: list[str] = Field(default_factory=list)
    evidence: list[PhotoEvidenceRef] = Field(default_factory=list)


class VisionStageResult(BaseModel):
    """Complete output of Stage A (vision_quality) for downstream synthesis and persistence."""

    model_config = ConfigDict(extra="forbid")

    photos: list[PhotoAsset] = Field(default_factory=list)
    slotAssignments: dict[str, dict[str, list[str]]] = Field(default_factory=dict)
    prunedAssignments: list[dict[str, Any]] = Field(default_factory=list)
    qualityChecks: dict[str, QualityCheckEvaluation] = Field(default_factory=dict)
    qualityFlags: list[FlagItem] = Field(default_factory=list)
    failedPhotoIds: list[str] = Field(default_factory=list)
    stageTrace: StageTrace


def _detect_mime_type(image_bytes: bytes, fallback_mime: str = "image/jpeg") -> str:
    """Infer MIME type strictly from image magic bytes without relying on filenames."""
    if image_bytes.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if image_bytes.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if len(image_bytes) >= 12 and image_bytes[:4] == b"RIFF" and image_bytes[8:12] == b"WEBP":
        return "image/webp"
    if image_bytes.startswith((b"GIF87a", b"GIF89a")):
        return "image/gif"
    if len(image_bytes) >= 12 and image_bytes[4:8] == b"ftyp":
        brand = image_bytes[8:12]
        if brand in (b"heic", b"heix", b"hevc", b"mif1"):
            return "image/heic"
        if brand == b"avif":
            return "image/avif"
    return fallback_mime


def _parse_fact_value(raw_value: str) -> FactScalar:
    """Convert concise VLM observation strings into typed scalar facts where unambiguous."""
    cleaned = raw_value.strip()
    if not cleaned:
        return None
    lowered = cleaned.lower()
    if lowered == "true":
        return True
    if lowered == "false":
        return False
    if lowered in ("null", "none"):
        return None
    try:
        if cleaned.isdigit() or (cleaned.startswith("-") and cleaned[1:].isdigit()):
            return int(cleaned)
        if "." in cleaned and not cleaned.endswith("."):
            return float(cleaned)
    except ValueError:
        pass
    return cleaned


def build_vision_inspection_prompt(
    photo_index: int,
    slot_catalog: list[dict[str, Any]],
) -> str:
    """Build a strictly pixel-only VLM prompt without any filename, path, or URL metadata."""
    catalog_json = json.dumps(slot_catalog, ensure_ascii=False, indent=2)
    return (
        f"You are an expert German residential solar PV, battery storage, and heat-pump site-visit inspector.\n"
        f"Inspect ONLY the visual pixels of attached photograph #{photo_index}. "
        f"Do NOT assume anything from filenames, upload order, or external metadata.\n\n"
        "### Task 1: Assign Domain Pillar & Checklist Image Slots\n"
        "- Choose the best matching `domainPillar` from:\n"
        "  1. `customer_profile_consumption`\n"
        "  2. `roof_and_scaffolding`\n"
        "  3. `electrical_and_meter_cabinet`\n"
        "  4. `equipment_and_cable_routing`\n"
        "  5. `existing_heating_and_dhw`\n"
        "  6. `outdoor_hp_noise_condensate`\n"
        "- Match this photo to zero, one, or more upload slots from the active checklist slot catalog below.\n"
        "- ONLY return exact `(itemId, partId)` pairs present in the catalog, each with `confidence` in [0.0, 1.0].\n\n"
        "### Task 2: Extract Structured Visual Observations Across Industry Pillars\n"
        "Emit concise snake_case `observations` (key/value pairs + optional `hazardHint`) for every visible detail:\n"
        "- **Roof & Scaffolding (`roof_and_scaffolding`):** roof shape (`Satteldach`, `Walmdach`, `Flachdach`, "
        "`Pultdach`), tile/covering (`Frankfurter Pfanne`, `Biberschwanz`, `Hohlpfanne`, `Flachziegel`, `Schiefer`, "
        "metal, bitumen), corrugated fiber-cement `Welleternit` or old artificial slate asbestos suspicion "
        "(TRGS 519, `hazardHint=\"asbestos_roof_suspected\"`), cracked/sagging tiles "
        "(`hazardHint=\"damaged_roof_tiles\"`), `Aufsparrendämmung` above-rafter insulation, obstructions "
        "(`Dachfenster`, `Gauben`, chimneys, satellite dishes, trees), and `Gerüst` scaffolding access obstacles.\n"
        "- **Electrical & `Zählerschrank` (`electrical_and_meter_cabinet`, VDE-AR-N 4100):** wooden/Bakelite vs. steel "
        "cabinet, Diazed/Neozed porcelain screw-in fuses (`Schraubsicherungen`) vs. DIN-rail MCBs, `SLS-Schalter` and "
        "`Überspannungsschutz` (SPD) presence, spare `Zählerfelder` & DIN rows, meter serial and `1.8.0` / `2.8.0` "
        "readings, `Hausanschlusskasten` (`HAK`) seal and amperage (`35A` vs `63A`), and `Potentialausgleichsschiene` "
        "grounding bar (`hazardHint=\"legacy_meter_cabinet\"` when outdated).\n"
        "- **Equipment & Cable Routing (`equipment_and_cable_routing`), Indoor Heating (`existing_heating_and_dhw`), & "
        "Outdoor HP (`outdoor_hp_noise_condensate`):** inverter/battery wall substrate & damp/frost risks, "
        "`Typenschild` boiler brand/model/kW/year, oil tank presence, `Fußbodenheizung` manifold vs. `Heizkörper` "
        "radiators & flow-temperature gauges (`> 55°C`), `Warmwasserspeicher` tank vs. `Durchlauferhitzer`, "
        "`Einbringweg` tight doors/stairs (`hazardHint=\"low_cellar_or_narrow_access\"`), outdoor HP pad/airflow, "
        "R290 shaft/window/drain clearance (`hazardHint=\"r290_propane_safety_zone\"`), `TA Lärm` neighbor window "
        "proximity (`hazardHint=\"heat_pump_noise_setback\"`), condensate drain, and `Kernbohrung` wall spot.\n\n"
        "### Task 3: Inspect Photo Quality\n"
        "Evaluate strictly from the image:\n"
        "- `noReflections`: true iff free of distracting glare or reflections obscuring technical details.\n"
        "- `correctBrightness`: true iff properly exposed (not too dark/underexposed or blown out).\n"
        "- `noFingersOrObstructions`: true iff no fingers, hands, heavy shadows, or objects block the frame.\n"
        "- `issues`: list of concise issue labels when any quality check fails "
        "(e.g. `glare`, `underexposed`, `overexposed`, `fingers_in_frame`, `shadow_obstruction`, `blurry`).\n"
        "- `viewAngle`: short perspective tag (`wide_overview`, `closeup`, `angled_left`, `angled_right`, `front`).\n\n"
        f"### Active Checklist Image Slot Catalog\n{catalog_json}\n"
    )


def _match_quality_criterion(part: CheckboxPart) -> Optional[QualityCriterion]:
    """Map a CheckboxPart label to a deterministic photo-quality criterion."""
    lowered = part.text.lower()
    for criterion, keywords in _CRITERION_KEYWORDS.items():
        if any(keyword in lowered for keyword in keywords):
            return criterion
    return None


def _is_photo_quality_checkbox(item: CheckboxItem) -> bool:
    """Return True when a CheckboxItem represents a Photo quality check task."""
    lowered_title = f"{item.title} {item.description}".lower()
    if any(keyword in lowered_title for keyword in _QUALITY_ITEM_TITLE_KEYWORDS):
        return True
    matched_criteria = {criterion for part in item.parts if (criterion := _match_quality_criterion(part)) is not None}
    return len(matched_criteria) >= 2


def _build_photo_evidence_ref(photo: PhotoAsset, summary_override: Optional[str] = None) -> PhotoEvidenceRef:
    """Create a PhotoEvidenceRef pointing back to a specific site-visit PhotoAsset."""
    summary = summary_override or photo.caption or f"Photo ({photo.detectedCategory})"
    return PhotoEvidenceRef(
        photoId=photo.photoId,
        fileName=photo.fileName,
        url=photo.url,
        visualSummary=summary,
    )


def enforce_slot_limits(
    photos: list[PhotoAsset],
    slot_catalog: list[dict[str, Any]],
) -> tuple[list[PhotoAsset], dict[str, dict[str, list[str]]], list[dict[str, Any]]]:
    """Deterministically enforce ImagePart.maxAttachments by confidence ranking across all photos.

    Highest-confidence photos win each `(itemId, partId)` slot; ties break by original
    photo order and `photoId`. Excess assignments are pruned from `PhotoAsset.assignedSlots`
    while preserving all other photo metadata.
    """
    max_by_slot: dict[tuple[str, str], int] = {
        (str(entry["itemId"]), str(entry["partId"])): int(entry["maxAttachments"])
        for entry in slot_catalog
    }

    # Collect valid deduplicated candidates per slot.
    candidates_by_slot: dict[tuple[str, str], list[tuple[float, int, str]]] = defaultdict(list)
    for photo_idx, photo in enumerate(photos):
        best_per_slot: dict[tuple[str, str], float] = {}
        for slot in photo.assignedSlots:
            key = (slot.itemId, slot.partId)
            if key not in max_by_slot:
                continue
            clamped = max(0.0, min(1.0, float(slot.confidence)))
            if key not in best_per_slot or clamped > best_per_slot[key]:
                best_per_slot[key] = clamped
        for key, confidence in best_per_slot.items():
            candidates_by_slot[key].append((confidence, photo_idx, photo.photoId))

    winners_by_photo: dict[str, list[AssignedSlot]] = defaultdict(list)
    slot_assignments: dict[str, dict[str, list[str]]] = {}
    pruned_assignments: list[dict[str, Any]] = []

    for (item_id, part_id), candidates in candidates_by_slot.items():
        ranked = sorted(candidates, key=lambda entry: (-entry[0], entry[1], entry[2]))
        limit = max_by_slot[(item_id, part_id)]
        kept = ranked[:limit]
        dropped = ranked[limit:]

        if kept:
            slot_assignments.setdefault(item_id, {})[part_id] = [photo_id for _, _, photo_id in kept]
        for confidence, _, photo_id in kept:
            winners_by_photo[photo_id].append(
                AssignedSlot(itemId=item_id, partId=part_id, confidence=confidence)
            )
        for confidence, _, photo_id in dropped:
            pruned_assignments.append(
                {
                    "photoId": photo_id,
                    "itemId": item_id,
                    "partId": part_id,
                    "confidence": confidence,
                    "reason": "max_attachments_exceeded",
                    "maxAttachments": limit,
                }
            )

    updated_photos: list[PhotoAsset] = []
    for photo in photos:
        kept_slots = sorted(
            winners_by_photo.get(photo.photoId, []),
            key=lambda s: (-s.confidence, s.itemId, s.partId),
        )
        updated_photos.append(photo.model_copy(update={"assignedSlots": kept_slots}))

    return updated_photos, slot_assignments, pruned_assignments


def evaluate_photo_quality_checks(
    checklist: Checklist,
    photos: list[PhotoAsset],
    *,
    visible_item_ids: Optional[set[str]] = None,
    failed_photo_ids: Optional[set[str]] = None,
    view_angles_by_photo: Optional[dict[str, str]] = None,
) -> tuple[dict[str, QualityCheckEvaluation], list[FlagItem]]:
    """Deterministically aggregate per-photo QualityReports into Photo quality check results."""
    failed_set = failed_photo_ids or set()
    inspected_photos = [photo for photo in photos if photo.photoId not in failed_set]
    angles_map = view_angles_by_photo or {}

    reflection_failures = [photo for photo in inspected_photos if not photo.quality.noReflections]
    brightness_failures = [photo for photo in inspected_photos if not photo.quality.correctBrightness]
    obstruction_failures = [photo for photo in inspected_photos if not photo.quality.noFingersOrObstructions]

    distinct_angles = {
        angles_map.get(photo.photoId, "").strip().lower()
        for photo in inspected_photos
        if angles_map.get(photo.photoId, "").strip()
    }
    multiple_angles_passed = len(inspected_photos) >= 2 and (
        len(distinct_angles) >= 2 or len(distinct_angles) == 0
    )

    criterion_pass: dict[QualityCriterion, bool] = {
        "noReflections": len(inspected_photos) > 0 and len(reflection_failures) == 0,
        "correctBrightness": len(inspected_photos) > 0 and len(brightness_failures) == 0,
        "noFingersOrObstructions": len(inspected_photos) > 0 and len(obstruction_failures) == 0,
        "multipleAngles": multiple_angles_passed,
    }

    offenders_by_criterion: dict[QualityCriterion, list[PhotoAsset]] = {
        "noReflections": reflection_failures,
        "correctBrightness": brightness_failures,
        "noFingersOrObstructions": obstruction_failures,
        "multipleAngles": inspected_photos if not multiple_angles_passed else [],
    }

    warning_label_by_criterion: dict[QualityCriterion, str] = {
        "noReflections": "Distracting glare or reflections detected",
        "correctBrightness": "Incorrect photo brightness or exposure detected",
        "noFingersOrObstructions": "Fingers, shadows, or foreground obstructions detected",
        "multipleAngles": "Key areas not yet photographed from multiple angles",
    }

    quality_items: list[CheckboxItem] = []
    for block in checklist.blocks:
        for segment in block.segments:
            for item in segment.items:
                if visible_item_ids is not None and item.id not in visible_item_ids:
                    continue
                if isinstance(item, CheckboxItem) and _is_photo_quality_checkbox(item):
                    quality_items.append(item)

    evaluations: dict[str, QualityCheckEvaluation] = {}
    for item in quality_items:
        checked_ids: list[str] = []
        unchecked_ids: list[str] = []
        warnings: list[str] = []
        evidence_by_id: dict[str, PhotoEvidenceRef] = {}

        for part in item.parts:
            criterion = _match_quality_criterion(part)
            if criterion is None:
                unchecked_ids.append(part.id)
                continue

            if criterion_pass[criterion]:
                checked_ids.append(part.id)
            else:
                unchecked_ids.append(part.id)
                offenders = offenders_by_criterion[criterion]
                if offenders:
                    offender_ids = ", ".join(photo.photoId for photo in offenders)
                    warnings.append(f"{warning_label_by_criterion[criterion]} ({offender_ids}).")
                    for photo in offenders:
                        issue_text = ", ".join(photo.quality.issues) if photo.quality.issues else criterion
                        evidence_by_id[photo.photoId] = _build_photo_evidence_ref(
                            photo,
                            summary_override=f"Quality issue ({issue_text}): {photo.caption or photo.detectedCategory}",
                        )
                else:
                    warnings.append(f"{warning_label_by_criterion[criterion]}.")

        if not evidence_by_id and inspected_photos:
            for photo in inspected_photos[:5]:
                evidence_by_id[photo.photoId] = _build_photo_evidence_ref(photo)

        required_parts_passed = all(
            part.id in checked_ids for part in item.parts if part.required
        )
        status: Literal["filled", "missing"] = (
            "filled" if inspected_photos and required_parts_passed and not unchecked_ids else "missing"
        )
        display_value = (
            f"{len(checked_ids)}/{len(item.parts)} quality checks passed"
            if inspected_photos
            else "No inspected photos available"
        )

        evaluations[item.id] = QualityCheckEvaluation(
            itemId=item.id,
            itemTitle=item.title,
            checkedPartIds=checked_ids,
            uncheckedPartIds=unchecked_ids,
            status=status,
            displayValue=display_value,
            warnings=warnings,
            evidence=list(evidence_by_id.values()),
        )

    related_item_ids = [item.id for item in quality_items]
    quality_flags: list[FlagItem] = []

    flag_specs: list[tuple[QualityCriterion, str, str, list[PhotoAsset]]] = [
        (
            "noReflections",
            "quality_glare_reflections",
            "Photo quality warning: reflections or glare detected",
            reflection_failures,
        ),
        (
            "correctBrightness",
            "quality_brightness_exposure",
            "Photo quality warning: poor brightness or exposure",
            brightness_failures,
        ),
        (
            "noFingersOrObstructions",
            "quality_fingers_obstructions",
            "Photo quality warning: fingers or obstructions in frame",
            obstruction_failures,
        ),
    ]

    for criterion, flag_id, title, offenders in flag_specs:
        if not offenders:
            continue
        evidence = [
            _build_photo_evidence_ref(
                photo,
                summary_override=(
                    f"Quality issue ({', '.join(photo.quality.issues) or criterion}): "
                    f"{photo.caption or photo.detectedCategory}"
                ),
            )
            for photo in offenders
        ]
        photo_labels = ", ".join(photo.photoId for photo in offenders)
        quality_flags.append(
            FlagItem(
                flagId=flag_id,
                level="medium",
                category="quality",
                domainPillar=offenders[0].domainPillar,
                title=title,
                description=(
                    f"{warning_label_by_criterion[criterion]} in {len(offenders)} photo(s) ({photo_labels}). "
                    "Retake the affected photo(s) before final submission."
                ),
                relatedItemIds=list(related_item_ids),
                evidence=evidence,
                resolved=False,
            )
        )

    return evaluations, quality_flags


def _load_photo_bytes(
    photo: PhotoAsset,
    photo_bytes_by_id: Optional[dict[str, tuple[bytes, str]]],
) -> tuple[bytes, str]:
    """Resolve raw image bytes and MIME type from in-memory map or photo.storagePath."""
    if photo_bytes_by_id is not None and photo.photoId in photo_bytes_by_id:
        raw_bytes, provided_mime = photo_bytes_by_id[photo.photoId]
        if not raw_bytes:
            raise ValueError(f"Empty image bytes for photo '{photo.photoId}'.")
        mime_type = provided_mime or _detect_mime_type(raw_bytes)
        return raw_bytes, mime_type

    if not photo.storagePath:
        raise FileNotFoundError(f"Photo '{photo.photoId}' has no in-memory bytes or storagePath.")

    raw_bytes = secure_file_io.read_bytes(Path(photo.storagePath))
    if not raw_bytes:
        raise ValueError(f"Stored image file is empty for photo '{photo.photoId}'.")
    return raw_bytes, _detect_mime_type(raw_bytes)


def _extract_facts_dict(observations: list[VisualObservation]) -> dict[str, FactScalar]:
    """Convert structured VLM observations into PhotoAsset.extractedFacts dictionary."""
    facts: dict[str, FactScalar] = {}
    hazard_hints: list[str] = []
    for obs in observations:
        key = obs.key.strip()
        if not key:
            continue
        facts[key] = _parse_fact_value(obs.value)
        if obs.hazardHint and obs.hazardHint.strip():
            hint = obs.hazardHint.strip()
            if hint not in hazard_hints:
                hazard_hints.append(hint)
    if hazard_hints:
        facts["hazard_hints"] = ",".join(hazard_hints)
    return facts


async def run_vision_stage(
    checklist: Checklist,
    photos: list[PhotoAsset],
    *,
    router: Optional[VisionRouterProtocol] = None,
    photo_bytes_by_id: Optional[dict[str, tuple[bytes, str]]] = None,
    visible_item_ids: Optional[set[str]] = None,
    max_concurrency: int = DEFAULT_VISION_CONCURRENCY,
) -> VisionStageResult:
    """Execute Stage A: bounded-concurrency pixel-only vision inspection and quality aggregation."""
    started = time.perf_counter()
    active_router = router or model_router
    effective_concurrency = max(1, int(max_concurrency))
    slot_catalog = build_image_slot_catalog(checklist, visible_item_ids=visible_item_ids)
    semaphore = asyncio.Semaphore(effective_concurrency)

    failed_photo_ids: list[str] = []
    view_angles_by_photo: dict[str, str] = {}
    per_photo_traces: list[StageTrace] = []

    async def _inspect_single(index: int, photo: PhotoAsset) -> PhotoAsset:
        async with semaphore:
            try:
                image_bytes, mime_type = _load_photo_bytes(photo, photo_bytes_by_id)
                prompt = build_vision_inspection_prompt(
                    photo_index=index,
                    slot_catalog=slot_catalog,
                )
                vision_output, trace = await active_router.generate_structured_vision(
                    stage="vision_quality",
                    image_bytes=image_bytes,
                    mime_type=mime_type,
                    prompt=prompt,
                    response_model=PhotoVisionResponse,
                )
                per_photo_traces.append(trace)

                quality_report = QualityReport(
                    noReflections=vision_output.quality.noReflections,
                    correctBrightness=vision_output.quality.correctBrightness,
                    noFingersOrObstructions=vision_output.quality.noFingersOrObstructions,
                    issues=list(vision_output.quality.issues),
                )
                if vision_output.quality.viewAngle.strip():
                    view_angles_by_photo[photo.photoId] = vision_output.quality.viewAngle.strip()

                raw_slots = [
                    AssignedSlot(
                        itemId=candidate.itemId,
                        partId=candidate.partId,
                        confidence=candidate.confidence,
                    )
                    for candidate in vision_output.assignedSlots
                ]
                extracted_facts = _extract_facts_dict(vision_output.observations)

                return photo.model_copy(
                    update={
                        "caption": vision_output.caption.strip(),
                        "domainPillar": vision_output.domainPillar,
                        "detectedCategory": vision_output.detectedCategory.strip() or "unclassified",
                        "extractedFacts": extracted_facts,
                        "quality": quality_report,
                        "assignedSlots": raw_slots,
                    }
                )
            except Exception as exc:
                failed_photo_ids.append(photo.photoId)
                error_summary = f"{exc.__class__.__name__}: {str(exc)[:160]}"
                log_handler.warning(
                    f"Vision inspection failed for photo '{photo.photoId}': {error_summary}"
                )
                failed_quality = QualityReport(
                    noReflections=False,
                    correctBrightness=False,
                    noFingersOrObstructions=False,
                    issues=["inspection_failed"],
                )
                return photo.model_copy(
                    update={
                        "detectedCategory": "inspection_failed",
                        "assignedSlots": [],
                        "extractedFacts": {"inspectionError": error_summary},
                        "quality": failed_quality,
                    }
                )

    inspected_photos: list[PhotoAsset] = list(
        await asyncio.gather(
            *(_inspect_single(idx + 1, photo) for idx, photo in enumerate(photos))
        )
    )

    enforced_photos, slot_assignments, pruned_assignments = enforce_slot_limits(
        inspected_photos,
        slot_catalog,
    )

    quality_checks, quality_flags = evaluate_photo_quality_checks(
        checklist,
        enforced_photos,
        visible_item_ids=visible_item_ids,
        failed_photo_ids=set(failed_photo_ids),
        view_angles_by_photo=view_angles_by_photo,
    )

    duration_ms = max(0, int(round((time.perf_counter() - started) * 1000)))
    providers_used = sorted({trace.provider for trace in per_photo_traces})
    models_used = sorted({trace.model for trace in per_photo_traces})
    fallback_used = any(trace.fallbackUsed for trace in per_photo_traces)

    stage_provider: StageProvider
    stage_model: str
    if not per_photo_traces:
        stage_provider = "deterministic"
        stage_model = "none" if not photos else "unavailable"
    elif len(providers_used) == 1:
        stage_provider = per_photo_traces[0].provider
        stage_model = models_used[0]
    else:
        stage_provider = "gemini" if "gemini" in providers_used else per_photo_traces[0].provider
        stage_model = ", ".join(models_used)

    total_assigned_slots = sum(len(photo.assignedSlots) for photo in enforced_photos)

    stage_trace = StageTrace(
        stage="vision_quality",
        provider=stage_provider,
        model=stage_model,
        durationMs=duration_ms,
        fallbackUsed=fallback_used,
        summary={
            "totalPhotos": len(photos),
            "inspectedPhotos": len(photos) - len(failed_photo_ids),
            "failedPhotos": len(failed_photo_ids),
            "failedPhotoIds": failed_photo_ids,
            "maxConcurrency": effective_concurrency,
            "slotCatalogCount": len(slot_catalog),
            "totalAssignedSlots": total_assigned_slots,
            "prunedSlotCount": len(pruned_assignments),
            "qualityCheckItemsEvaluated": len(quality_checks),
            "qualityWarningCount": len(quality_flags),
            "providersUsed": providers_used,
        },
    )

    return VisionStageResult(
        photos=enforced_photos,
        slotAssignments=slot_assignments,
        prunedAssignments=pruned_assignments,
        qualityChecks=quality_checks,
        qualityFlags=quality_flags,
        failedPhotoIds=failed_photo_ids,
        stageTrace=stage_trace,
    )
