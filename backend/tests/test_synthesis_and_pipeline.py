"""Comprehensive offline unit tests for Stage C synthesis, orchestrator pipeline, refinement, and follow-up."""

from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any, Optional, TypeVar

import pytest
from pydantic import BaseModel

from src.models.checklist_models import (
    AllowedAttachmentType,
    CheckboxItem,
    CheckboxPart,
    Checklist,
    ChecklistBlock,
    ChecklistParentType,
    ChecklistSegment,
    ConditionalAction,
    FreetextItem,
    ImageItem,
    ImagePart,
    PartFilledCondition,
    RadioItem,
    RadioPart,
    SignatureItem,
)
from src.models.visit_models import (
    AssignedSlot,
    IngestMessageRequest,
    MeetingTranscript,
    PatchItemRequest,
    PhotoAsset,
    PhotoEvidenceRef,
    QualityReport,
    StageName,
    StageTrace,
    TranscriptEvidenceRef,
    TranscriptSegment,
    VisitSession,
)
from src.resources.analytics.clickhouse_service import ClickHouseService
from src.resources.store.visit_store import VisitStore
from src.services.followup_service import generate_followup_draft, ingest_homeowner_message
from src.services.integrations.tavily_service import TavilyService
from src.services.pipeline.orchestrator_pipeline import run_visit_pipeline
from src.services.pipeline.synthesis_stage import run_synthesis_stage
from src.services.pipeline.transcript_stage import (
    ALL_DOMAIN_PILLARS,
    ExtractedClaim,
    TranscriptExtractionResult,
)
from src.services.pipeline.vision_stage import (
    PhotoQualityAssessment,
    PhotoVisionResponse,
    QualityCheckEvaluation,
    SlotMatchCandidate,
    VisionStageResult,
    VisualObservation,
)
from src.services.refinement_service import (
    apply_item_patch,
    apply_voice_note_refinement,
    reanalyze_visit_incrementally,
)

TModel = TypeVar("TModel", bound=BaseModel)

SAMPLE_JPEG_BYTES = b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00\xff\xd9"


def _build_test_checklist() -> Checklist:
    """Create a realistic Reonic checklist covering all fillable types, Signature, and ConditionalAction."""
    return Checklist(
        name="Repilot Synthesis Test Checklist",
        type=ChecklistParentType.h360Request,
        blocks=[
            ChecklistBlock(
                name="Site Assessment",
                textColor="#111827",
                backgroundColor="#F3F4F6",
                segments=[
                    ChecklistSegment(
                        name="Heating & Electrical",
                        textColor="#111827",
                        backgroundColor="#FFFFFF",
                        items=[
                            RadioItem(
                                id="item_dhw_type",
                                title="Domestic hot water system",
                                description="Select existing DHW generation type",
                                required=True,
                                isDropdown=False,
                                parts=[
                                    RadioPart(id="part_tank", text="Warmwasserspeicher tank"),
                                    RadioPart(id="part_instant", text="Durchlauferhitzer"),
                                ],
                            ),
                            FreetextItem(
                                id="item_tank_volume",
                                title="Hot water tank volume (L)",
                                description="Only required when Warmwasserspeicher tank is selected",
                                required=True,
                                rows=1,
                                isSingleLine=True,
                                conditionalAction=ConditionalAction(
                                    action="show",
                                    condition=PartFilledCondition(
                                        filled=True,
                                        itemId="item_dhw_type",
                                        partId="part_tank",
                                    ),
                                ),
                            ),
                            RadioItem(
                                id="item_cabinet_replace",
                                title="Meter cabinet replacement required?",
                                description="VDE-AR-N 4100 assessment",
                                required=True,
                                isDropdown=False,
                                parts=[
                                    RadioPart(id="part_yes", text="Yes"),
                                    RadioPart(id="part_no", text="No"),
                                ],
                            ),
                            FreetextItem(
                                id="item_doorway_dims",
                                title="Boiler room doorway dimensions",
                                description="Width x Height in cm",
                                required=True,
                                rows=1,
                                isSingleLine=True,
                            ),
                            CheckboxItem(
                                id="item_photo_quality",
                                title="Photo quality check",
                                description="Verify capture quality",
                                parts=[
                                    CheckboxPart(id="qp_refl", text="No distracting reflections", required=True),
                                    CheckboxPart(id="qp_bright", text="Correct brightness", required=True),
                                    CheckboxPart(
                                        id="qp_obs",
                                        text="No fingers or other objects",
                                        required=True,
                                    ),
                                ],
                            ),
                            CheckboxItem(
                                id="item_extras",
                                title="Planned add-ons",
                                description="Optional customer requests",
                                parts=[
                                    CheckboxPart(id="opt_wallbox", text="EV Wallbox", required=False),
                                    CheckboxPart(id="opt_backup", text="Notstrom backup", required=False),
                                ],
                            ),
                            ImageItem(
                                id="item_photos",
                                title="Mandatory Site Photos",
                                description="Upload roof and meter cabinet photos",
                                parts=[
                                    ImagePart(
                                        id="slot_roof",
                                        title="Roof overview",
                                        description="Wide shot of roof surface",
                                        required=True,
                                        maxAttachments=2,
                                        allowedAttachmentType=AllowedAttachmentType.Image,
                                    ),
                                    ImagePart(
                                        id="slot_hak",
                                        title="Hausanschlusskasten (HAK)",
                                        description="Close-up of house connection box",
                                        required=True,
                                        maxAttachments=1,
                                        allowedAttachmentType=AllowedAttachmentType.Image,
                                    ),
                                ],
                            ),
                            SignatureItem(
                                id="item_customer_sig",
                                title="Customer confirmation signature",
                                description="Signed on tablet by homeowner",
                                required=True,
                                locksSegment=True,
                                signingPersonType="Customer",
                            ),
                        ],
                    )
                ],
            )
        ],
    )


def _make_photo(
    photo_id: str,
    *,
    category: str,
    pillar: Any,
    caption: str,
    facts: Optional[dict[str, Any]] = None,
    quality: Optional[QualityReport] = None,
    slots: Optional[list[AssignedSlot]] = None,
) -> PhotoAsset:
    """Create a deterministic PhotoAsset fixture."""
    return PhotoAsset(
        photoId=photo_id,
        fileName=f"{photo_id}.jpg",
        url=f"/api/v1/visits/v1/photos/{photo_id}",
        caption=caption,
        domainPillar=pillar,
        detectedCategory=category,
        extractedFacts=facts or {},
        quality=quality
        or QualityReport(
            noReflections=True,
            correctBrightness=True,
            noFingersOrObstructions=True,
            issues=[],
        ),
        assignedSlots=slots or [],
    )


def _make_claim(
    claim_id: str,
    *,
    claim_key: str,
    pillar: Any,
    label: str,
    value: Any,
    quote: str,
    segment_index: int = 0,
    time_seconds: float = 12.0,
    speaker: str = "Homeowner",
    candidate_item_ids: Optional[list[str]] = None,
    risk_signals: Optional[list[str]] = None,
) -> ExtractedClaim:
    """Create a grounded ExtractedClaim fixture."""
    return ExtractedClaim(
        claimId=claim_id,
        claimKey=claim_key,
        domainPillar=pillar,
        label=label,
        value=value,
        confidence=0.9,
        certainty="stated",
        evidence=TranscriptEvidenceRef(
            segmentIndex=segment_index,
            timeSeconds=time_seconds,
            speaker=speaker,
            quote=quote,
        ),
        candidateItemIds=candidate_item_ids or [],
        riskSignals=risk_signals or [],
    )


def _make_empty_vision_result(photos: Optional[list[PhotoAsset]] = None) -> VisionStageResult:
    """Build a minimal VisionStageResult for Stage C unit tests."""
    photo_list = photos or []
    slot_assignments: dict[str, dict[str, list[str]]] = {}
    for p in photo_list:
        for slot in p.assignedSlots:
            slot_assignments.setdefault(slot.itemId, {}).setdefault(slot.partId, []).append(p.photoId)
    return VisionStageResult(
        photos=photo_list,
        slotAssignments=slot_assignments,
        prunedAssignments=[],
        qualityChecks={},
        qualityFlags=[],
        failedPhotoIds=[],
        stageTrace=StageTrace(
            stage="vision_quality",
            provider="gemini",
            model="gemini-2.5-flash",
            durationMs=15,
            fallbackUsed=False,
            summary={"totalPhotos": len(photo_list)},
        ),
    )


def _make_transcript_result(claims: Optional[list[ExtractedClaim]] = None) -> TranscriptExtractionResult:
    """Build a TranscriptExtractionResult from a list of ExtractedClaims."""
    active = claims or []
    by_pillar: dict[Any, list[ExtractedClaim]] = {p: [] for p in ALL_DOMAIN_PILLARS}
    for claim in active:
        by_pillar[claim.domainPillar].append(claim)
    return TranscriptExtractionResult(
        activeClaims=active,
        supersededClaims=[],
        claimsByPillar=by_pillar,
        summaryNotes=[],
        sourceStats={"activeClaimCount": len(active)},
    )


class _StubReasoningRouter:
    """Deterministic stub for Stage C synthesis_stage tests."""

    def __init__(self, payload: dict[str, Any], provider: Any = "gemini", model: str = "gemini-2.5-pro") -> None:
        self._payload = payload
        self._provider = provider
        self._model = model
        self.calls: list[dict[str, Any]] = []

    async def generate_structured_reasoning(
        self,
        stage: StageName,
        prompt: str,
        response_model: type[TModel],
        system_instruction: Optional[str] = None,
    ) -> tuple[TModel, StageTrace]:
        self.calls.append({"stage": stage, "prompt": prompt})
        parsed = response_model.model_validate(self._payload)
        trace = StageTrace(
            stage=stage,
            provider=self._provider,
            model=self._model,
            durationMs=22,
            fallbackUsed=False,
            summary={"tier": "deep_reasoning"},
        )
        return parsed, trace


@pytest.mark.asyncio
async def test_synthesis_missing_evidence_and_anti_hallucination_and_signature_guard() -> None:
    """Missing evidence stays missing (value=None/[]); hallucinated items and Signature edits are blocked."""
    checklist = _build_test_checklist()
    photo = _make_photo(
        "p_roof",
        category="roof_overview",
        pillar="roof_and_scaffolding",
        caption="Clean clay tile roof",
        slots=[AssignedSlot(itemId="item_photos", partId="slot_roof", confidence=0.95)],
    )
    vision_result = _make_empty_vision_result([photo])
    transcript_result = _make_transcript_result([])

    # Malicious/hallucinating LLM attempts:
    # 1. Fill item_doorway_dims with NO evidence -> must be downgraded to missing/None
    # 2. Fill item_cabinet_replace with invalid Radio part ID -> must be downgraded to missing/None
    # 3. Fill item_extras Checkbox with invalid option -> must stay missing/[]
    # 4. Attempt to fill Signature item -> must remain needs_human/None
    router = _StubReasoningRouter(
        {
            "items": [
                {
                    "itemId": "item_doorway_dims",
                    "status": "filled",
                    "confidence": 0.92,
                    "value": "80 x 200 cm",
                    "evidencePhotoIds": [],
                    "evidenceClaimIds": [],
                },
                {
                    "itemId": "item_cabinet_replace",
                    "status": "filled",
                    "confidence": 0.9,
                    "value": "invented_option_id",
                    "evidencePhotoIds": ["p_roof"],
                    "evidenceClaimIds": [],
                },
                {
                    "itemId": "item_extras",
                    "status": "filled",
                    "confidence": 0.8,
                    "value": ["nonexistent_part"],
                    "evidencePhotoIds": ["p_roof"],
                    "evidenceClaimIds": [],
                },
                {
                    "itemId": "item_customer_sig",
                    "status": "filled",
                    "confidence": 1.0,
                    "value": "Signed by AI",
                    "evidencePhotoIds": ["p_roof"],
                    "evidenceClaimIds": [],
                },
            ],
            "flags": [],
        }
    )

    result = await run_synthesis_stage(checklist, vision_result, transcript_result, router=router)

    assert result.items["item_doorway_dims"].status == "missing"
    assert result.items["item_doorway_dims"].value is None
    assert result.items["item_cabinet_replace"].status == "missing"
    assert result.items["item_cabinet_replace"].value is None
    assert result.items["item_extras"].status == "missing"
    assert result.items["item_extras"].value == []
    assert result.items["item_dhw_type"].status == "missing"
    assert result.items["item_dhw_type"].value is None

    # Signature MUST remain needs_human with value=None
    sig = result.items["item_customer_sig"]
    assert sig.status == "needs_human"
    assert sig.value is None
    assert sig.userOverridden is False

    # ImageItem has slot_roof filled, but slot_hak (required) is missing -> status="missing"
    assert result.items["item_photos"].status == "missing"
    assert result.items["item_photos"].value == {"slot_roof": ["p_roof"]}
    assert result.stageTrace.stage == "cross_modal_synthesis"


@pytest.mark.asyncio
async def test_synthesis_cross_modal_conflict_photo_vs_transcript() -> None:
    """Photo-vs-transcript contradiction produces status='conflict', both EvidenceRefs, and conflictOptions."""
    checklist = _build_test_checklist()
    boiler_photo = _make_photo(
        "p_boiler",
        category="boiler_room",
        pillar="existing_heating_and_dhw",
        caption="Older oil boiler with large Warmwasserspeicher tank",
        facts={"heating_type": "oil_boiler", "dhw_type": "Warmwasserspeicher"},
    )
    claim = _make_claim(
        "claim_001_dhw",
        claim_key="dhw_type",
        pillar="existing_heating_and_dhw",
        label="DHW system",
        value="Durchlauferhitzer",
        quote="We have modern heating and a small under-sink Durchlauferhitzer.",
        segment_index=4,
        time_seconds=95.5,
        candidate_item_ids=["item_dhw_type"],
    )

    router = _StubReasoningRouter(
        {
            "items": [
                {
                    "itemId": "item_dhw_type",
                    "status": "conflict",
                    "confidence": 0.55,
                    "value": "part_tank",
                    "displayValue": "Conflict: Warmwasserspeicher tank vs. Durchlauferhitzer",
                    "conflictOptions": [
                        {
                            "label": "Use Photo Evidence (Warmwasserspeicher tank)",
                            "value": "part_tank",
                            "source": "photo",
                            "summary": "Boiler room photo shows older oil boiler with Warmwasserspeicher tank.",
                        },
                        {
                            "label": "Use Spoken Statement (Durchlauferhitzer)",
                            "value": "Durchlauferhitzer",
                            "source": "transcript",
                            "summary": "Homeowner claimed small under-sink Durchlauferhitzer.",
                        },
                    ],
                    "evidencePhotoIds": ["p_boiler"],
                    "evidenceClaimIds": ["claim_001_dhw"],
                    "note": "Homeowner stated Durchlauferhitzer, but boiler-room photo shows Warmwasserspeicher tank.",
                }
            ],
            "flags": [],
        }
    )

    result = await run_synthesis_stage(
        checklist,
        _make_empty_vision_result([boiler_photo]),
        _make_transcript_result([claim]),
        router=router,
    )

    dhw = result.items["item_dhw_type"]
    assert dhw.status == "conflict"
    assert len(dhw.evidence) == 2
    assert any(isinstance(ev, PhotoEvidenceRef) and ev.photoId == "p_boiler" for ev in dhw.evidence)
    assert any(isinstance(ev, TranscriptEvidenceRef) and ev.segmentIndex == 4 for ev in dhw.evidence)
    assert len(dhw.conflictOptions) == 2
    # Label "Durchlauferhitzer" normalized to exact Radio part ID "part_instant"
    assert dhw.conflictOptions[0].value == "part_tank"
    assert dhw.conflictOptions[1].value == "part_instant"

    conflict_flags = [f for f in result.flags if f.category == "conflict"]
    assert len(conflict_flags) == 1
    assert conflict_flags[0].level == "high"
    assert "item_dhw_type" in conflict_flags[0].relatedItemIds


@pytest.mark.asyncio
async def test_hazards_and_tavily_regulatory_enrichment(clean_partner_env: pytest.MonkeyPatch) -> None:
    """Welleternit, Diazed cabinet, missing HAK/Typenschild, TA Lärm & R290 hazards trigger flags + citations."""
    del clean_partner_env
    checklist = _build_test_checklist()

    photos = [
        _make_photo(
            "p_asbestos",
            category="roof_surface",
            pillar="roof_and_scaffolding",
            caption="Corrugated grey Welleternit fibre-cement roof with cracked tiles",
            facts={
                "roof_covering": "Welleternit",
                "hazard_hints": "asbestos_roof_suspected,damaged_roof_tiles",
            },
        ),
        _make_photo(
            "p_cabinet",
            category="meter_cabinet",
            pillar="electrical_and_meter_cabinet",
            caption="Legacy Zählerschrank on wooden backing with Diazed screw fuses",
            facts={"has_sls": False, "has_spd": False, "free_meter_slots": 0},
        ),
        _make_photo(
            "p_boiler",
            category="oil_boiler",
            pillar="existing_heating_and_dhw",
            caption="Old heating boiler next to oil tank",
            facts={"oil_tank_present": True, "flow_temperature_c": 65, "cellar_height_m": 1.95},
        ),
        _make_photo(
            "p_cellar_wall",
            category="battery_wall",
            pillar="equipment_and_cable_routing",
            caption="Damp unheated cellar wall planned for battery storage",
            facts={"damp_wall": True},
        ),
    ]
    claims = [
        _make_claim(
            "c_noise",
            claim_key="neighbor_window_distance_m",
            pillar="outdoor_hp_noise_condensate",
            label="Distance to neighbor window",
            value=3.6,
            quote="Tape measure says 3.60 meters to the neighbor window.",
        ),
        _make_claim(
            "c_r290",
            claim_key="r290_shaft_distance_m",
            pillar="outdoor_hp_noise_condensate",
            label="R290 shaft clearance",
            value=0.6,
            quote="The cellar light shaft is only 60 cm from the proposed R290 outdoor unit.",
        ),
        _make_claim(
            "c_aufsparren",
            claim_key="roof_insulation",
            pillar="roof_and_scaffolding",
            label="Roof insulation",
            value="Aufsparrendämmung",
            quote="The roof has Aufsparrendämmung above the rafters.",
        ),
    ]

    router = _StubReasoningRouter({"items": [], "flags": []})
    synth = await run_synthesis_stage(
        checklist,
        _make_empty_vision_result(photos),
        _make_transcript_result(claims),
        router=router,
    )

    tavily = TavilyService()
    enriched_flags, reg_trace = await tavily.enrich_flags(synth.flags)
    by_id = {f.flagId: f for f in enriched_flags}

    # Asbestos -> TRGS 519
    assert "hazard_asbestos_trgs519" in by_id
    assert by_id["hazard_asbestos_trgs519"].domainPillar == "roof_and_scaffolding"
    assert by_id["hazard_asbestos_trgs519"].regulatoryCitation is not None
    assert "TRGS 519" in by_id["hazard_asbestos_trgs519"].regulatoryCitation.title

    # Legacy Meter Cabinet -> VDE-AR-N 4100
    assert "reg_legacy_meter_cabinet_vde4100" in by_id
    assert by_id["reg_legacy_meter_cabinet_vde4100"].domainPillar == "electrical_and_meter_cabinet"
    assert by_id["reg_legacy_meter_cabinet_vde4100"].regulatoryCitation is not None
    assert "VDE-AR-N 4100" in by_id["reg_legacy_meter_cabinet_vde4100"].regulatoryCitation.title

    # Missing mandatory photos: HAK and Typenschild
    assert "missing_photo_hak" in by_id
    assert by_id["missing_photo_hak"].category == "missing"
    assert "missing_photo_typenschild" in by_id
    assert by_id["missing_photo_typenschild"].category == "missing"

    # TA Lärm < 5 m -> TA Lärm citation
    assert "reg_ta_laerm_noise_setback" in by_id
    assert by_id["reg_ta_laerm_noise_setback"].regulatoryCitation is not None
    assert "TA Lärm" in by_id["reg_ta_laerm_noise_setback"].regulatoryCitation.title

    # R290 < 1 m -> DIN EN 378 citation
    assert "hazard_r290_safety_zone" in by_id
    assert by_id["hazard_r290_safety_zone"].regulatoryCitation is not None
    assert "DIN EN 378" in by_id["hazard_r290_safety_zone"].regulatoryCitation.title

    # Additional roof/equipment/HP feasibility hazards
    assert "hazard_damaged_roof_tiles" in by_id
    assert "hazard_aufsparrendaemmung_screws" in by_id
    assert "hazard_damp_unheated_battery" in by_id
    assert "hazard_high_flow_temperature" in by_id
    assert "hazard_oil_tank_disposal" in by_id
    assert "hazard_low_cellar_narrow_einbringweg" in by_id

    # Severity ordering: high flags come before medium flags
    high_indices = [i for i, f in enumerate(enriched_flags) if f.level == "high"]
    medium_indices = [i for i, f in enumerate(enriched_flags) if f.level == "medium"]
    assert max(high_indices) < min(medium_indices)
    assert reg_trace.stage == "regulatory_grounding"


@pytest.mark.asyncio
async def test_full_orchestrator_pipeline_concurrency_persistence_and_telemetry(
    tmp_path: Path,
    clean_partner_env: pytest.MonkeyPatch,
) -> None:
    """Orchestrator runs Stages 1 -> A & B concurrently -> C -> D -> ConditionalAction -> Store & Telemetry."""
    del clean_partner_env
    checklist = _build_test_checklist()
    store = VisitStore(store_dir=tmp_path / "visits")
    telemetry = ClickHouseService(local_jsonl_path=tmp_path / "telemetry.jsonl")
    tavily = TavilyService()

    # Track concurrency between Stage A (vision) and Stage B (transcript)
    stage_a_entered = asyncio.Event()
    stage_b_entered = asyncio.Event()
    ran_concurrently = False

    class _FullPipelineRouter:
        async def generate_structured_vision(
            self,
            stage: StageName,
            image_bytes: bytes,
            mime_type: str,
            prompt: str,
            response_model: type[TModel],
        ) -> tuple[TModel, StageTrace]:
            del image_bytes, mime_type, prompt
            nonlocal ran_concurrently
            stage_a_entered.set()
            try:
                await asyncio.wait_for(stage_b_entered.wait(), timeout=1.0)
                ran_concurrently = True
            except asyncio.TimeoutError:
                pass
            output = PhotoVisionResponse(
                caption="Meter cabinet with Diazed screw fuses",
                detectedCategory="meter_cabinet",
                domainPillar="electrical_and_meter_cabinet",
                assignedSlots=[SlotMatchCandidate(itemId="item_photos", partId="slot_roof", confidence=0.88)],
                observations=[
                    VisualObservation(key="has_sls", value="false", hazardHint="legacy_meter_cabinet"),
                ],
                quality=PhotoQualityAssessment(
                    noReflections=True,
                    correctBrightness=True,
                    noFingersOrObstructions=True,
                    issues=[],
                    viewAngle="front",
                ),
            )
            trace = StageTrace(
                stage=stage,
                provider="gemini",
                model="gemini-2.5-flash",
                durationMs=18,
                fallbackUsed=False,
            )
            return response_model.model_validate(output.model_dump()), trace

        async def generate_structured_reasoning(
            self,
            stage: StageName,
            prompt: str,
            response_model: type[TModel],
            system_instruction: Optional[str] = None,
        ) -> tuple[TModel, StageTrace]:
            del prompt, system_instruction
            nonlocal ran_concurrently
            if stage == "transcript_extraction":
                stage_b_entered.set()
                try:
                    await asyncio.wait_for(stage_a_entered.wait(), timeout=1.0)
                    ran_concurrently = True
                except asyncio.TimeoutError:
                    pass
                payload = {
                    "claims": [
                        {
                            "claimKey": "dhw_system",
                            "domainPillar": "existing_heating_and_dhw",
                            "label": "DHW system",
                            "value": "Warmwasserspeicher tank",
                            "confidence": 0.95,
                            "certainty": "stated",
                            "sourceType": "transcript",
                            "segmentIndex": 0,
                            "timeSeconds": 10.0,
                            "speaker": "Consultant",
                            "quote": "We have a 300 liter Warmwasserspeicher tank.",
                            "candidateItemIds": ["item_dhw_type", "item_tank_volume"],
                        }
                    ],
                    "summaryNotes": ["Boiler room uses a 300L tank."],
                }
            else:
                payload = {
                    "items": [
                        {
                            "itemId": "item_dhw_type",
                            "status": "filled",
                            "confidence": 0.95,
                            "value": "part_tank",
                            "evidencePhotoIds": [],
                            "evidenceClaimIds": ["claim_001_dhw_system"],
                        },
                        {
                            "itemId": "item_cabinet_replace",
                            "status": "filled",
                            "confidence": 0.92,
                            "value": "part_yes",
                            "evidencePhotoIds": ["p1"],
                            "evidenceClaimIds": [],
                        },
                    ],
                    "flags": [],
                }

            trace = StageTrace(
                stage=stage,
                provider="gemini",
                model="gemini-2.5-pro",
                durationMs=25,
                fallbackUsed=False,
            )
            return response_model.model_validate(payload), trace

    session = VisitSession(
        visitId="visit_pipe_01",
        name="Full Pipeline Visit",
        createdAt="2026-11-28T10:00:00Z",
        updatedAt="2026-11-28T10:00:00Z",
        checklist=checklist,
        photos=[
            _make_photo(
                "p1",
                category="unclassified",
                pillar=None,
                caption="",
            )
        ],
        transcript=MeetingTranscript(
            meetingName="Site Visit",
            segments=[
                TranscriptSegment(
                    timeSeconds=10.0,
                    speaker="Consultant",
                    text="We have a 300 liter Warmwasserspeicher tank.",
                )
            ],
        ),
    )

    updated = await run_visit_pipeline(
        session,
        router=_FullPipelineRouter(),
        tavily=tavily,
        telemetry=telemetry,
        store=store,
        photo_bytes_by_id={"p1": (SAMPLE_JPEG_BYTES, "image/jpeg")},
        persist=True,
    )

    assert ran_concurrently is True
    assert updated.analysisStatus == "completed"
    assert [t.stage for t in updated.pipelineTrace] == [
        "checklist_index",
        "vision_quality",
        "transcript_extraction",
        "cross_modal_synthesis",
        "regulatory_grounding",
    ]
    assert updated.items["item_dhw_type"].status == "filled"
    assert updated.items["item_dhw_type"].value == "part_tank"
    # Selecting part_tank triggers ConditionalAction show on item_tank_volume (now visible & missing)
    assert updated.items["item_tank_volume"].status == "missing"
    assert updated.items["item_customer_sig"].status == "needs_human"

    # Verify persistence & telemetry mirror
    persisted = store.get("visit_pipe_01")
    assert persisted is not None
    assert persisted.analysisStatus == "completed"
    summary = telemetry.get_telemetry_summary()
    assert summary.totalRuns == 1
    assert summary.recentRuns[0].visitId == "visit_pipe_01"


@pytest.mark.asyncio
async def test_refinement_conflict_resolution_conditional_visibility_and_override_persistence(
    tmp_path: Path,
    clean_partner_env: pytest.MonkeyPatch,
) -> None:
    """Resolving a conflict updates ConditionalAction visibility, marks flags resolved, and survives re-analysis."""
    del clean_partner_env
    checklist = _build_test_checklist()
    store = VisitStore(store_dir=tmp_path / "visits")
    telemetry = ClickHouseService(local_jsonl_path=tmp_path / "telemetry.jsonl")

    boiler_photo = _make_photo(
        "p_boiler",
        category="boiler_room",
        pillar="existing_heating_and_dhw",
        caption="Older boiler with Warmwasserspeicher tank",
    )
    claim = _make_claim(
        "claim_001_dhw",
        claim_key="dhw_type",
        pillar="existing_heating_and_dhw",
        label="DHW system",
        value="Durchlauferhitzer",
        quote="We only have a Durchlauferhitzer.",
        candidate_item_ids=["item_dhw_type"],
    )

    conflict_router = _StubReasoningRouter(
        {
            "items": [
                {
                    "itemId": "item_dhw_type",
                    "status": "conflict",
                    "confidence": 0.5,
                    "value": "part_tank",
                    "conflictOptions": [
                        {
                            "label": "Use Photo",
                            "value": "part_tank",
                            "source": "photo",
                            "summary": "Tank visible",
                        },
                        {
                            "label": "Use Transcript",
                            "value": "part_instant",
                            "source": "transcript",
                            "summary": "Homeowner said instant",
                        },
                    ],
                    "evidencePhotoIds": ["p_boiler"],
                    "evidenceClaimIds": ["claim_001_dhw"],
                }
            ],
            "flags": [],
        }
    )

    synth = await run_synthesis_stage(
        checklist,
        _make_empty_vision_result([boiler_photo]),
        _make_transcript_result([claim]),
        router=conflict_router,
    )

    session = VisitSession(
        visitId="visit_refine_01",
        name="Refinement Test",
        createdAt="2026-11-28T10:00:00Z",
        updatedAt="2026-11-28T10:00:00Z",
        checklist=checklist,
        photos=[boiler_photo],
        items=synth.items,
        flags=synth.flags,
    )

    # Signature items cannot be patched
    with pytest.raises(ValueError, match="Signature item"):
        apply_item_patch(
            session,
            "item_customer_sig",
            PatchItemRequest(value="fake"),
            store=store,
        )

    # 1-tap conflict resolution -> choose part_instant (hides item_tank_volume!)
    resolved_session = apply_item_patch(
        session,
        "item_dhw_type",
        PatchItemRequest(value="part_instant", resolveRelatedFlags=True),
        store=store,
    )
    assert resolved_session.items["item_dhw_type"].status == "filled"
    assert resolved_session.items["item_dhw_type"].value == "part_instant"
    assert resolved_session.items["item_dhw_type"].userOverridden is True
    assert resolved_session.items["item_dhw_type"].conflictOptions == []
    assert resolved_session.items["item_tank_volume"].status == "hidden"

    conflict_flags = [f for f in resolved_session.flags if "item_dhw_type" in f.relatedItemIds]
    assert conflict_flags and all(f.resolved for f in conflict_flags)

    # Now switch override to part_tank -> item_tank_volume becomes visible ("missing")
    switched_session = apply_item_patch(
        resolved_session,
        "item_dhw_type",
        PatchItemRequest(value="part_tank", resolveRelatedFlags=True),
        store=store,
    )
    assert switched_session.items["item_tank_volume"].status == "missing"

    # Incremental re-analysis must preserve userOverridden=True on item_dhw_type!
    class _OverwriteAttemptRouter:
        async def generate_structured_vision(
            self,
            stage: StageName,
            image_bytes: bytes,
            mime_type: str,
            prompt: str,
            response_model: type[TModel],
        ) -> tuple[TModel, StageTrace]:
            del image_bytes, mime_type, prompt
            out = PhotoVisionResponse(
                caption="Boiler room",
                detectedCategory="boiler_room",
                domainPillar="existing_heating_and_dhw",
                quality=PhotoQualityAssessment(
                    noReflections=True,
                    correctBrightness=True,
                    noFingersOrObstructions=True,
                ),
            )
            return response_model.model_validate(out.model_dump()), StageTrace(
                stage=stage, provider="gemini", model="gemini-2.5-flash", durationMs=5
            )

        async def generate_structured_reasoning(
            self,
            stage: StageName,
            prompt: str,
            response_model: type[TModel],
            system_instruction: Optional[str] = None,
        ) -> tuple[TModel, StageTrace]:
            del prompt, system_instruction
            if stage == "transcript_extraction":
                payload: dict[str, Any] = {"claims": [], "summaryNotes": []}
            else:
                # Even if LLM tries to overwrite item_dhw_type, userOverridden=True protects it
                payload = {
                    "items": [
                        {
                            "itemId": "item_dhw_type",
                            "status": "filled",
                            "value": "part_instant",
                            "evidencePhotoIds": ["p_boiler"],
                            "evidenceClaimIds": [],
                        }
                    ],
                    "flags": [],
                }
            return response_model.model_validate(payload), StageTrace(
                stage=stage, provider="gemini", model="gemini-2.5-pro", durationMs=5
            )

    reanalyzed = await reanalyze_visit_incrementally(
        switched_session,
        router=_OverwriteAttemptRouter(),
        telemetry=telemetry,
        store=store,
        photo_bytes_by_id={"p_boiler": (SAMPLE_JPEG_BYTES, "image/jpeg")},
    )
    assert reanalyzed.items["item_dhw_type"].value == "part_tank"
    assert reanalyzed.items["item_dhw_type"].userOverridden is True

    # Spoken consultant voice override updates targeted fields directly
    voice_router = _StubReasoningRouter(
        {
            "overrides": [
                {
                    "itemId": "item_doorway_dims",
                    "value": "71 x 198 cm",
                    "confidence": 0.97,
                    "quote": "Set boiler doorway dimensions to 71 by 198 cm",
                    "reasoning": "Direct consultant voice command",
                },
                {
                    "itemId": "item_cabinet_replace",
                    "value": "Yes",
                    "confidence": 0.96,
                    "quote": "meter cabinet replacement to Yes",
                    "reasoning": "Direct consultant voice command",
                },
            ],
            "unmatchedInstructions": [],
        }
    )
    voiced_session, applied = await apply_voice_note_refinement(
        reanalyzed,
        "Set boiler doorway dimensions to 71 by 198 cm and meter cabinet replacement to Yes",
        router=voice_router,
        store=store,
        reanalyze_unmatched=False,
    )
    assert len(applied) == 2
    assert voiced_session.items["item_doorway_dims"].value == "71 x 198 cm"
    assert voiced_session.items["item_doorway_dims"].userOverridden is True
    assert voiced_session.items["item_cabinet_replace"].value == "part_yes"
    assert voiced_session.items["item_cabinet_replace"].userOverridden is True


@pytest.mark.asyncio
async def test_followup_draft_and_homeowner_reply_ingestion(
    tmp_path: Path,
    clean_partner_env: pytest.MonkeyPatch,
) -> None:
    """followup_service lists missing visible items/photos/retakes and ingests a homeowner reply to fill gaps."""
    del clean_partner_env
    checklist = _build_test_checklist()
    store = VisitStore(store_dir=tmp_path / "visits")
    telemetry = ClickHouseService(local_jsonl_path=tmp_path / "telemetry.jsonl")

    blurry_photo = _make_photo(
        "p_blurry",
        category="meter_cabinet",
        pillar="electrical_and_meter_cabinet",
        caption="Blurry meter cabinet photo",
        quality=QualityReport(
            noReflections=False,
            correctBrightness=True,
            noFingersOrObstructions=True,
            issues=["glare", "blurry"],
        ),
        slots=[AssignedSlot(itemId="item_photos", partId="slot_roof", confidence=0.9)],
    )

    synth = await run_synthesis_stage(
        checklist,
        _make_empty_vision_result([blurry_photo]),
        _make_transcript_result([]),
        router=_StubReasoningRouter({"items": [], "flags": []}),
    )

    session = VisitSession(
        visitId="visit_followup_01",
        name="Mueller Residence",
        createdAt="2026-11-28T10:00:00Z",
        updatedAt="2026-11-28T10:00:00Z",
        checklist=checklist,
        photos=[blurry_photo],
        items=synth.items,
        flags=synth.flags,
    )
    # Mark item_dhw_type as part_instant so item_tank_volume is hidden and should NOT appear in follow-up
    session = apply_item_patch(
        session,
        "item_dhw_type",
        PatchItemRequest(value="part_instant"),
        store=store,
    )

    draft = generate_followup_draft(session, language="en")
    assert "item_doorway_dims" in draft.missingItemIds
    assert "item_cabinet_replace" in draft.missingItemIds
    # Hidden conditional item must NOT be requested
    assert "item_tank_volume" not in draft.missingItemIds
    assert any("Hausanschlusskasten (HAK)" in slot for slot in draft.missingPhotoSlots)
    assert "glare" in draft.messageBody.lower()
    assert "blurry" in draft.messageBody.lower()

    draft_de = generate_followup_draft(session, language="de")
    assert "Rückfrage" in draft_de.subject

    # Ingest homeowner email reply and fill item_doorway_dims incrementally
    class _EmailReplyRouter:
        async def generate_structured_vision(
            self,
            stage: StageName,
            image_bytes: bytes,
            mime_type: str,
            prompt: str,
            response_model: type[TModel],
        ) -> tuple[TModel, StageTrace]:
            del image_bytes, mime_type, prompt
            out = PhotoVisionResponse(
                caption="Meter cabinet",
                detectedCategory="meter_cabinet",
                domainPillar="electrical_and_meter_cabinet",
                quality=PhotoQualityAssessment(
                    noReflections=True,
                    correctBrightness=True,
                    noFingersOrObstructions=True,
                ),
            )
            return response_model.model_validate(out.model_dump()), StageTrace(
                stage=stage, provider="gemini", model="gemini-2.5-flash", durationMs=5
            )

        async def generate_structured_reasoning(
            self,
            stage: StageName,
            prompt: str,
            response_model: type[TModel],
            system_instruction: Optional[str] = None,
        ) -> tuple[TModel, StageTrace]:
            del prompt, system_instruction
            if stage == "transcript_extraction":
                payload: dict[str, Any] = {
                    "claims": [
                        {
                            "claimKey": "doorway_dimensions",
                            "domainPillar": "existing_heating_and_dhw",
                            "label": "Boiler room doorway dimensions",
                            "value": "74 x 198 cm",
                            "confidence": 0.95,
                            "certainty": "verified_measurement",
                            "sourceType": "email",
                            "quote": "The boiler room doorway is 74 x 198 cm.",
                            "candidateItemIds": ["item_doorway_dims"],
                        }
                    ],
                    "summaryNotes": [],
                }
            else:
                payload = {
                    "items": [
                        {
                            "itemId": "item_doorway_dims",
                            "status": "filled",
                            "confidence": 0.95,
                            "value": "74 x 198 cm",
                            "evidencePhotoIds": [],
                            "evidenceClaimIds": ["claim_001_doorway_dimensions"],
                        }
                    ],
                    "flags": [],
                }
            return response_model.model_validate(payload), StageTrace(
                stage=stage, provider="gemini", model="gemini-2.5-pro", durationMs=10
            )

    updated = await ingest_homeowner_message(
        session,
        IngestMessageRequest(
            sender="Frau Mueller",
            messageText="The boiler room doorway is 74 x 198 cm.",
        ),
        router=_EmailReplyRouter(),
        telemetry=telemetry,
        store=store,
        photo_bytes_by_id={"p_blurry": (SAMPLE_JPEG_BYTES, "image/jpeg")},
    )

    assert len(updated.supplementalNotes) == 1
    assert updated.supplementalNotes[0].kind == "email"
    assert updated.items["item_doorway_dims"].status == "filled"
    assert updated.items["item_doorway_dims"].value == "74 x 198 cm"
    # Manual override on item_dhw_type survived email ingestion
    assert updated.items["item_dhw_type"].value == "part_instant"
    assert updated.items["item_dhw_type"].userOverridden is True

    # Follow-up draft no longer asks for item_doorway_dims
    next_draft = generate_followup_draft(updated)
    assert "item_doorway_dims" not in next_draft.missingItemIds


@pytest.mark.asyncio
async def test_synthesis_merges_quality_check_checkbox_evaluation() -> None:
    """Stage C merges Stage A QualityCheckEvaluation into Photo quality check CheckboxItem."""
    checklist = _build_test_checklist()
    photo = _make_photo(
        "p_ok",
        category="roof_overview",
        pillar="roof_and_scaffolding",
        caption="Sharp roof photo",
    )
    vision_result = _make_empty_vision_result([photo]).model_copy(
        update={
            "qualityChecks": {
                "item_photo_quality": QualityCheckEvaluation(
                    itemId="item_photo_quality",
                    itemTitle="Photo quality check",
                    checkedPartIds=["qp_refl", "qp_bright", "qp_obs"],
                    uncheckedPartIds=[],
                    status="filled",
                    displayValue="3/3 quality checks passed",
                    warnings=[],
                    evidence=[
                        PhotoEvidenceRef(
                            photoId="p_ok",
                            fileName="p_ok.jpg",
                            url="/api/v1/visits/v1/photos/p_ok",
                            visualSummary="Sharp roof photo",
                        )
                    ],
                )
            }
        }
    )

    result = await run_synthesis_stage(
        checklist,
        vision_result,
        _make_transcript_result([]),
        router=_StubReasoningRouter({"items": [], "flags": []}),
    )

    qc_item = result.items["item_photo_quality"]
    assert qc_item.status == "filled"
    assert qc_item.value == ["qp_refl", "qp_bright", "qp_obs"]
    assert qc_item.displayValue == "3/3 quality checks passed"


@pytest.mark.asyncio
async def test_synthesis_parallel_blocks_partitions_shares_evidence_and_deduplicates_flags(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """STAGE_C_PARALLEL_BLOCKS=true runs concurrent per-block calls with full shared evidence."""
    monkeypatch.setenv("STAGE_C_PARALLEL_BLOCKS", "true")
    checklist = Checklist(
        name="Two-Block Parallel Test",
        type=ChecklistParentType.h360Request,
        blocks=[
            ChecklistBlock(
                name="PV",
                textColor="#111827",
                backgroundColor="#F3F4F6",
                segments=[
                    ChecklistSegment(
                        name="Roof",
                        textColor="#111827",
                        backgroundColor="#FFFFFF",
                        items=[
                            FreetextItem(
                                id="item_pv_pitch",
                                title="Roof pitch",
                                description="Degrees",
                                required=True,
                                rows=1,
                                isSingleLine=True,
                            )
                        ],
                    )
                ],
            ),
            ChecklistBlock(
                name="Heat pump",
                textColor="#111827",
                backgroundColor="#F3F4F6",
                segments=[
                    ChecklistSegment(
                        name="Access",
                        textColor="#111827",
                        backgroundColor="#FFFFFF",
                        items=[
                            FreetextItem(
                                id="item_hp_door",
                                title="Doorway width",
                                description="cm",
                                required=True,
                                rows=1,
                                isSingleLine=True,
                            )
                        ],
                    )
                ],
            ),
        ],
    )
    photo = _make_photo(
        "p_shared",
        category="roof_overview",
        pillar="roof_and_scaffolding",
        caption="Shared roof photo",
    )
    claim_pv = ExtractedClaim(
        claimId="claim_001_pitch",
        claimKey="roof_pitch_degrees",
        domainPillar="roof_and_scaffolding",
        label="Roof pitch",
        value="35°",
        confidence=0.95,
        certainty="document_invoice",
        evidence=TranscriptEvidenceRef(
            segmentIndex=1,
            timeSeconds=12.0,
            speaker="Speaker 1",
            quote="Thirty-five degrees.",
        ),
        candidateItemIds=["item_pv_pitch"],
    )
    claim_hp = ExtractedClaim(
        claimId="claim_002_door",
        claimKey="doorway_width_cm",
        domainPillar="existing_heating_and_dhw",
        label="Doorway width",
        value="71 cm",
        confidence=0.95,
        certainty="verified_measurement",
        evidence=TranscriptEvidenceRef(
            segmentIndex=2,
            timeSeconds=24.0,
            speaker="Speaker 1",
            quote="Seventy-one cm wide.",
        ),
        candidateItemIds=["item_hp_door"],
    )

    class _ParallelBlockRouter:
        def __init__(self) -> None:
            self.prompts: list[str] = []

        async def generate_structured_reasoning(
            self,
            stage: StageName,
            prompt: str,
            response_model: type[TModel],
            system_instruction: Optional[str] = None,
        ) -> tuple[TModel, StageTrace]:
            self.prompts.append(prompt)
            assert "p_shared" in prompt
            assert "claim_001_pitch" in prompt
            assert "claim_002_door" in prompt
            catalog_section = prompt.split("### STAGE A")[0]
            if "item_pv_pitch" in catalog_section:
                payload = {
                    "items": [
                        {
                            "itemId": "item_pv_pitch",
                            "status": "filled",
                            "confidence": 0.96,
                            "value": "35°",
                            "evidencePhotoIds": ["p_shared"],
                            "evidenceClaimIds": ["claim_001_pitch"],
                        },
                        # Out-of-block item must be ignored for this block
                        {
                            "itemId": "item_hp_door",
                            "status": "filled",
                            "confidence": 0.5,
                            "value": "WRONG_CROSS_BLOCK",
                            "evidencePhotoIds": [],
                            "evidenceClaimIds": ["claim_002_door"],
                        },
                    ],
                    "flags": [
                        {
                            "flagId": "dup_flag",
                            "level": "medium",
                            "category": "hazard",
                            "domainPillar": "roof_and_scaffolding",
                            "title": "Shared hazard notice",
                            "description": "Emitted by block 1.",
                            "relatedItemIds": ["item_pv_pitch"],
                            "evidencePhotoIds": ["p_shared"],
                            "evidenceClaimIds": [],
                        }
                    ],
                }
            else:
                payload = {
                    "items": [
                        {
                            "itemId": "item_hp_door",
                            "status": "filled",
                            "confidence": 0.94,
                            "value": "71 cm",
                            "evidencePhotoIds": [],
                            "evidenceClaimIds": ["claim_002_door"],
                        }
                    ],
                    "flags": [
                        {
                            "flagId": "dup_flag",
                            "level": "medium",
                            "category": "hazard",
                            "domainPillar": "roof_and_scaffolding",
                            "title": "Shared hazard notice",
                            "description": "Emitted by block 2.",
                            "relatedItemIds": ["item_hp_door"],
                            "evidencePhotoIds": ["p_shared"],
                            "evidenceClaimIds": [],
                        }
                    ],
                }
            return response_model.model_validate(payload), StageTrace(
                stage=stage,
                provider="gemini",
                model="gemini-4-carbon",
                durationMs=20,
            )

    router = _ParallelBlockRouter()
    result = await run_synthesis_stage(
        checklist,
        _make_empty_vision_result([photo]),
        _make_transcript_result([claim_pv, claim_hp]),
        router=router,
    )

    assert len(router.prompts) == 2
    assert result.stageTrace.summary["parallelBlocks"] == 2
    assert result.items["item_pv_pitch"].status == "filled"
    assert result.items["item_pv_pitch"].value == "35°"
    assert result.items["item_hp_door"].status == "filled"
    assert result.items["item_hp_door"].value == "71 cm"
    # Duplicate flag emitted by both blocks must be deduplicated cleanly
    dup_flags = [f for f in result.flags if f.flagId == "dup_flag"]
    assert len(dup_flags) == 1
