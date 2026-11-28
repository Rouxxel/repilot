"""Contract validation, serialization, and path-confined VisitStore tests for M1-04."""

from __future__ import annotations

import json
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import pytest
from pydantic import ValidationError

from src.models.checklist_models import (
    AllowedAttachmentType,
    CheckboxItem,
    Checklist,
    ChecklistParentType,
    CircuitPlanItem,
    ComponentListItem,
    ConditionalAction,
    DatasheetsItem,
    DescriptionItem,
    FreetextItem,
    ImageItem,
    PartFilledCondition,
    PlannedLayoutItem,
    RadioItem,
    SignatureItem,
    SolarComponentType,
    SolarOptionComponentDrawType,
    TitleItem,
)
from src.models.eval_models import (
    BenchmarkCase,
    BenchmarkCaseScore,
    BenchmarkScorecard,
    ExpectedFlagExpectation,
    ExpectedItemExpectation,
    ItemComparisonResult,
    TelemetryRecord,
    TelemetrySummaryResponse,
)
from src.models.visit_models import (
    AssignedSlot,
    ConflictOption,
    CreateVisitRequest,
    FlagItem,
    FollowupDraftResponse,
    HealthStatusResponse,
    IngestMessageRequest,
    ItemResult,
    MeetingTranscript,
    NoteOrEmailEvidenceRef,
    PatchItemRequest,
    PhotoAsset,
    PhotoEvidenceRef,
    QualityReport,
    RegulatoryCitation,
    StageTrace,
    SupplementalNote,
    TranscriptEvidenceRef,
    VisitPresetSummary,
    VisitSession,
    VoiceNoteResponse,
)
from src.resources.store import DEFAULT_VISIT_STORE_DIR, VisitStore, visit_store
from src.utils import secure_file_io

BACKEND_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_DIR.parent
CHALLENGE_JSON_DIR = REPO_ROOT / "documentation" / "challenge" / "images" / "image_jsons"


def _load_sample_checklist() -> Checklist:
    raw_json = (CHALLENGE_JSON_DIR / "checklist.example.en.json").read_text(encoding="utf-8")
    return Checklist.model_validate_json(raw_json)


def _make_sample_visit(visit_id: str = "visit_alpha-01", updated_at: str = "2026-11-28T15:00:00Z") -> VisitSession:
    checklist = Checklist(
        name="Minimal Test Checklist",
        type=ChecklistParentType.h360Offer,
        blocks=[
            {
                "name": "PV",
                "textColor": "#ffffff",
                "backgroundColor": "#92d050",
                "segments": [
                    {
                        "name": "PV Basics",
                        "textColor": "#ffffff",
                        "backgroundColor": "#92d050",
                        "items": [
                            {
                                "id": "item-radio-1",
                                "type": "Radio",
                                "title": "System size",
                                "description": "",
                                "required": True,
                                "isDropdown": False,
                                "parts": [{"id": "part-10kwp", "text": "10-15 kWp"}],
                            }
                        ],
                    }
                ],
            }
        ],
    )
    return VisitSession(
        visitId=visit_id,
        name=f"Site Visit {visit_id}",
        createdAt="2026-11-28T14:00:00Z",
        updatedAt=updated_at,
        presetId="preset-scenario-1",
        checklist=checklist,
        photos=[
            PhotoAsset(
                photoId="photo-1",
                fileName="cabinet.jpg",
                url="/api/v1/visits/visit_alpha-01/photos/photo-1",
                domainPillar="electrical_and_meter_cabinet",
                detectedCategory="meter_cabinet",
                extractedFacts={"fuseType": "Diazed", "freeFields": 0, "hasSls": False},
                quality=QualityReport(
                    noReflections=True,
                    correctBrightness=True,
                    noFingersOrObstructions=True,
                    issues=[],
                ),
                assignedSlots=[AssignedSlot(itemId="item-img-1", partId="part-img-1", confidence=0.96)],
            )
        ],
        transcript=MeetingTranscript(
            meetingName="Site Visit",
            segments=[{"timeSeconds": 12.5, "speaker": "Speaker 1", "text": "Looking at the meter cabinet."}],
        ),
        supplementalNotes=[
            SupplementalNote(
                sourceId="note-1",
                kind="voice_note",
                text="Confirmed roof pitch is 35 degrees from invoice.",
                createdAt="2026-11-28T14:30:00Z",
            )
        ],
        items={
            "item-radio-1": ItemResult(
                itemId="item-radio-1",
                itemType="Radio",
                status="conflict",
                confidence=0.88,
                value="part-10kwp",
                displayValue="10-15 kWp",
                conflictOptions=[
                    ConflictOption(
                        label="Use Photo Evidence",
                        value="Warmwasserspeicher",
                        source="photo",
                        summary="Boiler room photo shows standing hot water tank.",
                    ),
                    ConflictOption(
                        label="Use Spoken Statement",
                        value="Durchlauferhitzer",
                        source="transcript",
                        summary="Homeowner mentioned a small heater under the sink.",
                    ),
                ],
                evidence=[
                    PhotoEvidenceRef(
                        photoId="photo-1",
                        fileName="cabinet.jpg",
                        url="/api/v1/visits/visit_alpha-01/photos/photo-1",
                        visualSummary="Porcelain Diazed fuses with wooden backing.",
                    ),
                    TranscriptEvidenceRef(
                        segmentIndex=0,
                        timeSeconds=12.5,
                        speaker="Speaker 1",
                        quote="Looking at the meter cabinet.",
                    ),
                    NoteOrEmailEvidenceRef(
                        type="voice_note",
                        sourceId="note-1",
                        quote="Confirmed roof pitch is 35 degrees.",
                        createdAt="2026-11-28T14:30:00Z",
                    ),
                    NoteOrEmailEvidenceRef(
                        type="email",
                        sourceId="email-1",
                        quote="Annual consumption was 4,800 kWh.",
                        createdAt="2026-11-28T14:45:00Z",
                    ),
                ],
            )
        },
        flags=[
            FlagItem(
                flagId="flag-vde-1",
                level="high",
                category="regulatory",
                domainPillar="electrical_and_meter_cabinet",
                title="Mandatory Meter Cabinet Replacement",
                description="Diazed screw fuses and zero spare fields require VDE-AR-N 4100 upgrade.",
                relatedItemIds=["item-radio-1"],
                evidence=[
                    PhotoEvidenceRef(
                        photoId="photo-1",
                        fileName="cabinet.jpg",
                        url="/api/v1/visits/visit_alpha-01/photos/photo-1",
                        visualSummary="Legacy fuse cabinet.",
                    )
                ],
                regulatoryCitation=RegulatoryCitation(
                    title="VDE-AR-N 4100",
                    summary="Requires SLS switch, SPD surge protection, and compliant meter space.",
                    url="https://www.vde.com",
                ),
            )
        ],
        pipelineTrace=[
            StageTrace(
                stage="vision_quality",
                provider="gemini",
                model="gemini-2.5-flash",
                durationMs=420,
                fallbackUsed=False,
                summary={"photosProcessed": 1},
            )
        ],
        analysisStatus="completed",
    )


def test_reonic_checklist_json_validates_and_round_trips_cleanly() -> None:
    """Verify checklist.example.en.json parses 1:1 via Checklist.model_validate_json and round-trips."""
    checklist_path = CHALLENGE_JSON_DIR / "checklist.example.en.json"
    raw_text = checklist_path.read_text(encoding="utf-8")
    original_dict = json.loads(raw_text)

    parsed = Checklist.model_validate_json(raw_text)
    assert parsed.type == ChecklistParentType.h360Offer
    assert len(parsed.blocks) >= 2

    seen_types = {
        type(item)
        for block in parsed.blocks
        for segment in block.segments
        for item in segment.items
    }
    assert {
        TitleItem,
        RadioItem,
        CheckboxItem,
        ImageItem,
        FreetextItem,
        SignatureItem,
        DescriptionItem,
    }.issubset(seen_types)

    dumped_dict = parsed.model_dump(mode="json", exclude_none=True)
    assert dumped_dict == original_dict

    reparsed = Checklist.model_validate_json(parsed.model_dump_json(exclude_none=True))
    assert reparsed == parsed


def test_all_eleven_checklist_item_variants_and_strict_schema_guards() -> None:
    """Verify installation-only item variants, ConditionalAction, and extra='forbid' validation."""
    condition = ConditionalAction(
        action="show",
        condition=PartFilledCondition(
            filled=True,
            itemId="item-trigger",
            partId="part-yes",
        ),
    )

    installation_checklist = Checklist.model_validate(
        {
            "name": "Installation Template",
            "type": "h360Installation",
            "blocks": [
                {
                    "name": "Installation Docs",
                    "textColor": "#000000",
                    "backgroundColor": "#ffffff",
                    "conditionalAction": condition.model_dump(),
                    "segments": [
                        {
                            "name": "Plans & Components",
                            "textColor": "#000000",
                            "backgroundColor": "#ffffff",
                            "items": [
                                {
                                    "id": "layout-1",
                                    "type": "PlannedLayout",
                                    "title": "Roof Layout",
                                    "itemsToShow": ["Roof", "Panel", "Inverter"],
                                },
                                {
                                    "id": "datasheets-1",
                                    "type": "Datasheets",
                                    "title": "Component Datasheets",
                                    "datasheetItemsToShow": ["Module", "Inverter"],
                                    "warrantyItemsToShow": ["BatteryStorage"],
                                    "instructionItemsToShow": ["Heatpump"],
                                },
                                {
                                    "id": "components-1",
                                    "type": "ComponentList",
                                    "title": "Bill of Materials",
                                    "itemsToShow": ["Module", "Wallbox", "AirHeatpump"],
                                },
                                {
                                    "id": "circuit-1",
                                    "type": "CircuitPlan",
                                    "title": "Single-Line Electrical Diagram",
                                    "conditionalAction": {
                                        "action": "hide",
                                        "condition": {
                                            "type": "partFilled",
                                            "filled": False,
                                            "itemId": "item-trigger",
                                            "partId": "part-yes",
                                        },
                                    },
                                },
                            ],
                        }
                    ],
                }
            ],
        }
    )

    items = installation_checklist.blocks[0].segments[0].items
    assert isinstance(items[0], PlannedLayoutItem)
    assert items[0].itemsToShow[0] == SolarOptionComponentDrawType.Roof
    assert isinstance(items[1], DatasheetsItem)
    assert items[1].datasheetItemsToShow[0] == SolarComponentType.Module
    assert isinstance(items[2], ComponentListItem)
    assert isinstance(items[3], CircuitPlanItem)
    assert items[3].conditionalAction is not None
    assert items[3].conditionalAction.action == "hide"

    with pytest.raises(ValidationError):
        Checklist.model_validate(
            {
                "type": "h360Offer",
                "blocks": [],
                "unexpectedExtraKey": True,
            }
        )

    with pytest.raises(ValidationError):
        Checklist.model_validate(
            {
                "type": "h360Offer",
                "blocks": [
                    {
                        "name": "Invalid Slot",
                        "textColor": "#000",
                        "backgroundColor": "#fff",
                        "segments": [
                            {
                                "name": "Seg",
                                "textColor": "#000",
                                "backgroundColor": "#fff",
                                "items": [
                                    {
                                        "id": "img-bad",
                                        "type": "Image",
                                        "title": "Bad maxAttachments",
                                        "description": "",
                                        "parts": [
                                            {
                                                "id": "p1",
                                                "title": "Slot",
                                                "description": "",
                                                "required": True,
                                                "maxAttachments": 99,
                                                "allowedAttachmentType": AllowedAttachmentType.Image.value,
                                            }
                                        ],
                                    }
                                ],
                            }
                        ],
                    }
                ],
            }
        )


@pytest.mark.parametrize("transcript_filename", ["transcript-1.json", "transcript-2.json", "transcript-3.json"])
def test_all_sample_transcripts_validate_directly(transcript_filename: str) -> None:
    """Verify transcript-1.json .. transcript-3.json parse cleanly into MeetingTranscript."""
    transcript_path = CHALLENGE_JSON_DIR / transcript_filename
    raw_text = transcript_path.read_text(encoding="utf-8")

    transcript = MeetingTranscript.model_validate_json(raw_text)
    assert transcript.meetingName
    assert len(transcript.segments) > 20
    assert transcript.segments[0].timeSeconds >= 0.0
    assert transcript.segments[0].speaker
    assert transcript.segments[0].text


def test_visit_api_and_eval_contracts_round_trip_in_camelcase() -> None:
    """Verify VisitSession, API request/response models, and Eval/Telemetry models serialize cleanly."""
    session = _make_sample_visit()
    serialized = session.model_dump_json()
    restored = VisitSession.model_validate_json(serialized)
    assert restored == session

    evidence_list = restored.items["item-radio-1"].evidence
    assert isinstance(evidence_list[0], PhotoEvidenceRef)
    assert isinstance(evidence_list[1], TranscriptEvidenceRef)
    assert isinstance(evidence_list[2], NoteOrEmailEvidenceRef)
    assert evidence_list[2].type == "voice_note"
    assert isinstance(evidence_list[3], NoteOrEmailEvidenceRef)
    assert evidence_list[3].type == "email"

    preset = VisitPresetSummary(
        presetId="scenario-1",
        name="Scenario 1: Conflict & Meter Cabinet",
        description="Tests homeowner vs photo contradiction.",
        scenarioTag="conflict_vde",
        photoCount=6,
        hasTranscript=True,
    )
    assert preset.model_dump()["photoCount"] == 6

    create_req = CreateVisitRequest(name="Custom Visit", checklist=_load_sample_checklist())
    assert create_req.checklist is not None

    patch_req = PatchItemRequest(value=["part-a", "part-b"], status="filled", note="Verified on site")
    assert patch_req.resolveRelatedFlags is True

    voice_resp = VoiceNoteResponse(
        transcriptText="Set meter number to 1ISK0098765",
        appliedUpdates=["8d990f28-3dc4-43fc-9476-e34b06c5bb4f"],
        briefingText="Updated meter number. Two required photos are still missing.",
        audioBase64="UklGRg==",
        audioMimeType="audio/wav",
        provider="gradium",
        visit=session,
    )
    assert VoiceNoteResponse.model_validate_json(voice_resp.model_dump_json()) == voice_resp

    followup_resp = FollowupDraftResponse(
        subject="Quick follow-up on your solar & heat pump visit",
        messageBody="Could you send a clear photo of the heating nameplate?",
        missingItemIds=["1c1070c9-1532-4fcd-bc3c-a12f0ea383b0"],
        missingPhotoSlots=["Nameplate of the current heating system"],
    )
    assert followup_resp.missingPhotoSlots == ["Nameplate of the current heating system"]

    ingest_req = IngestMessageRequest(messageText="Here is our latest utility bill: 5,200 kWh/year.")
    assert ingest_req.sender == "Homeowner"

    health = HealthStatusResponse(
        status="ok",
        service="repilot-api",
        version="1.0.0",
        integrations={"gemini": True, "nebius": False, "gradium": False, "tavily": True, "clickhouse": False},
    )
    assert health.integrations["gemini"] is True

    benchmark_case = BenchmarkCase(
        caseId="bench-01",
        name="Homeowner vs Photo Conflict",
        scenarioTag="conflict_vde",
        description="Checks contradiction detection and VDE-AR-N 4100 flag.",
        imageFileNames=["sample1.jpeg"],
        transcript=MeetingTranscript(segments=[{"timeSeconds": 5.0, "speaker": "Speaker 2", "text": "Modern boiler."}]),
        expectedItems=[
            ExpectedItemExpectation(itemId="item-radio-1", expectedStatus="conflict", expectedValue=None),
        ],
        expectedFlags=[
            ExpectedFlagExpectation(
                category="regulatory",
                domainPillar="electrical_and_meter_cabinet",
                keyword="VDE-AR-N 4100",
            ),
        ],
    )
    assert BenchmarkCase.model_validate_json(benchmark_case.model_dump_json()) == benchmark_case

    scorecard = BenchmarkScorecard(
        runId="eval-run-01",
        createdAt="2026-11-28T15:10:00Z",
        overallFieldAccuracy=0.95,
        overallSlotAccuracy=0.92,
        overallConflictRecall=1.0,
        overallHazardRecall=1.0,
        overallZeroHallucinationRate=1.0,
        cases=[
            BenchmarkCaseScore(
                caseId="bench-01",
                name="Homeowner vs Photo Conflict",
                fieldAccuracy=0.95,
                slotAccuracy=0.92,
                conflictRecall=1.0,
                hazardRecall=1.0,
                zeroHallucinationRate=1.0,
                durationMs=850,
                itemComparisons=[
                    ItemComparisonResult(
                        itemId="item-radio-1",
                        expectedStatus="conflict",
                        predictedStatus="conflict",
                        expectedValue=None,
                        predictedValue=None,
                        passed=True,
                    )
                ],
            )
        ],
    )
    telemetry_summary = TelemetrySummaryResponse(
        clickhouseEnabled=False,
        clickhouseConnected=False,
        totalRuns=1,
        averageDurationMs=850.0,
        averageConfidence=0.91,
        providerBreakdown={"gemini": 1},
        flagCategoryBreakdown={"regulatory": 1},
        recentRuns=[
            TelemetryRecord(
                runId="run-01",
                visitId=session.visitId,
                createdAt="2026-11-28T15:10:00Z",
                totalDurationMs=850,
                photoCount=1,
                filledCount=10,
                missingCount=2,
                conflictCount=1,
                flagCount=1,
                averageConfidence=0.91,
                primaryProvider="gemini",
                fallbackUsed=False,
            )
        ],
        latestScorecard=scorecard,
    )
    assert TelemetrySummaryResponse.model_validate_json(telemetry_summary.model_dump_json()) == telemetry_summary


def test_visit_store_atomic_crud_ordering_and_concurrency(tmp_path: Path) -> None:
    """Verify VisitStore creates, reads, updates, lists newest-first, deletes, and handles concurrency."""
    assert visit_store.store_dir == DEFAULT_VISIT_STORE_DIR.resolve()

    store = VisitStore(store_dir=tmp_path / "visits")
    assert store.list_all() == []
    assert store.get("nonexistent-visit") is None
    assert store.delete("nonexistent-visit") is False

    older = _make_sample_visit(visit_id="visit_01", updated_at="2026-11-28T10:00:00Z")
    newer = _make_sample_visit(visit_id="visit_02", updated_at="2026-11-28T12:00:00Z")

    store.save(older)
    store.save(newer)

    loaded_older = store.get("visit_01")
    assert loaded_older == older

    listed = store.list_all()
    assert [v.visitId for v in listed] == ["visit_02", "visit_01"]

    updated_older = older.model_copy(update={"name": "Renamed Visit", "updatedAt": "2026-11-28T16:00:00Z"})
    store.save(updated_older)
    assert store.get("visit_01") == updated_older
    assert [v.visitId for v in store.list_all()] == ["visit_01", "visit_02"]

    leftover_tmp_files = list(store.store_dir.glob("*.tmp"))
    assert leftover_tmp_files == []

    def _worker_save_and_read(idx: int) -> str:
        vid = f"concurrent_visit_{idx:02d}"
        session = _make_sample_visit(visit_id=vid, updated_at=f"2026-11-28T17:{idx:02d}:00Z")
        store.save(session)
        fetched = store.get(vid)
        assert fetched is not None
        return fetched.visitId

    with ThreadPoolExecutor(max_workers=6) as pool:
        results = list(pool.map(_worker_save_and_read, range(12)))
    assert len(results) == 12
    assert len(store.list_all()) == 14

    assert store.delete("visit_02") is True
    assert store.get("visit_02") is None
    assert store.delete("visit_02") is False


@pytest.mark.parametrize(
    "malicious_id",
    [
        "",
        "../outside",
        "..\\outside",
        "nested/visit",
        "nested\\visit",
        "null\x00byte",
        ".hidden_visit",
        "-leading-dash",
        "_leading_underscore",
        "visit with spaces",
        "a" * 65,
    ],
)
def test_visit_store_rejects_path_traversal_and_unsafe_ids(tmp_path: Path, malicious_id: str) -> None:
    """Verify VisitStore rejects path traversal, null bytes, and malformed IDs with ValueError."""
    store = VisitStore(store_dir=tmp_path / "visits")
    tampered_session = _make_sample_visit(visit_id="valid_id").model_copy(update={"visitId": malicious_id})

    with pytest.raises(ValueError):
        store.save(tampered_session)

    with pytest.raises(ValueError):
        store.get(malicious_id)

    with pytest.raises(ValueError):
        store.delete(malicious_id)


def test_visit_store_respects_secure_file_io_allowed_root(tmp_path: Path) -> None:
    """Verify VisitStore converts secure_file_io PathSecurityError into ValueError when root-confined."""
    previous_root = secure_file_io.get_allowed_root()
    confined_root = tmp_path / "allowed_zone"
    outside_store_dir = tmp_path / "outside_zone" / "visits"
    confined_root.mkdir(parents=True, exist_ok=True)

    try:
        secure_file_io.set_allowed_root(confined_root)
        outside_store = VisitStore(store_dir=outside_store_dir)
        sample = _make_sample_visit(visit_id="visit_confined")

        with pytest.raises(ValueError):
            outside_store.save(sample)

        with pytest.raises(ValueError):
            outside_store.delete("visit_confined")
    finally:
        secure_file_io.set_allowed_root(previous_root)
