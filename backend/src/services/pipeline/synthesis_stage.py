"""Stage C: Cross-Modal Synthesis, Anti-Hallucination Guardrails, and Domain Hazard Engine.

Reconciles Stage A visual findings (``vision_stage.py``) and Stage B chronological
conversational claims (``transcript_stage.py``) against every visible fillable
checklist item across all 6 Reonic industry pillars. Enforces strict anti-hallucination
guardrails, protects ``Signature`` items as ``needs_human``, preserves consultant
``userOverridden`` values, and emits prioritized ``FlagItem`` entries for hazards,
conflicts, regulatory rules, and missing mandatory photos.
"""

from __future__ import annotations

import asyncio
import json
import os
import re
import time
from typing import Any, Literal, Optional, Protocol, TypeVar, Union

from pydantic import BaseModel, ConfigDict, Field

from src.models.checklist_models import (
    CheckboxItem,
    Checklist,
    FreetextItem,
    ImageItem,
    RadioItem,
    SignatureItem,
)
from src.models.visit_models import (
    ConflictOption,
    DomainPillar,
    EvidenceRef,
    FlagItem,
    ItemResult,
    PhotoAsset,
    PhotoEvidenceRef,
    StageName,
    StageProvider,
    StageTrace,
    VisitContractModel,
)
from src.services.checklist_engine import (
    SIGNATURE_DEFAULT_NOTE,
    build_fillable_item_catalog,
    initialize_item_results,
)
from src.services.integrations.model_router import model_router
from src.services.pipeline.transcript_stage import ExtractedClaim, TranscriptExtractionResult
from src.services.pipeline.vision_stage import QualityCheckEvaluation, VisionStageResult

TModel = TypeVar("TModel", bound=BaseModel)


class ReasoningRouterProtocol(Protocol):
    """Minimal structural interface satisfied by ModelRouter and offline test doubles."""

    async def generate_structured_reasoning(
        self,
        stage: StageName,
        prompt: str,
        response_model: type[TModel],
        system_instruction: Optional[str] = None,
    ) -> tuple[TModel, StageTrace]: ...


SYNTHESIS_SYSTEM_INSTRUCTION = """You are Repilot Stage C, an expert German residential solar PV, battery storage,
wallbox, and heat-pump site-visit cross-modal synthesizer and risk/hazard judge.

Reconcile Stage A visual photo observations and Stage B chronological transcript/voice/email claims
against every visible fillable checklist item across all 6 Reonic industry pillars:
1. customer_profile_consumption
2. roof_and_scaffolding
3. electrical_and_meter_cabinet
4. equipment_and_cable_routing
5. existing_heating_and_dhw
6. outdoor_hp_noise_condensate

STRICT RULES:
- ZERO HALLUCINATION: If there is NO explicit photo or transcript/note evidence for a checklist item,
  either omit it or output `status="missing"` with `value=None` (never guess or invent values).
- SIGNATURE PROTECTION: NEVER output or fill `Signature` items.
- EXACT PART IDS: For `Radio` items, `value` MUST be an exact `part.id` from that item's `parts` list.
  For `Checkbox` items, `value` MUST be a list of exact `part.id` strings from that item's `parts` list.
- CROSS-MODAL CONFLICTS: Whenever a photo directly contradicts a spoken homeowner/consultant claim
  (for example, homeowner claims modern heating + under-sink Durchlauferhitzer while the boiler-room
  photo shows an older oil/gas boiler + Warmwasserspeicher tank), set `status="conflict"`, cite BOTH
  `evidencePhotoIds` and `evidenceClaimIds`, and populate `conflictOptions` with one `source="photo"`
  option and one `source="transcript"` option.
- EVIDENCE GROUNDING: Every `filled` or `conflict` item MUST cite at least one valid `photoId` in
  `evidencePhotoIds` or `claimId` in `evidenceClaimIds`.
- PRIORITIZED FLAGS: Emit `flags` tagged with `domainPillar` for hazards, conflicts, regulatory
  requirements (TRGS 519 asbestos / Welleternit, VDE-AR-N 4100 legacy meter cabinet, § 14a EnWG,
  TA Lärm < 5 m acoustic setback, R290 < 1 m shaft/drain zone), roof/equipment/HP feasibility issues,
  and missing mandatory photos (e.g. Zählerschrank without HAK, boiler without Typenschild)."""


_FLAG_LEVEL_RANK: dict[str, int] = {"high": 0, "medium": 1, "low": 2}
_FLAG_CATEGORY_RANK: dict[str, int] = {
    "hazard": 0,
    "conflict": 1,
    "regulatory": 2,
    "missing": 3,
    "quality": 4,
}


class _RawConflictOption(BaseModel):
    """LLM-proposed candidate resolution option for a cross-modal contradiction."""

    model_config = ConfigDict(extra="ignore")

    label: str = Field(min_length=1)
    value: Any
    source: Literal["photo", "transcript"]
    summary: str = ""


class _RawSynthesizedItem(BaseModel):
    """LLM-proposed evaluation for one fillable checklist item prior to guardrail validation."""

    model_config = ConfigDict(extra="ignore")

    itemId: str = Field(min_length=1)
    status: Literal["filled", "missing", "conflict"] = "missing"
    confidence: Optional[float] = Field(default=None, ge=0.0, le=1.0)
    value: Union[str, list[str], None] = None
    displayValue: Optional[str] = None
    conflictOptions: list[_RawConflictOption] = Field(default_factory=list)
    evidencePhotoIds: list[str] = Field(default_factory=list)
    evidenceClaimIds: list[str] = Field(default_factory=list)
    note: Optional[str] = None


class _RawSynthesizedFlag(BaseModel):
    """LLM-proposed hazard, conflict, missing-info, or regulatory flag."""

    model_config = ConfigDict(extra="ignore")

    flagId: Optional[str] = None
    level: Literal["high", "medium", "low"] = "medium"
    category: Literal["hazard", "conflict", "missing", "quality", "regulatory"] = "hazard"
    domainPillar: Optional[DomainPillar] = None
    title: str = Field(min_length=1)
    description: str = Field(min_length=1)
    relatedItemIds: list[str] = Field(default_factory=list)
    evidencePhotoIds: list[str] = Field(default_factory=list)
    evidenceClaimIds: list[str] = Field(default_factory=list)


class _RawSynthesisResponse(BaseModel):
    """Structured reasoning payload returned by the LLM for Stage C."""

    model_config = ConfigDict(extra="ignore")

    items: list[_RawSynthesizedItem] = Field(default_factory=list)
    flags: list[_RawSynthesizedFlag] = Field(default_factory=list)


class SynthesisStageResult(VisitContractModel):
    """Complete output of Stage C (cross_modal_synthesis)."""

    items: dict[str, ItemResult] = Field(default_factory=dict)
    flags: list[FlagItem] = Field(default_factory=list)
    stageTrace: StageTrace


def _photo_evidence_ref(photo: PhotoAsset, summary_override: Optional[str] = None) -> PhotoEvidenceRef:
    """Build a PhotoEvidenceRef pointing to a specific site-visit photo."""
    summary = summary_override or photo.caption or f"Photo ({photo.detectedCategory})"
    return PhotoEvidenceRef(
        photoId=photo.photoId,
        fileName=photo.fileName,
        url=photo.url,
        visualSummary=summary,
    )


def _index_checklist_items(
    checklist: Checklist,
) -> dict[str, Union[RadioItem, CheckboxItem, FreetextItem, ImageItem, SignatureItem]]:
    """Return a map of itemId -> fillable or Signature checklist item model."""
    indexed: dict[str, Union[RadioItem, CheckboxItem, FreetextItem, ImageItem, SignatureItem]] = {}
    for block in checklist.blocks:
        for segment in block.segments:
            for item in segment.items:
                if isinstance(item, (RadioItem, CheckboxItem, FreetextItem, ImageItem, SignatureItem)):
                    indexed[item.id] = item
    return indexed


def _resolve_radio_part(
    raw_value: Any,
    item: RadioItem,
) -> Optional[tuple[str, str]]:
    """Validate and normalize a Radio value against the item's declared RadioParts."""
    if not isinstance(raw_value, str):
        return None
    stripped = raw_value.strip()
    if not stripped:
        return None
    for part in item.parts:
        if part.id == stripped:
            return part.id, part.text
    lowered = stripped.lower()
    for part in item.parts:
        if part.text.strip().lower() == lowered:
            return part.id, part.text
    return None


def _resolve_checkbox_parts(
    raw_value: Any,
    item: CheckboxItem,
) -> tuple[list[str], list[str]]:
    """Validate and normalize Checkbox values against the item's declared CheckboxParts."""
    if raw_value is None:
        return [], []
    candidates = raw_value if isinstance(raw_value, list) else [raw_value]
    part_ids: list[str] = []
    part_texts: list[str] = []
    for candidate in candidates:
        if not isinstance(candidate, str):
            continue
        stripped = candidate.strip()
        if not stripped:
            continue
        matched: Optional[tuple[str, str]] = None
        for part in item.parts:
            if part.id == stripped:
                matched = (part.id, part.text)
                break
        if matched is None:
            lowered = stripped.lower()
            for part in item.parts:
                if part.text.strip().lower() == lowered:
                    matched = (part.id, part.text)
                    break
        if matched is not None and matched[0] not in part_ids:
            part_ids.append(matched[0])
            part_texts.append(matched[1])
    return part_ids, part_texts


def _collect_evidence(
    photo_ids: list[str],
    claim_ids: list[str],
    photos_by_id: dict[str, PhotoAsset],
    claims_by_id: dict[str, ExtractedClaim],
) -> list[EvidenceRef]:
    """Resolve photo and claim IDs into deduplicated grounded EvidenceRef objects."""
    refs: list[EvidenceRef] = []
    seen_keys: set[tuple[str, str]] = set()

    for photo_id in photo_ids:
        photo = photos_by_id.get(photo_id)
        if photo is None:
            continue
        key = ("photo", photo.photoId)
        if key not in seen_keys:
            seen_keys.add(key)
            refs.append(_photo_evidence_ref(photo))

    for claim_id in claim_ids:
        claim = claims_by_id.get(claim_id)
        if claim is None:
            continue
        ev = claim.evidence
        if ev.type == "transcript":
            key = ("transcript", f"{ev.segmentIndex}:{ev.quote}")
        else:
            key = (ev.type, f"{ev.sourceId}:{ev.quote}")
        if key not in seen_keys:
            seen_keys.add(key)
            refs.append(ev)

    return refs


def _normalize_conflict_options(
    raw_options: list[_RawConflictOption],
    item: Union[RadioItem, CheckboxItem, FreetextItem],
) -> list[ConflictOption]:
    """Normalize LLM conflict options so Radio/Checkbox values use valid part IDs."""
    normalized: list[ConflictOption] = []
    for option in raw_options:
        val: Any = option.value
        if isinstance(item, RadioItem):
            matched = _resolve_radio_part(val, item)
            if matched is not None:
                val = matched[0]
        elif isinstance(item, CheckboxItem):
            ids, _ = _resolve_checkbox_parts(val, item)
            if ids:
                val = ids
        elif isinstance(item, FreetextItem) and val is not None:
            val = str(val).strip()

        normalized.append(
            ConflictOption(
                label=option.label.strip(),
                value=val,
                source=option.source,
                summary=option.summary.strip(),
            )
        )
    return normalized


def _apply_image_and_quality_results(
    checklist: Checklist,
    items: dict[str, ItemResult],
    vision_result: VisionStageResult,
    locked_item_ids: set[str],
    photos_by_id: dict[str, PhotoAsset],
) -> None:
    """Populate ImageItem slot assignments and Photo quality check CheckboxItems."""
    for block in checklist.blocks:
        for segment in block.segments:
            for item in segment.items:
                if item.id in locked_item_ids:
                    continue

                if isinstance(item, ImageItem):
                    raw_slots = vision_result.slotAssignments.get(item.id, {})
                    valid_part_ids = {part.id for part in item.parts}
                    cleaned_slots: dict[str, list[str]] = {}
                    assigned_photo_ids: list[str] = []
                    for part_id, photo_ids in raw_slots.items():
                        if part_id not in valid_part_ids:
                            continue
                        valid_photos = [pid for pid in photo_ids if pid in photos_by_id]
                        if valid_photos:
                            cleaned_slots[part_id] = valid_photos
                            for pid in valid_photos:
                                if pid not in assigned_photo_ids:
                                    assigned_photo_ids.append(pid)

                    if not assigned_photo_ids:
                        items[item.id] = items[item.id].model_copy(
                            update={
                                "status": "missing",
                                "value": None,
                                "displayValue": "",
                                "confidence": None,
                                "evidence": [],
                            }
                        )
                        continue

                    required_parts = [part.id for part in item.parts if part.required]
                    all_required_filled = all(
                        bool(cleaned_slots.get(part_id)) for part_id in required_parts
                    )
                    status: Literal["filled", "missing"] = "filled" if all_required_filled else "missing"

                    confidences = [
                        slot.confidence
                        for pid in assigned_photo_ids
                        for slot in photos_by_id[pid].assignedSlots
                        if slot.itemId == item.id
                    ]
                    avg_conf = round(sum(confidences) / len(confidences), 3) if confidences else 0.85
                    evidence = [_photo_evidence_ref(photos_by_id[pid]) for pid in assigned_photo_ids]

                    items[item.id] = items[item.id].model_copy(
                        update={
                            "status": status,
                            "value": cleaned_slots,
                            "displayValue": f"{len(assigned_photo_ids)} photo(s) assigned",
                            "confidence": avg_conf,
                            "evidence": evidence,
                        }
                    )

                elif isinstance(item, CheckboxItem) and item.id in vision_result.qualityChecks:
                    qc: QualityCheckEvaluation = vision_result.qualityChecks[item.id]
                    valid_checked, _ = _resolve_checkbox_parts(qc.checkedPartIds, item)
                    items[item.id] = items[item.id].model_copy(
                        update={
                            "status": qc.status,
                            "value": valid_checked,
                            "displayValue": qc.displayValue,
                            "confidence": 0.95 if qc.evidence else None,
                            "evidence": list(qc.evidence),
                            "note": " ".join(qc.warnings) if qc.warnings else None,
                        }
                    )


def _format_synthesis_prompt(
    fillable_catalog: list[dict[str, Any]],
    vision_result: VisionStageResult,
    transcript_result: TranscriptExtractionResult,
) -> str:
    """Build the structured Stage C reasoning prompt combining vision and transcript outputs."""
    photo_summaries = [
        {
            "photoId": photo.photoId,
            "detectedCategory": photo.detectedCategory,
            "domainPillar": photo.domainPillar,
            "caption": photo.caption,
            "extractedFacts": photo.extractedFacts,
            "qualityIssues": photo.quality.issues,
        }
        for photo in vision_result.photos
    ]

    claim_summaries = [
        {
            "claimId": claim.claimId,
            "claimKey": claim.claimKey,
            "domainPillar": claim.domainPillar,
            "label": claim.label,
            "value": claim.value,
            "unit": claim.unit,
            "certainty": claim.certainty,
            "confidence": claim.confidence,
            "candidateItemIds": claim.candidateItemIds,
            "riskSignals": claim.riskSignals,
            "quote": claim.evidence.quote,
        }
        for claim in transcript_result.activeClaims
    ]

    sections = [
        "### VISIBLE FILLABLE CHECKLIST ITEMS\n" + json.dumps(fillable_catalog, ensure_ascii=False),
        "### STAGE A VISUAL FINDINGS (PHOTOS)\n" + json.dumps(photo_summaries, ensure_ascii=False),
        "### STAGE B CHRONOLOGICAL CONVERSATIONAL CLAIMS\n" + json.dumps(claim_summaries, ensure_ascii=False),
        (
            "### INSTRUCTIONS\n"
            "Reconcile visual findings and conversational claims for every visible fillable item above. "
            "Set status='missing' and value=None (or [] for Checkbox) whenever evidence is absent. "
            "Set status='conflict' with conflictOptions whenever photo evidence contradicts spoken claims. "
            "Emit prioritized domain flags tagged with domainPillar."
        ),
    ]
    return "\n\n".join(sections)


def _photo_text_blob(photo: PhotoAsset) -> str:
    """Return a normalized lowercase searchable text blob for deterministic rule checks."""
    facts_text = " ".join(f"{k} {v}" for k, v in photo.extractedFacts.items() if v is not None)
    return f"{photo.detectedCategory} {photo.caption} {facts_text}".lower()


def _claim_text_blob(claim: ExtractedClaim) -> str:
    """Return a normalized lowercase searchable text blob for a claim."""
    signals = " ".join(claim.riskSignals)
    return f"{claim.claimKey} {claim.label} {claim.value} {claim.unit or ''} {signals} {claim.evidence.quote}".lower()


def _extract_numeric(value: Any) -> Optional[float]:
    """Parse a float from numeric or unit-suffixed string values (e.g. '3.60 m' -> 3.6)."""
    if isinstance(value, bool):
        return None
    if isinstance(value, (int, float)):
        return float(value)
    if isinstance(value, str):
        match = re.search(r"-?\d+(?:[.,]\d+)?", value)
        if match:
            try:
                return float(match.group(0).replace(",", "."))
            except ValueError:
                return None
    return None


def _run_deterministic_hazard_engine(
    vision_result: VisionStageResult,
    transcript_result: TranscriptExtractionResult,
) -> list[FlagItem]:
    """Deterministically detect domain hazards, regulatory triggers, and missing mandatory photos."""
    flags: list[FlagItem] = []

    photos = vision_result.photos
    claims = transcript_result.activeClaims

    def _matching_photo_refs(predicate: Any) -> tuple[list[PhotoAsset], list[EvidenceRef]]:
        matched = [p for p in photos if predicate(p)]
        return matched, [_photo_evidence_ref(p) for p in matched]

    def _matching_claim_refs(predicate: Any) -> tuple[list[ExtractedClaim], list[EvidenceRef], list[str]]:
        matched = [c for c in claims if predicate(c)]
        refs = [c.evidence for c in matched]
        item_ids: list[str] = []
        for c in matched:
            for item_id in c.candidateItemIds:
                if item_id not in item_ids:
                    item_ids.append(item_id)
        return matched, refs, item_ids

    # 1. Asbestos (Welleternit / pre-1993 fiber-cement / artificial slate) -> TRGS 519
    asbestos_keywords = (
        "asbestos_roof_suspected",
        "welleternit",
        "eternit",
        "asbestos",
        "asbest",
        "fiber-cement",
        "fibre-cement",
        "faserzement",
        "artificial slate",
        "kunstschiefer",
    )
    asb_photos, asb_photo_refs = _matching_photo_refs(
        lambda p: any(kw in _photo_text_blob(p) for kw in asbestos_keywords)
    )
    asb_claims, asb_claim_refs, asb_items = _matching_claim_refs(
        lambda c: any(kw in _claim_text_blob(c) for kw in asbestos_keywords)
    )
    if asb_photos or asb_claims:
        flags.append(
            FlagItem(
                flagId="hazard_asbestos_trgs519",
                level="high",
                category="hazard",
                domainPillar="roof_and_scaffolding",
                title="Suspected asbestos fibre-cement roof (Welleternit — TRGS 519)",
                description=(
                    "Corrugated fibre-cement (Welleternit) or old artificial slate roof suspected. "
                    "TRGS 519 prohibits drilling or PV mounting onto asbestos-containing roofs; "
                    "certified abatement and roof renewal are required prior to solar installation."
                ),
                relatedItemIds=asb_items,
                evidence=[*asb_photo_refs, *asb_claim_refs],
                resolved=False,
            )
        )

    # 2. Legacy Meter Cabinet (Zählerschrank — VDE-AR-N 4100)
    cabinet_keywords = (
        "legacy_meter_cabinet",
        "diazed",
        "neozed",
        "schraubsicherung",
        "screw-in fuse",
        "screw fuse",
        "wooden backing",
        "wooden cabinet",
        "bakelite",
    )

    def _is_legacy_cabinet_photo(photo: PhotoAsset) -> bool:
        blob = _photo_text_blob(photo)
        if any(kw in blob for kw in cabinet_keywords):
            return True
        facts = photo.extractedFacts
        if facts.get("has_sls") is False or facts.get("has_spd") is False or facts.get("has_apz") is False:
            return True
        free_slots = _extract_numeric(facts.get("free_meter_slots"))
        if free_slots is not None and free_slots <= 0:
            return True
        return False

    cab_photos, cab_photo_refs = _matching_photo_refs(_is_legacy_cabinet_photo)
    cab_claims, cab_claim_refs, cab_items = _matching_claim_refs(
        lambda c: any(kw in _claim_text_blob(c) for kw in (*cabinet_keywords, "vde-ar-n 4100", "cabinet replacement"))
    )
    if cab_photos or cab_claims:
        flags.append(
            FlagItem(
                flagId="reg_legacy_meter_cabinet_vde4100",
                level="high",
                category="regulatory",
                domainPillar="electrical_and_meter_cabinet",
                title="Legacy meter cabinet requires VDE-AR-N 4100 replacement",
                description=(
                    "Meter cabinet (Zählerschrank) shows legacy Diazed/Neozed screw fuses, wooden backing, "
                    "missing SLS-Schalter / Überspannungsschutz (SPD), or zero free Zählerfelder. "
                    "Mandatory VDE-AR-N 4100 cabinet replacement or compliant sub-cabinet is required."
                ),
                relatedItemIds=cab_items,
                evidence=[*cab_photo_refs, *cab_claim_refs],
                resolved=False,
            )
        )

    # 3. § 14a EnWG Controllable Load
    enwg_keywords = ("steerable_load_enwg_14a", "14a", "enwg", "controllable load", "wallbox", "heat_pump")
    enwg_claims, enwg_claim_refs, enwg_items = _matching_claim_refs(
        lambda c: any(kw in _claim_text_blob(c) for kw in ("steerable_load_enwg_14a", "14a", "enwg"))
        or (
            c.domainPillar == "electrical_and_meter_cabinet"
            and any(kw in _claim_text_blob(c) for kw in enwg_keywords)
            and (_extract_numeric(c.value) or 0.0) > 4.2
        )
    )
    if enwg_claims:
        flags.append(
            FlagItem(
                flagId="reg_enwg_14a_controllable_load",
                level="medium",
                category="regulatory",
                domainPillar="electrical_and_meter_cabinet",
                title="Controllable consumption device (§ 14a EnWG)",
                description=(
                    "Planned heat pump, EV wallbox, or grid-charging battery exceeding 4.2 kW requires "
                    "§ 14a EnWG grid-operator dimming readiness and Module 1 / Module 2 tariff setup."
                ),
                relatedItemIds=enwg_items,
                evidence=enwg_claim_refs,
                resolved=False,
            )
        )

    # 4. Missing Mandatory Photos: Zählerschrank without HAK; Boiler without Typenschild
    has_meter_cabinet_photo = any(
        any(kw in _photo_text_blob(p) for kw in ("zählerschrank", "zaehlerschrank", "meter_cabinet", "meter cabinet"))
        for p in photos
    )
    has_hak_photo = any(
        any(kw in _photo_text_blob(p) for kw in ("hausanschlusskasten", "hak", "house connection box"))
        for p in photos
    )
    if has_meter_cabinet_photo and not has_hak_photo:
        cabinet_refs = [
            _photo_evidence_ref(p)
            for p in photos
            if any(
                kw in _photo_text_blob(p)
                for kw in ("zählerschrank", "zaehlerschrank", "meter_cabinet", "meter cabinet")
            )
        ]
        flags.append(
            FlagItem(
                flagId="missing_photo_hak",
                level="medium",
                category="missing",
                domainPillar="electrical_and_meter_cabinet",
                title="Missing mandatory photo: Hausanschlusskasten (HAK)",
                description=(
                    "A Zählerschrank (meter cabinet) photo was captured, but the Hausanschlusskasten (HAK) "
                    "photo is missing. Capture the HAK seal and amperage rating (35A vs. 63A) before leaving site."
                ),
                relatedItemIds=[],
                evidence=cabinet_refs,
                resolved=False,
            )
        )

    has_boiler_photo = any(
        any(kw in _photo_text_blob(p) for kw in ("boiler", "heizkessel", "heating_system", "oil_boiler", "gas_boiler"))
        for p in photos
    )
    has_typenschild_photo = any(
        any(kw in _photo_text_blob(p) for kw in ("typenschild", "nameplate", "rating plate", "data plate"))
        for p in photos
    )
    if has_boiler_photo and not has_typenschild_photo:
        boiler_refs = [
            _photo_evidence_ref(p)
            for p in photos
            if any(
                kw in _photo_text_blob(p)
                for kw in ("boiler", "heizkessel", "heating_system", "oil_boiler", "gas_boiler")
            )
        ]
        flags.append(
            FlagItem(
                flagId="missing_photo_typenschild",
                level="medium",
                category="missing",
                domainPillar="existing_heating_and_dhw",
                title="Missing mandatory photo: Boiler Typenschild (nameplate)",
                description=(
                    "An existing heating boiler was photographed without a legible Typenschild (nameplate) close-up. "
                    "Capture the boiler nameplate showing manufacturer, model, kW output, and build year."
                ),
                relatedItemIds=[],
                evidence=boiler_refs,
                resolved=False,
            )
        )

    # 5. Cracked / Damaged Roof Tiles -> ROOF_INTEGRITY
    tile_keywords = ("damaged_roof_tiles", "cracked tile", "broken tile", "slipped tile", "spalling", "cracked_tiles")
    tile_photos, tile_photo_refs = _matching_photo_refs(
        lambda p: any(kw in _photo_text_blob(p) for kw in tile_keywords)
    )
    tile_claims, tile_claim_refs, tile_items = _matching_claim_refs(
        lambda c: any(kw in _claim_text_blob(c) for kw in tile_keywords)
    )
    if tile_photos or tile_claims:
        flags.append(
            FlagItem(
                flagId="hazard_damaged_roof_tiles",
                level="medium",
                category="hazard",
                domainPillar="roof_and_scaffolding",
                title="Cracked or displaced roof tiles detected",
                description=(
                    "Damaged or cracked roof tiles were detected. Confirm spare tiles on site and replace "
                    "broken tiles prior to installing PV roof hooks to maintain weather tightness."
                ),
                relatedItemIds=tile_items,
                evidence=[*tile_photo_refs, *tile_claim_refs],
                resolved=False,
            )
        )

    # 6. Aufsparrendämmung (above-rafter insulation) -> long-screw engineering note
    aufsparren_keywords = ("aufsparrendämmung", "aufsparrendaemmung", "above_rafter_insulation", "above-rafter")
    auf_photos, auf_photo_refs = _matching_photo_refs(
        lambda p: any(kw in _photo_text_blob(p) for kw in aufsparren_keywords)
    )
    auf_claims, auf_claim_refs, auf_items = _matching_claim_refs(
        lambda c: any(kw in _claim_text_blob(c) for kw in aufsparren_keywords)
    )
    if auf_photos or auf_claims:
        flags.append(
            FlagItem(
                flagId="hazard_aufsparrendaemmung_screws",
                level="medium",
                category="hazard",
                domainPillar="roof_and_scaffolding",
                title="Aufsparrendämmung detected: long-screw roof hook engineering required",
                description=(
                    "Above-rafter insulation (Aufsparrendämmung) is present. Verify insulation thickness "
                    "and specify certified long-screw roof hooks with compression sleeves."
                ),
                relatedItemIds=auf_items,
                evidence=[*auf_photo_refs, *auf_claim_refs],
                resolved=False,
            )
        )

    # 7. Damp / Unheated Battery or Inverter Placement
    damp_keywords = ("damp_battery", "damp cellar", "unheated garage", "frost risk", "moisture", "feucht")
    damp_photos, damp_photo_refs = _matching_photo_refs(
        lambda p: p.domainPillar == "equipment_and_cable_routing"
        and any(kw in _photo_text_blob(p) for kw in (*damp_keywords, "damp", "unheated", "frost"))
    )
    damp_claims, damp_claim_refs, damp_items = _matching_claim_refs(
        lambda c: c.domainPillar == "equipment_and_cable_routing"
        and any(kw in _claim_text_blob(c) for kw in (*damp_keywords, "damp", "unheated", "frost"))
    )
    if damp_photos or damp_claims:
        flags.append(
            FlagItem(
                flagId="hazard_damp_unheated_battery",
                level="medium",
                category="hazard",
                domainPillar="equipment_and_cable_routing",
                title="Damp or unheated inverter/battery placement risk",
                description=(
                    "Planned battery storage or inverter room may experience dampness or low temperatures. "
                    "Verify manufacturer IP rating and operating temperature range (typically >= 5-10°C)."
                ),
                relatedItemIds=damp_items,
                evidence=[*damp_photo_refs, *damp_claim_refs],
                resolved=False,
            )
        )

    # 8. Vorlauftemperatur > 55°C Radiator Check
    def _is_high_flow_temp_claim(claim: ExtractedClaim) -> bool:
        blob = _claim_text_blob(claim)
        if any(kw in blob for kw in ("vorlauftemperatur", "flow_temp", "flow temperature")):
            num = _extract_numeric(claim.value)
            if num is not None and num > 55.0:
                return True
        return "high_flow_temperature" in blob

    flow_photos, flow_photo_refs = _matching_photo_refs(
        lambda p: (_extract_numeric(p.extractedFacts.get("flow_temperature_c")) or 0.0) > 55.0
        or "high_flow_temperature" in _photo_text_blob(p)
    )
    flow_claims, flow_claim_refs, flow_items = _matching_claim_refs(_is_high_flow_temp_claim)
    if flow_photos or flow_claims:
        flags.append(
            FlagItem(
                flagId="hazard_high_flow_temperature",
                level="medium",
                category="hazard",
                domainPillar="existing_heating_and_dhw",
                title="High radiator flow temperature (Vorlauftemperatur > 55°C)",
                description=(
                    "Existing radiators operate above 55°C flow temperature. Evaluate hydraulic balancing, "
                    "larger Type 22/33 radiators, or a high-temperature R290 heat pump."
                ),
                relatedItemIds=flow_items,
                evidence=[*flow_photo_refs, *flow_claim_refs],
                resolved=False,
            )
        )

    # 9. Oil Tank Disposal
    oil_keywords = ("oil_tank", "oil tank", "öltank", "oeltank", "heizoel", "heating oil")
    oil_photos, oil_photo_refs = _matching_photo_refs(
        lambda p: any(kw in _photo_text_blob(p) for kw in oil_keywords)
    )
    oil_claims, oil_claim_refs, oil_items = _matching_claim_refs(
        lambda c: any(kw in _claim_text_blob(c) for kw in oil_keywords)
    )
    if oil_photos or oil_claims:
        flags.append(
            FlagItem(
                flagId="hazard_oil_tank_disposal",
                level="medium",
                category="hazard",
                domainPillar="existing_heating_and_dhw",
                title="Existing oil tank requires certified decommissioning and disposal",
                description=(
                    "An existing heating oil tank was identified. Include certified tank cleaning, "
                    "dismantling, and disposal in the heat-pump offer scope."
                ),
                relatedItemIds=oil_items,
                evidence=[*oil_photo_refs, *oil_claim_refs],
                resolved=False,
            )
        )

    # 10. Low Cellar Ceiling (< 2.10 m) or Tight Einbringweg (< 0.75 m doorway) -> INSTALLATION_CLEARANCE
    def _is_clearance_issue_photo(photo: PhotoAsset) -> bool:
        blob = _photo_text_blob(photo)
        if "low_cellar_or_narrow_access" in blob:
            return True
        height = _extract_numeric(photo.extractedFacts.get("cellar_height_m"))
        if height is not None and height < 2.10:
            return True
        door_cm = _extract_numeric(photo.extractedFacts.get("doorway_width_cm"))
        if door_cm is not None and door_cm < 75.0:
            return True
        return False

    def _is_clearance_issue_claim(claim: ExtractedClaim) -> bool:
        blob = _claim_text_blob(claim)
        if "low_cellar_or_narrow_access" in blob:
            return True
        num = _extract_numeric(claim.value)
        if any(kw in claim.claimKey for kw in ("ceiling_height", "cellar_height")) and num is not None:
            height_m = num / 100.0 if num > 10.0 else num
            if height_m < 2.10:
                return True
        if any(kw in claim.claimKey for kw in ("doorway_width", "door_width")) and num is not None:
            width_cm = num * 100.0 if num < 5.0 else num
            if width_cm < 75.0:
                return True
        return False

    clr_photos, clr_photo_refs = _matching_photo_refs(_is_clearance_issue_photo)
    clr_claims, clr_claim_refs, clr_items = _matching_claim_refs(_is_clearance_issue_claim)
    if clr_photos or clr_claims:
        flags.append(
            FlagItem(
                flagId="hazard_low_cellar_narrow_einbringweg",
                level="medium",
                category="hazard",
                domainPillar="existing_heating_and_dhw",
                title="Tight cellar ceiling height (< 2.10 m) or narrow Einbringweg",
                description=(
                    "Cellar ceiling height is below 2.10 m or the Einbringweg transport doorway is below 75 cm. "
                    "Verify buffer/DHW cylinder tilt-up diagonal height (Kippmass) under VDI 4645."
                ),
                relatedItemIds=clr_items,
                evidence=[*clr_photo_refs, *clr_claim_refs],
                resolved=False,
            )
        )

    # 11. R290 Propane < 1.0 m Shaft / Window / Drain Proximity -> R290_SAFETY
    def _is_r290_photo(photo: PhotoAsset) -> bool:
        blob = _photo_text_blob(photo)
        if "r290_propane_safety_zone" in blob:
            return True
        dist = _extract_numeric(photo.extractedFacts.get("r290_shaft_distance_m"))
        return dist is not None and dist < 1.0

    def _is_r290_claim(claim: ExtractedClaim) -> bool:
        blob = _claim_text_blob(claim)
        if "r290_propane_safety_zone" in blob:
            return True
        if any(kw in claim.claimKey for kw in ("r290", "shaft_distance", "propane")):
            num = _extract_numeric(claim.value)
            if num is not None and num < 1.0:
                return True
        return False

    r290_photos, r290_photo_refs = _matching_photo_refs(_is_r290_photo)
    r290_claims, r290_claim_refs, r290_items = _matching_claim_refs(_is_r290_claim)
    if r290_photos or r290_claims:
        flags.append(
            FlagItem(
                flagId="hazard_r290_safety_zone",
                level="high",
                category="hazard",
                domainPillar="outdoor_hp_noise_condensate",
                title="R290 propane protective zone violation (< 1.0 m to shaft/drain)",
                description=(
                    "Planned outdoor R290 propane heat pump is within 1.0 m of a cellar window, light well, "
                    "or drain opening. Relocate unit to maintain DIN EN 378 protective clearance."
                ),
                relatedItemIds=r290_items,
                evidence=[*r290_photo_refs, *r290_claim_refs],
                resolved=False,
            )
        )

    # 12. TA Lärm < 5.0 m Neighbor Window Acoustic Setback -> TA_LAERM
    def _is_noise_photo(photo: PhotoAsset) -> bool:
        blob = _photo_text_blob(photo)
        if "heat_pump_noise_setback" in blob:
            return True
        dist = _extract_numeric(photo.extractedFacts.get("neighbor_window_distance_m"))
        return dist is not None and dist < 5.0

    def _is_noise_claim(claim: ExtractedClaim) -> bool:
        blob = _claim_text_blob(claim)
        if "heat_pump_noise_setback" in blob or "ta lärm" in blob or "ta laerm" in blob:
            return True
        noise_keys = ("neighbor_window", "neighbour_window", "noise_setback", "boundary_dist")
        if any(kw in claim.claimKey for kw in noise_keys):
            num = _extract_numeric(claim.value)
            if num is not None and num < 5.0:
                return True
        return False

    noise_photos, noise_photo_refs = _matching_photo_refs(_is_noise_photo)
    noise_claims, noise_claim_refs, noise_items = _matching_claim_refs(_is_noise_claim)
    if noise_photos or noise_claims:
        flags.append(
            FlagItem(
                flagId="reg_ta_laerm_noise_setback",
                level="high",
                category="regulatory",
                domainPillar="outdoor_hp_noise_condensate",
                title="Heat pump acoustic setback risk (< 5.0 m to neighbor window — TA Lärm)",
                description=(
                    "Planned outdoor heat pump placement is less than 5.0 m from a neighbor window or boundary. "
                    "Verify TA Lärm night-time sound pressure limit (< 35 dB(A) in residential areas) or reposition."
                ),
                relatedItemIds=noise_items,
                evidence=[*noise_photo_refs, *noise_claim_refs],
                resolved=False,
            )
        )

    return flags


def _merge_and_prioritize_flags(flag_groups: list[list[FlagItem]]) -> list[FlagItem]:
    """Deduplicate and sort flags by severity (high -> medium -> low) and category priority."""
    merged: list[FlagItem] = []
    seen_ids: set[str] = set()
    seen_signatures: set[tuple[str, Optional[str], str]] = set()

    for group in flag_groups:
        for flag in group:
            normalized_title = re.sub(r"[^a-z0-9]+", " ", flag.title.lower()).strip()
            sig = (flag.category, flag.domainPillar, normalized_title)
            if flag.flagId in seen_ids or sig in seen_signatures:
                continue
            seen_ids.add(flag.flagId)
            seen_signatures.add(sig)
            merged.append(flag)

    merged.sort(
        key=lambda f: (
            _FLAG_LEVEL_RANK.get(f.level, 99),
            _FLAG_CATEGORY_RANK.get(f.category, 99),
            f.flagId,
        )
    )
    return merged


def _stage_c_parallel_blocks_enabled() -> bool:
    """Return True when Stage C should partition fillable items by top-level block and run concurrently."""
    raw = os.getenv("STAGE_C_PARALLEL_BLOCKS")
    if raw is None or not raw.strip():
        return True
    return raw.strip().lower() in ("1", "true", "yes", "on")


def _partition_catalog_by_block(
    checklist: Checklist,
    fillable_catalog: list[dict[str, Any]],
) -> list[tuple[int, str, list[dict[str, Any]]]]:
    """Partition fillable catalog items by top-level checklist block index in deterministic order."""
    item_block_meta: dict[str, tuple[int, str]] = {}
    for block_idx, block in enumerate(checklist.blocks):
        for segment in block.segments:
            for item in segment.items:
                item_block_meta[item.id] = (block_idx, block.name)

    grouped: dict[int, tuple[str, list[dict[str, Any]]]] = {}
    for entry in fillable_catalog:
        block_idx, block_name = item_block_meta.get(
            entry["itemId"],
            (-1, str(entry.get("blockName") or "default")),
        )
        if block_idx not in grouped:
            grouped[block_idx] = (block_name, [])
        grouped[block_idx][1].append(entry)

    return [
        (block_idx, grouped[block_idx][0], grouped[block_idx][1])
        for block_idx in sorted(grouped.keys())
        if grouped[block_idx][1]
    ]


async def run_synthesis_stage(
    checklist: Checklist,
    vision_result: VisionStageResult,
    transcript_result: TranscriptExtractionResult,
    *,
    existing_items: Optional[dict[str, ItemResult]] = None,
    visible_item_ids: Optional[set[str]] = None,
    router: Optional[ReasoningRouterProtocol] = None,
    parallel_blocks: Optional[bool] = None,
) -> SynthesisStageResult:
    """Execute Stage C: cross-modal synthesis, anti-hallucination guardrails, and hazard flagging."""
    started = time.perf_counter()
    items = initialize_item_results(checklist)
    item_defs = _index_checklist_items(checklist)

    # Preserve consultant manual overrides from prior runs (never for Signature items).
    locked_item_ids: set[str] = set()
    if existing_items:
        for item_id, prev_result in existing_items.items():
            item_def = item_defs.get(item_id)
            if item_def is None or isinstance(item_def, SignatureItem):
                continue
            if prev_result.userOverridden:
                items[item_id] = prev_result.model_copy(deep=True)
                locked_item_ids.add(item_id)

    photos_by_id = {photo.photoId: photo for photo in vision_result.photos}
    claims_by_id = {claim.claimId: claim for claim in transcript_result.activeClaims}

    # Apply Image slots and Photo quality check checkboxes deterministically from Stage A.
    _apply_image_and_quality_results(
        checklist=checklist,
        items=items,
        vision_result=vision_result,
        locked_item_ids=locked_item_ids,
        photos_by_id=photos_by_id,
    )

    quality_item_ids = set(vision_result.qualityChecks.keys())
    fillable_catalog = [
        entry
        for entry in build_fillable_item_catalog(checklist, visible_item_ids=visible_item_ids)
        if entry["itemId"] not in locked_item_ids and entry["itemId"] not in quality_item_ids
    ]

    llm_flags: list[FlagItem] = []
    conflict_flags: list[FlagItem] = []
    stage_provider: StageProvider = "deterministic"
    stage_model = "none"
    fallback_used = False
    llm_trace_summary: dict[str, Any] = {}

    has_modal_evidence = bool(vision_result.photos or transcript_result.activeClaims)

    if fillable_catalog and has_modal_evidence:
        active_router = router or model_router
        use_parallel = _stage_c_parallel_blocks_enabled() if parallel_blocks is None else parallel_blocks
        block_partitions = _partition_catalog_by_block(checklist, fillable_catalog) if use_parallel else []

        raw_items_to_process: list[_RawSynthesizedItem] = []
        raw_flags_to_process: list[_RawSynthesizedFlag] = []

        if use_parallel and len(block_partitions) > 1:
            async def _synthesize_block(
                block_catalog: list[dict[str, Any]],
            ) -> tuple[_RawSynthesisResponse, StageTrace, set[str]]:
                block_prompt = _format_synthesis_prompt(block_catalog, vision_result, transcript_result)
                block_resp, block_trace = await active_router.generate_structured_reasoning(
                    stage="cross_modal_synthesis",
                    prompt=block_prompt,
                    response_model=_RawSynthesisResponse,
                    system_instruction=SYNTHESIS_SYSTEM_INSTRUCTION,
                )
                return block_resp, block_trace, {entry["itemId"] for entry in block_catalog}

            block_results = await asyncio.gather(
                *(_synthesize_block(block_catalog) for _, _, block_catalog in block_partitions)
            )
            block_traces: list[StageTrace] = []
            seen_item_ids: set[str] = set()
            for block_resp, block_trace, block_valid_ids in block_results:
                block_traces.append(block_trace)
                for raw_item in block_resp.items:
                    if raw_item.itemId in block_valid_ids and raw_item.itemId not in seen_item_ids:
                        seen_item_ids.add(raw_item.itemId)
                        raw_items_to_process.append(raw_item)
                raw_flags_to_process.extend(block_resp.flags)

            primary_trace = next(
                (t for t in block_traces if t.provider in ("gemini", "nebius")),
                block_traces[0],
            )
            stage_provider = primary_trace.provider
            stage_model = primary_trace.model
            fallback_used = any(t.fallbackUsed for t in block_traces)
            llm_trace_summary = {
                **primary_trace.summary,
                "parallelBlocks": len(block_partitions),
            }
        else:
            prompt = _format_synthesis_prompt(fillable_catalog, vision_result, transcript_result)
            raw_response, trace = await active_router.generate_structured_reasoning(
                stage="cross_modal_synthesis",
                prompt=prompt,
                response_model=_RawSynthesisResponse,
                system_instruction=SYNTHESIS_SYSTEM_INSTRUCTION,
            )
            stage_provider = trace.provider
            stage_model = trace.model
            fallback_used = trace.fallbackUsed
            llm_trace_summary = dict(trace.summary)
            raw_items_to_process = list(raw_response.items)
            raw_flags_to_process = list(raw_response.flags)

        valid_catalog_ids = {entry["itemId"] for entry in fillable_catalog}

        for raw_item in raw_items_to_process:
            if raw_item.itemId not in valid_catalog_ids or raw_item.itemId in locked_item_ids:
                continue
            item_def = item_defs.get(raw_item.itemId)
            if not isinstance(item_def, (RadioItem, CheckboxItem, FreetextItem)):
                continue

            evidence = _collect_evidence(
                photo_ids=raw_item.evidencePhotoIds,
                claim_ids=raw_item.evidenceClaimIds,
                photos_by_id=photos_by_id,
                claims_by_id=claims_by_id,
            )

            # Strict anti-hallucination guardrail: never fill without grounded evidence.
            if raw_item.status == "missing" or not evidence:
                empty_val: Union[list[str], None] = [] if isinstance(item_def, CheckboxItem) else None
                items[raw_item.itemId] = items[raw_item.itemId].model_copy(
                    update={
                        "status": "missing",
                        "value": empty_val,
                        "displayValue": "",
                        "confidence": None,
                        "conflictOptions": [],
                        "evidence": [],
                        "note": raw_item.note,
                    }
                )
                continue

            normalized_value: Union[str, list[str], None] = None
            display_value = ""

            if isinstance(item_def, RadioItem):
                matched = _resolve_radio_part(raw_item.value, item_def)
                if matched is not None:
                    normalized_value, default_display = matched
                    display_value = raw_item.displayValue.strip() if raw_item.displayValue else default_display
                elif raw_item.status != "conflict":
                    # Invalid Radio option -> refuse to invent a value.
                    items[raw_item.itemId] = items[raw_item.itemId].model_copy(
                        update={
                            "status": "missing",
                            "value": None,
                            "displayValue": "",
                            "confidence": None,
                            "conflictOptions": [],
                            "evidence": [],
                        }
                    )
                    continue

            elif isinstance(item_def, CheckboxItem):
                part_ids, part_texts = _resolve_checkbox_parts(raw_item.value, item_def)
                normalized_value = part_ids
                display_value = raw_item.displayValue.strip() if raw_item.displayValue else ", ".join(part_texts)
                if not part_ids and raw_item.status != "conflict":
                    items[raw_item.itemId] = items[raw_item.itemId].model_copy(
                        update={
                            "status": "missing",
                            "value": [],
                            "displayValue": "",
                            "confidence": None,
                            "conflictOptions": [],
                            "evidence": [],
                        }
                    )
                    continue

            elif isinstance(item_def, FreetextItem):
                text_val = (
                    raw_item.value.strip()
                    if isinstance(raw_item.value, str)
                    else ", ".join(raw_item.value).strip()
                    if isinstance(raw_item.value, list)
                    else ""
                )
                if not text_val and raw_item.status != "conflict":
                    items[raw_item.itemId] = items[raw_item.itemId].model_copy(
                        update={
                            "status": "missing",
                            "value": None,
                            "displayValue": "",
                            "confidence": None,
                            "conflictOptions": [],
                            "evidence": [],
                        }
                    )
                    continue
                normalized_value = text_val or None
                display_value = raw_item.displayValue.strip() if raw_item.displayValue else text_val

            conflict_options = (
                _normalize_conflict_options(raw_item.conflictOptions, item_def)
                if raw_item.status == "conflict"
                else []
            )

            items[raw_item.itemId] = items[raw_item.itemId].model_copy(
                update={
                    "status": raw_item.status,
                    "confidence": raw_item.confidence if raw_item.confidence is not None else 0.85,
                    "value": normalized_value,
                    "displayValue": display_value,
                    "conflictOptions": conflict_options,
                    "evidence": evidence,
                    "note": raw_item.note,
                }
            )

            if raw_item.status == "conflict":
                conflict_flags.append(
                    FlagItem(
                        flagId=f"conflict_{raw_item.itemId}",
                        level="high",
                        category="conflict",
                        domainPillar=None,
                        title=f"Cross-modal conflict on '{item_def.title}'",
                        description=(
                            raw_item.note
                            or f"Visual photo evidence contradicts spoken statements for '{item_def.title}'. "
                            "Select the authoritative value with 1-tap resolution."
                        ),
                        relatedItemIds=[raw_item.itemId],
                        evidence=evidence,
                        resolved=False,
                    )
                )

        # Normalize LLM-emitted flags.
        for idx, raw_flag in enumerate(raw_flags_to_process, start=1):
            flag_evidence = _collect_evidence(
                photo_ids=raw_flag.evidencePhotoIds,
                claim_ids=raw_flag.evidenceClaimIds,
                photos_by_id=photos_by_id,
                claims_by_id=claims_by_id,
            )
            valid_related = [iid for iid in raw_flag.relatedItemIds if iid in item_defs]
            flag_id = (raw_flag.flagId or f"synth_flag_{idx:03d}").strip()
            llm_flags.append(
                FlagItem(
                    flagId=flag_id,
                    level=raw_flag.level,
                    category=raw_flag.category,
                    domainPillar=raw_flag.domainPillar,
                    title=raw_flag.title.strip(),
                    description=raw_flag.description.strip(),
                    relatedItemIds=valid_related,
                    evidence=flag_evidence,
                    resolved=False,
                )
            )

    # Unconditional Signature protection guardrail.
    for item_id, item_def in item_defs.items():
        if isinstance(item_def, SignatureItem):
            items[item_id] = items[item_id].model_copy(
                update={
                    "status": "needs_human",
                    "confidence": None,
                    "value": None,
                    "displayValue": "",
                    "conflictOptions": [],
                    "evidence": [],
                    "note": SIGNATURE_DEFAULT_NOTE,
                    "userOverridden": False,
                }
            )

    deterministic_flags = _run_deterministic_hazard_engine(vision_result, transcript_result)

    # Merge: deterministic domain rules first (ensuring canonical regulatory keywords),
    # then conflict flags, LLM flags, and Stage A quality flags.
    merged_flags = _merge_and_prioritize_flags(
        [deterministic_flags, conflict_flags, llm_flags, list(vision_result.qualityFlags)]
    )

    filled_count = sum(1 for r in items.values() if r.status == "filled")
    missing_count = sum(1 for r in items.values() if r.status == "missing")
    conflict_count = sum(1 for r in items.values() if r.status == "conflict")
    needs_human_count = sum(1 for r in items.values() if r.status == "needs_human")

    duration_ms = max(0, int(round((time.perf_counter() - started) * 1000)))
    stage_trace = StageTrace(
        stage="cross_modal_synthesis",
        provider=stage_provider,
        model=stage_model,
        durationMs=duration_ms,
        fallbackUsed=fallback_used,
        summary={
            **llm_trace_summary,
            "filledCount": filled_count,
            "missingCount": missing_count,
            "conflictCount": conflict_count,
            "needsHumanCount": needs_human_count,
            "preservedOverrides": len(locked_item_ids),
            "flagCount": len(merged_flags),
            "highFlagCount": sum(1 for f in merged_flags if f.level == "high"),
        },
    )

    return SynthesisStageResult(
        items=items,
        flags=merged_flags,
        stageTrace=stage_trace,
    )
